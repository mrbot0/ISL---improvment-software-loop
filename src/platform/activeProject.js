import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DENY_GLOBS, REPO_ROOT, TEAM_OF, WORK_BRANCH, resolveProjectConfig, setActiveProjectConfig, projectDbPath } from '../config.js';
import { listTree } from '../files.js';
import { matchesAny } from '../glob.js';
import { isSecret } from '../core/offLimits.js';
import { gitBin } from '../core/resolveBin.js';
import { openProjectDb, db } from '../db.js';
import { bringTeam } from '../agents/plugins.js';
import { seedAgents } from '../agents/registry.js';
import { resetBacklog } from '../db_iteration.js';
import { clearAllContext, getContext, setContext } from '../context/contextDb.js';
import { getProject, listProjects, ensureDefaultProject, markContextReady, teamsWanted } from './projects.js';
import { sharesFolder } from './teams.js';
import { getPlatformSetting, setPlatformSetting, audit } from './platformDb.js';
import { useBrief } from './projectBrief.js';
import { invalidateBlastGraph } from '../iteration/blastRadius.js';
import { invalidateCoverage } from '../iteration/coverageRun.js';
import { invalidateEgressTripwire } from '../core/egress.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';

/**
 * The active-project switch. This is the one place that changes what "the code"
 * means for the whole runtime:
 *
 *   1. resolve the project's layout facts (repo root, base branch, product dirs)
 *   2. apply them to config's live bindings
 *   3. point the swappable DB handle at that project's own SQLite file
 *   4. seed the improvement agents into that DB
 *
 * The caller (server) is responsible for pausing the control loop before a
 * switch and re-priming the managers after, since those are process singletons.
 */

let _active = null;
const refused = (message) => Object.assign(new Error(message), { status: 409 });

const publicConfig = (r) => ({
  id: r.id,
  repoRoot: r.repoRoot,
  baseBranch: r.baseBranch,
  workBranch: r.workBranch,
  productDirs: r.productDirs,
  language: r.repoFacts.language,
  services: r.repoFacts.services,
});

/** Asked before anything is stopped for it. @throws 409 when another team is already there */
export function whetherItCanOpen(project) {
  if (TEAM_OF) { if (project.id !== TEAM_OF) throw refused('This team works on one project only. Open the other one from Projects.'); return; }
  if (teamsWanted().includes(project.id)) throw refused('This project has a team of its own, already at work: open it from Projects.');
  const same = sharesFolder(project, teamsWanted());
  if (same) throw refused(`Its folder is also the one of ${same.name}, which has a team at work there.`);
}

export function activateProject(id) {
  const project = getProject(id);
  if (!project) throw new Error(`Unknown project: ${id}`);
  whetherItCanOpen(project);

  const resolved = resolveProjectConfig({
    id: project.id,
    codePath: project.codePath,
    baseBranch: project.baseBranch || undefined,
  });
  setActiveProjectConfig(resolved);
  openProjectDb(projectDbPath(project.id));

  // Process-wide caches keyed to "the code" must die with the switch. Both are memoised in module
  // scope, so without this the new project would be served the previous one's import graph and
  // coverage numbers until something else happened to invalidate them.
  invalidateBlastGraph();
  invalidateCoverage();
  // The tripwire fingerprints the PREVIOUS project's secret files; keeping them would both miss the
  // new project's secrets and deny calls over a file that is no longer in scope.
  invalidateEgressTripwire();

  const seed = seedAgents();
  let team = null;
  try { team = bringTeam(); } catch (err) { log.warn('project', `the team that comes with ISL could not join ${project.id}: ${err.message}`); }

  // If the project's source folder changed since it was last analysed, the whole
  // analysis is stale: wipe the backlog and every derived context so the next
  // build starts from scratch against the new code.
  let sourceChanged = false;
  const prevPath = getContext('analyzedPath', null);
  if (prevPath && prevPath !== resolved.repoRoot) {
    const removed = resetBacklog({ keepOperator: false });
    try {
      db.exec('DELETE FROM functions'); // the code hotspot catalog is stale too
    } catch {
      /* table may not exist yet */
    }
    clearAllContext();
    markContextReady(project.id, false);
    sourceChanged = true;
    log.warn('project', `source folder changed for ${project.id} — reset backlog (${removed}) and cleared context`);
    emit('project.source_changed', { projectId: project.id, from: prevPath, to: resolved.repoRoot });
  }
  setContext('analyzedPath', resolved.repoRoot);
  // What was answered when it was added is waiting for this moment. Without it the project works all the same.
  try { useBrief(project); } catch (err) { log.warn('project', `the answers given for ${project.id} could not be used: ${err.message}`); }

  _active = { project, config: publicConfig(resolved), seed, sourceChanged };
  if (!TEAM_OF) setPlatformSetting('activeProjectId', project.id);
  emit('project.activated', { projectId: project.id, name: project.name, repoRoot: resolved.repoRoot });
  audit('project.activated', { target: project.id, detail: { seeded: seed.seeded, ...(team ? { team: { added: team.added.length, updated: team.updated.length } } : {}) } });
  return _active;
}

export function getActiveProject() {
  return _active;
}

/* --------------------- finding a file of the open project ------------------ */

const FOUND = 100;
const MAX_FOLDERS = 20_000;
const MAX_MS = 4_000;

/** Every file the tree of the Explorer shows, folder by folder from the top, until the time is up. */
async function filesOnDisk() {
  const until = Date.now() + MAX_MS;
  const files = [];
  const folders = [''];
  for (let i = 0; i < folders.length; i++) {
    if (i >= MAX_FOLDERS || Date.now() > until) return { files, partial: true };
    if (i % 50 === 49) await new Promise(setImmediate); // the server answers the others meanwhile
    let entries;
    try { ({ entries } = listTree(folders[i])); } catch { continue; } // shown in the tree, and closed to it
    for (const e of entries) (e.type === 'dir' ? folders : files).push(e.path);
  }
  return { files, partial: false };
}

/** The same for the branch of the agents, which git can list in one go. No branch yet is no files. */
async function filesOfTheAgents() {
  const { stdout } = await promisify(execFile)(gitBin(), ['ls-tree', '-r', '-z', '--name-only', WORK_BRANCH], { cwd: REPO_ROOT, maxBuffer: 256 * 1024 * 1024, windowsHide: true }).catch(() => ({ stdout: '' }));
  return { files: stdout.split('\0').filter((f) => f && !matchesAny(f, DENY_GLOBS) && !isSecret(f)), partial: false };
}

let recent = null; // a large project is not walked again for every letter typed

async function filesOf(ref) {
  const key = `${ref}:${REPO_ROOT}`;
  if (recent?.key === key && recent.until > Date.now()) return recent.list;
  const from = Date.now();
  const list = await (ref === 'work' ? filesOfTheAgents() : filesOnDisk());
  if (Date.now() - from > 500) recent = { key, list, until: Date.now() + 15_000 };
  return list;
}

/**
 * Files whose name holds every word of `query`. With a slash in it the folders count too.
 * @returns {Promise<{files: string[], more: boolean, partial: boolean}>} `more`: there are others than
 *   these; `partial`: the project is too large to be looked at whole
 */
export async function findFiles(query, ref = 'main') {
  const words = String(query || '').toLowerCase().replaceAll('\\', '/').split(/\s+/).filter(Boolean);
  if (!words.length) return { files: [], more: false, partial: false };
  const { files, partial } = await filesOf(ref === 'work' ? 'work' : 'main');
  const nameOf = (f) => f.slice(f.lastIndexOf('/') + 1).toLowerCase();
  const found = files.filter((f) => words.every((w) => (w.includes('/') ? f.toLowerCase() : nameOf(f)).includes(w)));
  const rank = (f) => (nameOf(f).startsWith(words[0]) ? 0 : 1);
  found.sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b));
  return { files: found.slice(0, FOUND), more: found.length > FOUND, partial };
}

/** On boot: make sure a project exists and activate the last-used one. */
export function bootActiveProject() {
  if (TEAM_OF) return activateProject(TEAM_OF);
  ensureDefaultProject();
  const saved = getPlatformSetting('activeProjectId');
  const target = saved && getProject(saved) ? saved : listProjects()[0]?.id;
  if (!target) throw new Error('No project available to activate');
  setPlatformSetting('teams', teamsWanted().filter((id) => id !== target && !sharesFolder(getProject(target), [id]))); // a backup put back can say otherwise
  return activateProject(target);
}

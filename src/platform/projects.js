import fs from 'node:fs';
import path from 'node:path';
import { pdb, audit, getPlatformSetting } from './platformDb.js';
import { ACTIVE_PROJECT_ID, DEFAULT_PROJECT, projectDataDir } from '../config.js';
import { ofField } from '../core/ofField.js';

const now = () => Date.now();
const fail = (status, message) => Object.assign(new Error(message), { status });

/** Turn a name into a filesystem/URL-safe unique id. */
export function slugify(name) {
  const base =
    String(name || 'project')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'project';
  let id = base;
  let n = 1;
  while (pdb.prepare('SELECT 1 FROM projects WHERE id = ?').get(id)) id = `${base}-${++n}`;
  return id;
}

const rowToProject = (r) =>
  r && {
    id: r.id,
    name: r.name,
    codePath: r.code_path,
    baseBranch: r.base_branch,
    description: r.description,
    color: r.color,
    archived: !!r.archived,
    closed: !!r.closed,
    contextReady: !!r.context_ready,
    kind: r.kind ?? null,
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

export function listProjects({ includeArchived = false } = {}) {
  const rows = includeArchived
    ? pdb.prepare('SELECT * FROM projects ORDER BY created_at').all()
    : pdb.prepare('SELECT * FROM projects WHERE archived = 0 ORDER BY created_at').all();
  return rows.map(rowToProject);
}

/** The projects that have a team of their own, at work next to the one that is open: see `teams.js`. */
export const teamsWanted = () => getPlatformSetting('teams', []) || [];

export function getProject(id) {
  return rowToProject(pdb.prepare('SELECT * FROM projects WHERE id = ?').get(id));
}

const NOT_FULL = 'Give the full path of the folder.';
/** The folder of a project, in full: half a path means another folder when ISL is started from another place. */
const fullPath = (p) => { if (!path.isAbsolute(p)) throw ofField('codePath', fail(400, NOT_FULL)); return p; };
/** The name of a branch goes into git commands, where `--output=x` is an order to write a file. */
export const branchName = (name) => {
  if (name && !/^(?!-)(?!.*\.\.)[^\s~^:?*[\\]+$/.test(name)) throw ofField('baseBranch', fail(400, `"${name}" cannot be the name of a branch`));
  return name || null;
};

export function createProject({ name, codePath, baseBranch = null, description = '', color = 'brand', createdBy = 'system', kind = null, brief = null }) {
  if (!name?.trim()) throw ofField('name', new Error('Project name is required'));
  if (!codePath?.trim()) throw new Error('Code path is required');
  const abs = fullPath(codePath.trim());
  if (!fs.existsSync(abs)) throw ofField('codePath', new Error(`Code path does not exist: ${abs}`));
  if (!fs.statSync(abs).isDirectory()) throw ofField('codePath', new Error(`Code path is not a directory: ${abs}`));
  const id = slugify(name);
  pdb.prepare(
    `INSERT INTO projects (id, name, code_path, base_branch, description, color, kind, brief, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, name.trim(), abs, branchName(baseBranch), description || '', color || 'brand', kind, brief && JSON.stringify(brief), createdBy, now(), now());
  fs.mkdirSync(projectDataDir(id), { recursive: true });
  audit('project.created', { actor: createdBy, target: id, detail: { name, codePath: abs, ...(kind ? { kind } : {}) } });
  return getProject(id);
}

export function updateProject(id, patch = {}, actor = 'system') {
  const cur = getProject(id);
  if (!cur) throw fail(404, `Unknown project: ${id}`);
  const name = String(patch.name ?? cur.name).trim();
  if (!name) throw ofField('name', fail(400, 'Project name is required'));
  const codePath = String(patch.codePath || cur.codePath).trim();
  if (codePath !== cur.codePath) {
    fullPath(codePath);
    if (!fs.existsSync(codePath)) throw ofField('codePath', fail(400, `Code path does not exist: ${codePath}`));
    if (!fs.statSync(codePath).isDirectory()) throw ofField('codePath', fail(400, `Code path is not a directory: ${codePath}`));
  }
  if (patch.archived && !cur.archived && id === ACTIVE_PROJECT_ID) throw fail(409, 'This project is open: open another one before you archive it');
  if ((patch.archived || codePath !== cur.codePath) && teamsWanted().includes(id)) throw fail(409, 'This project has a team of its own at work: send the team home first.');
  const next = {
    name,
    code_path: codePath,
    base_branch: patch.baseBranch !== undefined ? branchName(patch.baseBranch) : cur.baseBranch,
    description: patch.description ?? cur.description,
    color: patch.color ?? cur.color,
    archived: patch.archived !== undefined ? (patch.archived ? 1 : 0) : cur.archived ? 1 : 0,
    context_ready: patch.contextReady !== undefined ? (patch.contextReady ? 1 : 0) : cur.contextReady ? 1 : 0,
  };
  pdb.prepare(
    `UPDATE projects SET name = ?, code_path = ?, base_branch = ?, description = ?, color = ?,
       archived = ?, context_ready = ?, updated_at = ? WHERE id = ?`,
  ).run(next.name, next.code_path, next.base_branch, next.description, next.color, next.archived, next.context_ready, now(), id);
  audit('project.updated', { actor, target: id, detail: patch });
  return getProject(id);
}

export function markContextReady(id, ready = true) {
  pdb.prepare('UPDATE projects SET context_ready = ?, updated_at = ? WHERE id = ?').run(ready ? 1 : 0, now(), id);
  return getProject(id);
}

export function archiveProject(id, actor = 'system') {
  return updateProject(id, { archived: true }, actor);
}

/* --------------------- choosing the folder of a project -------------------- */

const WINDOWS = process.platform === 'win32';
/** Folders of the operating system at the top of a disk: no project is in there. */
const SYSTEM = new Set(WINDOWS
  ? ['windows', 'programdata', 'recovery', 'perflogs', 'msocache', 'config.msi', 'system volume information', 'documents and settings']
  : ['proc', 'sys', 'dev', 'run', 'boot', 'lost+found', 'system', 'private', 'cores']);
const isHidden = (name, atTop) => /^[.$]/.test(name) || (WINDOWS && name.toLowerCase() === 'appdata') || (atTop && SYSTEM.has(name.toLowerCase()));

/** A drive that does not answer (a network one, unplugged) is left out instead of being waited for. */
async function drives() {
  const answers = (drive) => Promise.race([
    fs.promises.access(drive).then(() => true, () => false),
    new Promise((r) => { setTimeout(r, 1500, false).unref(); }),
  ]);
  const all = Array.from({ length: 26 }, (_, i) => `${String.fromCharCode(65 + i)}:\\`);
  const there = await Promise.all(all.map(answers));
  return all.filter((_, i) => there[i]);
}

const WHY = { ENOENT: [404, 'This folder does not exist.'], ENOTDIR: [400, 'This is a file, not a folder.'], EPERM: [403, 'ISL is not allowed to read this folder.'], EACCES: [403, 'ISL is not allowed to read this folder.'], ETIMEDOUT: [504, 'This folder does not answer.'] };

/**
 * The folders inside one folder of this machine, to choose where the code of a project is. `dir` empty
 * is the top: the drives on Windows, where `cwd` is then empty too, and `/` elsewhere. For who chooses only
 * among some folders (`among`, see `projectFolders.js`) the top is the list of those.
 * @returns {Promise<{cwd: string, parent: string|null, dirs: string[], isRepo: boolean}>}
 */
export async function browseFolders(dir = '', { among = null } = {}) {
  const asked = String(dir || '').trim();
  if (!asked && among) return { cwd: '', parent: null, dirs: among, isRepo: false };
  if (!asked && WINDOWS) return { cwd: '', parent: null, dirs: await drives(), isRepo: false };
  if (asked && !path.isAbsolute(asked)) throw fail(400, NOT_FULL);
  const cwd = path.resolve(asked || '/');
  const above = path.dirname(cwd);
  const atTop = above === cwd;

  let entries;
  try {
    // Another computer that is off can take a minute to say so.
    entries = await Promise.race([
      fs.promises.readdir(cwd, { withFileTypes: true }),
      new Promise((_, no) => { setTimeout(() => no({ code: 'ETIMEDOUT' }), 8_000).unref?.(); }),
    ]);
  } catch (err) {
    throw fail(...(WHY[err.code] || [400, 'ISL could not read this folder.']));
  }
  const dirs = [];
  for (const e of entries) {
    if (isHidden(e.name, atTop)) continue;
    // A link counts when it opens. Windows keeps links to old folder names that nobody may open.
    if (e.isDirectory() || (e.isSymbolicLink() && await fs.promises.opendir(path.join(cwd, e.name)).then((d) => d.close().then(() => true), () => false))) dirs.push(e.name);
  }
  return {
    cwd,
    parent: among?.includes(cwd) ? '' : !atTop ? above : WINDOWS ? '' : null,
    dirs: dirs.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    isRepo: entries.some((e) => e.name === '.git'),
  };
}

/**
 * Ensure at least one project exists. On a fresh install we seed the default
 * project pointing at DEFAULT_PROJECT.codePath (see config.js: the folder named
 * by DEFAULT_PROJECT_PATH, otherwise the directory ISL was started from). If that
 * folder is missing we still create the row — the operator can repoint it — so the
 * app always boots with a selectable project.
 */
export function ensureDefaultProject() {
  const existing = listProjects({ includeArchived: true });
  if (existing.length) return existing[0];
  const codePath = fs.existsSync(DEFAULT_PROJECT.codePath) ? DEFAULT_PROJECT.codePath : process.cwd();
  const id = 'default';
  pdb.prepare(
    `INSERT INTO projects (id, name, code_path, base_branch, description, color, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, DEFAULT_PROJECT.name, codePath, null, 'Seeded default project', 'brand', 'system', now(), now());
  fs.mkdirSync(projectDataDir(id), { recursive: true });
  audit('project.seeded', { target: id, detail: { codePath } });
  return getProject(id);
}

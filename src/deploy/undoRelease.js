import { ACTIVE_PROJECT_ID, BASE_BRANCH } from '../config.js';
import { db, whichDb } from '../db.js';
import { setFeatureStatus } from '../db_iteration.js';
import { markUndone } from '../iteration/bisect.js';
import { rejectedComesBack, undoesOthers } from '../iteration/takenBack.js';
import { undoOnMain } from '../iteration/undoOnMain.js';
import { log } from '../logger.js';
import { linkedElsewhere } from '../platform/campaignsDb.js';
import { audit } from '../platform/platformDb.js';
import { git } from '../sandbox/worktree.js';
import { isIn } from './deploymentsDb.js';

const lg = log.for('dora');
const short = (sha) => String(sha).slice(0, 8);
const no = (reason) => ({ ok: false, reason });

/**
 * A whole release goes back: every commit of it, the ones people wrote too, undone on the main branch in one go. What
 * was there before is there again, and nothing is rewritten. Rules that hold a release do not hold this one: they are
 * about something new going out, and it takes something away. It is written in the record.
 *
 * That is why a release that itself took something away does not go back like this. What it took away would be out again,
 * a change somebody rejected too, and no rule would have looked at it.
 *
 * @param {object} dep  a row of `deployments`
 * @param {{by: string}} who
 */
export async function undoRelease(dep, { by }) {
  const home = whichDb();
  const moved = () => home !== whichDb() && no('another project was opened meanwhile: nothing was undone');
  const commits = db.prepare('SELECT * FROM deployment_commits WHERE deployment_id = ? AND NOT taken_back ORDER BY id').all(dep.id).filter((c) => isIn(c.sha, BASE_BRANCH));
  if (!commits.length) return no('nothing of this release is on the main branch any more');
  const shas = [...new Set(commits.map((c) => c.sha))]; // one can hold the work of many runs: it was made one there
  const said = shas.map((sha) => ({ sha, message: git(['log', '-1', '--format=%B', sha]) }));
  if (dep.undoes || undoesOthers(said)) return no('it undid an earlier change, which would be out again: release that change the usual way');
  let rejected;
  try { rejected = await rejectedComesBack({ from: dep.from_sha, to: dep.to_sha, except: shas }); } catch (err) {
    if (moved()) return moved();
    lg.warn(`release #${dep.id}: ${err.message}`);
    return no('git could not read the changes that were rejected, so nobody can tell whether one would be out again');
  }
  if (moved()) return moved();
  if (rejected) return no(`"${rejected}" was rejected, and could be out again: take this release back by hand`);
  // One that went out in several projects together goes back in all of them, or they no longer fit.
  const linked = commits.map((c) => linkedElsewhere(db, ACTIVE_PROJECT_ID, c.iteration_id)).find(Boolean);
  if (linked) return no(`part of "${linked.title}", which is out in several projects together: undo it from its campaign`);

  const done = await undoOnMain(shas, { by, override: true }, { follow: true });
  if (!done.ok) { lg.warn(`release #${dep.id} could not be undone: ${done.reason}`); return done; }
  if (home !== whichDb()) return done; // another project was opened meanwhile: what is written below is not about it
  db.prepare('UPDATE deployment_commits SET taken_back = 1 WHERE deployment_id = ?').run(dep.id);
  db.prepare('UPDATE deployments SET reverted_sha = ?, resolved_at = ? WHERE id = ?').run(done.sha, Date.now(), dep.id);
  db.prepare('UPDATE deployments SET undoes = ? WHERE id = (SELECT MAX(id) FROM deployments WHERE to_sha = ?)').run(dep.id, done.sha);
  for (const c of commits.filter((x) => x.by_isl)) {
    markUndone(c.sha, c.iteration_id);
    // Its work is not done any more, and doing it again by itself could go wrong in the same way: a person decides.
    if (c.iteration_id) for (const f of db.prepare("SELECT id FROM features WHERE done_iter = ? AND status = 'done'").all(c.iteration_id)) setFeatureStatus(f.id, 'deferred');
  }
  audit('deploy.release_undone', { actor: by, target: short(dep.to_sha), detail: { release: dep.id, commits: commits.length, newSha: done.sha } });
  lg.info(`release #${dep.id} was undone: ${commits.length} commit(s), ${BASE_BRANCH} is now at ${short(done.sha)}`);
  return { ok: true, sha: done.sha, commits: shas.length };
}

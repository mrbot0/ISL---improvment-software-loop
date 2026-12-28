import { AGENT_IDENTITY, BASE_BRANCH, WORK_BRANCH } from '../config.js';
import { whichDb } from '../db.js';
import { signHead } from '../sandbox/signHead.js';
import { createSandbox, git, moveBranch, removeWorktree, revParse } from '../sandbox/worktree.js';
import { promoteToMain } from './promote.js';
import { dropPromotionBranch } from './promoteAgent.js';

/**
 * Takes these commits off the main branch with others that undo them, released like any other change: nothing is
 * rewritten. Either all of them go back, or nothing moves.
 *
 * @param {string[]} shas  the newest first. A merge brought nothing of its own: what it joined is undone commit by commit
 * @param {object} release  what is said to `promoteToMain`
 * @param {boolean} follow  the branch of the agents goes back too, when it has nothing newer. Otherwise it no longer
 *   comes from the main one, and is set aside at the next run
 */
export async function undoOnMain(shas, release = {}, { follow = false } = {}) {
  const branch = `isl-promoted-${Date.now()}`;
  const before = revParse(BASE_BRANCH);
  const home = whichDb();
  const dir = await createSandbox([], BASE_BRANCH);
  try {
    if (home !== whichDb()) return { ok: false, reason: 'another project was opened meanwhile: nothing was undone' };
    git(['checkout', '-B', branch, BASE_BRANCH], dir);
    for (const sha of shas.filter((s) => git(['rev-list', '--parents', '-n', '1', s]).split(' ').length < 3)) {
      const tip = git(['rev-parse', 'HEAD'], dir);
      try {
        git(['-c', `user.name=${AGENT_IDENTITY.name}`, '-c', `user.email=${AGENT_IDENTITY.email}`, 'revert', '--no-edit', sha], dir);
        signHead(dir, tip);
      } catch (e) {
        try { git(['revert', '--abort'], dir); } catch { /* nothing to abort */ }
        return { ok: false, reason: `${String(sha).slice(0, 8)} cannot be undone on ${BASE_BRANCH}: ${String(e.message).split('\n')[0]}` };
      }
    }
    const tip = git(['rev-parse', 'HEAD'], dir);
    promoteToMain(tip, { ...release, from: branch });
    if (follow && revParse(WORK_BRANCH) === before) moveBranch(WORK_BRANCH, tip, before);
    return { ok: true, sha: tip };
  } catch (e) {
    return { ok: false, reason: e.message };
  } finally {
    await removeWorktree(dir);
    dropPromotionBranch(branch);
  }
}

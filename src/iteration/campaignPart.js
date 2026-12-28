import { ACTIVE_PROJECT_ID, AGENT_IDENTITY, BASE_BRANCH, WORK_BRANCH } from '../config.js';
import { emit } from '../bus.js';
import { controller } from '../core/controller.js';
import { decideReview } from '../core/reviewQueue.js';
import { asPerson } from '../core/whoAsks.js';
import { db } from '../db.js';
import { addFeature, getPendingDiff } from '../db_iteration.js';
import { log } from '../logger.js';
import { partState } from '../platform/campaignsDb.js';
import { can } from '../platform/rbac.js';
import { getUser } from '../platform/users.js';
import { signHead } from '../sandbox/signHead.js';
import { createSandbox, git, removeWorktree } from '../sandbox/worktree.js';
import { markUndone, revertCommit } from './bisect.js';
import { contractDiffBetween } from './contractDiff.js';
import { promoteToMain, whyNotRelease } from './promote.js';
import { applyPlan, dropPromotionBranch } from './promoteAgent.js';
import { verifyAtCommit } from './promoteRisk.js';

/**
 * WHAT A CAMPAIGN DOES INSIDE ONE PROJECT.
 *
 * It runs where that project is open: in this server, or in the team the campaign was given for it (`campaigns.js` asks,
 * through `teams.js`). It adds nothing of its own to how a change is made: an entry in the backlog, a run for that entry
 * alone, the same checks, the same review, the same release.
 */
const lg = log.for('campaign');
const SOON = 2500;
const short = (sha) => String(sha).slice(0, 8);
let busy = 0;
/** Something of a campaign is moving branches here: the project must stay open until it ends. */
export const campaignAtWork = () => busy > 0;

/** An entry of its own: one with the same title may be there already, done long ago. */
function begin({ title, description, priority }) {
  const taken = db.prepare('SELECT 1 FROM features WHERE title = ?');
  let name = title;
  for (let n = 2; taken.get(name); n++) name = `${title} (${n})`;
  return { featureId: addFeature({ title: name, description, source: 'campaign', priority }) };
}

const lastRun = () => db.prepare('SELECT MAX(id) AS id FROM iterations').get().id ?? 0;

/** A run for this entry and nothing else. One that was cut short goes on from what it had written. */
async function work({ featureId }) {
  const last = partState(db, featureId).runs.at(-1);
  const goOn = last?.status === 'interrupted' && last.resumable && last.restarts < 2 && last.files > 0 && getPendingDiff(last.id);
  const before = lastRun();
  const run = goOn ? controller.restart(last.id) : controller.runFeature(featureId);
  const soon = await Promise.race([run, new Promise((r) => { setTimeout(r, SOON).unref(); })]);
  if (soon?.busy) return { busy: true };
  if (soon?.error && lastRun() === before) return { refused: soon.error }; // a limit was reached: no run began
  return { started: true };
}

/** What was done here, for who works in the next projects: what they can use, and not the code. */
async function tell({ featureId }) {
  const { runs } = partState(db, featureId);
  const kept = runs.filter((r) => r.sha && !r.undone);
  const changed = [];
  for (const r of kept) {
    const d = await contractDiffBetween(`${r.sha}^`, r.sha);
    if (d.ok) for (const list of [d.diff.breaking, d.diff.behavioural, d.diff.additive]) changed.push(...(list ?? []).map((x) => `${x.subject}: ${x.detail}`));
  }
  const summaries = kept.flatMap((r) => db.prepare("SELECT title, summary FROM tasks WHERE iteration_id = ? AND status = 'done'").all(r.id));
  return { done: summaries.map((t) => `${t.title}. ${t.summary || ''}`.trim().slice(0, 400)).slice(0, 8), changed: changed.slice(0, 20) };
}

/** On the main branch, by run: a commit that was released from a branch of its own has another name there. */
const released = (runId) => db.prepare('SELECT sha FROM deployment_commits WHERE iteration_id = ? AND NOT taken_back ORDER BY id DESC LIMIT 1').get(runId)?.sha ?? null;
const isIn = (sha, branch) => { try { git(['merge-base', '--is-ancestor', sha, branch]); return true; } catch { return false; } };

/** Ready to go out: assembled, checked, and nothing touched yet. */
async function prepare({ featureId, campaignId, verify = true }) {
  const mine = partState(db, featureId).runs.filter((r) => r.sha && !r.undone && !(released(r.id) && isIn(released(r.id), BASE_BRANCH)));
  if (!mine.length) return { ok: true, nothing: true };
  const shas = mine.map((r) => r.sha);
  const ahead = git(['rev-list', '--reverse', `${BASE_BRANCH}..${WORK_BRANCH}`]).split('\n').filter(Boolean);
  // When they are the next ones in line, the branch only moves forward and nothing has to be assembled.
  const inLine = shas.every((sha, i) => ahead[i] === sha) && isIn(BASE_BRANCH, WORK_BRANCH);
  const built = inLine ? { ok: true, tip: shas.at(-1), branch: null } : await applyPlan(shas);
  if (built.nothingNew) return { ok: true, nothing: true };
  if (!built.ok) return { ok: false, reason: built.error };
  const no = (reason) => { dropPromotionBranch(built.branch); return { ok: false, reason }; };
  const why = whyNotRelease(built.tip, { campaign: campaignId });
  if (why) return no(why);
  // Assembled apart, it is a state of the code nobody has tried yet.
  if (verify && !inLine) {
    const seen = await verifyAtCommit(built.tip);
    if (!seen.ok) return no(seen.summary || seen.error);
  }
  return { ok: true, tip: built.tip, branch: built.branch };
}

const drop = ({ branch }) => ({ dropped: branch ? dropPromotionBranch(branch) : false });

function release({ tip, branch, by, campaignId }) {
  try {
    const r = promoteToMain(tip, { from: branch, by, campaign: campaignId });
    return { ok: true, from: r.from, to: r.to };
  } catch (err) {
    return { ok: false, reason: err.message };
  } finally { drop({ branch }); }
}

/** Takes these runs off the main branch with commits that undo them, never by rewriting it. */
async function offTheMain(runs, { by, asPersonId, campaignId }) {
  const there = runs.map((r) => released(r.id)).filter((sha) => sha && isIn(sha, BASE_BRANCH));
  if (!there.length) return { ok: true, nothing: true };
  // Asked here, where one sees what is really there: something may have gone out since the button was pressed.
  if (!can(ACTIVE_PROJECT_ID, getUser(asPersonId), 'deploy.promote')) return { ok: false, reason: 'Taking a change off the main branch needs the right to release.' };
  const branch = `isl-promoted-${Date.now()}`;
  const dir = await createSandbox([], BASE_BRANCH);
  try {
    git(['checkout', '-B', branch, BASE_BRANCH], dir);
    for (const sha of there.reverse()) {
      const tip = git(['rev-parse', 'HEAD'], dir);
      try {
        git(['-c', `user.name=${AGENT_IDENTITY.name}`, '-c', `user.email=${AGENT_IDENTITY.email}`, 'revert', '--no-edit', sha], dir);
        signHead(dir, tip);
      } catch (e) {
        try { git(['revert', '--abort'], dir); } catch { /* nothing to abort */ }
        return { ok: false, reason: `${short(sha)} cannot be undone on ${BASE_BRANCH}: ${String(e.message).split('\n')[0]}` };
      }
    }
    const tip = git(['rev-parse', 'HEAD'], dir);
    promoteToMain(tip, { from: branch, by, campaign: campaignId });
    const back = db.prepare('UPDATE deployment_commits SET taken_back = 1 WHERE iteration_id = ?');
    for (const r of runs) back.run(r.id);
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e.message };
  } finally {
    await removeWorktree(dir);
    dropPromotionBranch(branch);
  }
}

/** The release of another project failed: this one goes back too. The work stays on the work branch. */
const takeBack = ({ featureId, ...who }) => offTheMain(partState(db, featureId).runs.filter((r) => r.sha && !r.undone), who);

/** All that was done for this entry is undone, where it is: the work branch, and the main one when it was released. */
async function undo({ featureId, ...who }) {
  const mine = partState(db, featureId).runs.filter((r) => r.sha && !r.undone);
  const out = await offTheMain(mine, who);
  if (!out.ok) return out;
  for (const r of mine.reverse()) {
    if (!isIn(r.sha, WORK_BRANCH)) { markUndone(r.sha); continue; } // on a branch that was set aside: nothing carries it any more
    const back = await revertCommit({ sha: r.sha });
    if (!back.ok) return { ok: false, reason: `${short(r.sha)}: ${back.reason}` };
  }
  return { ok: true, undone: mine.length };
}

/** A review of this project, decided from the page of the campaign: by the rules of the review page. */
function decide({ reviewId, verdict, by, note }) {
  let item;
  try { item = decideReview(reviewId, verdict, by, { note }); } catch (e) {
    if (e.name === 'SodViolation') throw Object.assign(new Error(e.reason), { status: 409 });
    throw e;
  }
  if (!item) throw Object.assign(new Error('not found or already decided'), { status: 404 });
  emit('review.decided', { reviewId: item.id, status: item.status });
  return { status: item.status, missing: item.approvals.missing };
}

const WHAT = { begin, work, tell, prepare, drop, release, takeBack, undo, decide };

/** @param {object} args  `asPersonId`: on whose account */
export async function doPart(what, args = {}) {
  if (!Object.hasOwn(WHAT, what)) throw new Error(`nothing here is called ${what}`);
  busy++;
  try {
    lg.info(`${what} (${ACTIVE_PROJECT_ID})`);
    return await asPerson(args.asPersonId, () => WHAT[what](args));
  } finally { busy--; }
}

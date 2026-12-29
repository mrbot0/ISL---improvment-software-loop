import { db, registerSchema } from '../db.js';
import { notifyOnce } from '../db_iteration.js';
import { agentTrust } from './trust.js';
import { getChangeBudget } from '../iteration/changeBudget.js';
import { remember } from '../memory/memoryDb.js';
import { autonomyMode } from './autonomy.js';
import { can, sodCheck } from '../platform/rbac.js';
import { audit } from '../platform/platformDb.js';
import { listUsers } from '../platform/users.js';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { applyPolicy, policyInForce } from './policy.js';
import { protectedViolations, riskAboveGate } from './governance.js';
import { contractVerdict } from '../iteration/contractDiff.js';

/** Thrown when an approval would violate segregation of duties. */
export class SodViolation extends Error {
  constructor(reason) {
    super(reason);
    this.name = 'SodViolation';
    this.reason = reason;
  }
}

/**
 * HUMAN REVIEW QUEUE (ISL_IMPROVE "New high-value functions", P0).
 *
 * A batched approval surface. Every landed change is classified by RISK (its blast radius,
 * whether it touches a sensitive area, and its size) against the acting agent's earned TRUST:
 *   - low-risk work by a trusted agent → auto-approved (recorded, no human needed)
 *   - risky work, or any work by a probationary agent → held as PENDING for a human to approve/reject
 *
 * By design this is ADVISORY on the commit itself — the autonomous loop must never stall waiting for
 * a human (a hard project rule), so the change still lands on the work branch and the queue governs
 * whether a human has *blessed* it (the gate that matters for promotion/trust). A rejection is a
 * strong human signal: it's surfaced, and it feeds back as a pitfall the fleet learns from.
 */

registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS review_queue (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    iteration_id  INTEGER,
    agent         TEXT,
    area          TEXT,
    title         TEXT,
    commit_sha    TEXT,
    risk          TEXT NOT NULL,
    sensitive     INTEGER NOT NULL DEFAULT 0,
    files_changed INTEGER NOT NULL DEFAULT 0,
    additions     INTEGER NOT NULL DEFAULT 0,
    deletions     INTEGER NOT NULL DEFAULT 0,
    trust_level   TEXT,
    land_rate     INTEGER,
    decision      TEXT NOT NULL,
    reasons       TEXT,
    status        TEXT NOT NULL,
    created_at    INTEGER NOT NULL,
    decided_at    INTEGER,
    decided_by    TEXT,
    -- Empty on the rows written before each of these existed.
    authored_by    TEXT,   -- who ORIGINATED the change (segregation of duties); NULL = the autonomous loop
    policy_json    TEXT,   -- which rules held it, and the version of the policy in force
    files_json     TEXT,
    manual_release TEXT,   -- why it must not be released by itself
    approvals_json TEXT,   -- who approved so far, when more than one person has to
    decision_note  TEXT,
    -- See platform/reviewDuty.js. The ids of people.
    assigned_to    TEXT,
    assigned_by    TEXT,   -- NULL = ISL chose by itself
    assigned_at    INTEGER,
    due_at         INTEGER,
    reminded_at    INTEGER,
    handed_json    TEXT    -- who had it before
  );
  CREATE INDEX IF NOT EXISTS idx_review_status ON review_queue(status, id DESC);
  `);
});

/**
 * Decide whether a landed change needs a human, given its risk and the acting agent's trust.
 *
 * `plannedBreaking` lists the public items the plan removed on purpose. The regression gate let them through
 * because the plan said so, and a model wrote the plan: a person always decides, also when the comparison of
 * the public surface saw nothing or could not be made.
 * @returns {{ decision:'auto'|'review', risk:'low'|'medium'|'high', reasons:string[] }}
 */
export function classifyChange({ agent, blast = null, filesChanged = 0, additions = 0, deletions = 0, files = [], area = null, contract = null, declaredBreaking = false, plannedBreaking = [], copied = null, toSee = null } = {}) {
  const trust = agentTrust(agent || 'implementer');
  const blastRisk = blast?.risk || 'low';
  const sensitive = !!blast?.sensitive;
  // "Big" uses the same operator-configurable soft budget the engine enforces (single source).
  const budget = getChangeBudget();
  const big = filesChanged > budget.softFiles || additions > budget.softAdditions;

  const reasons = [];
  if (sensitive) reasons.push('touches a sensitive area (auth / payment / migration)');
  if (blastRisk === 'high') reasons.push(`high blast radius (${blast?.dependentCount ?? '?'} dependents)`);
  else if (blastRisk === 'medium') reasons.push('moderate blast radius');
  if (big) reasons.push(`large diff (${filesChanged} files, +${additions})`);
  if (trust.level === 'probation') reasons.push(`agent on probation (${trust.landRate}% land rate over ${trust.attempts})`);

  // A proven/trusted agent earns latitude: it can auto-land medium risk (proven) or low risk
  // (trusted). Sensitive changes and high blast radius always want a human, regardless of trust.
  let needsReview;
  if (sensitive || blastRisk === 'high') needsReview = true;
  else if (trust.level === 'proven') needsReview = false; // may auto-land up to medium risk + big
  else if (trust.level === 'trusted') needsReview = blastRisk === 'medium' || big;
  else needsReview = true; // probation → always review

  // HEALTH-GATED AUTONOMY: when the codebase health is trending down, revoke all auto-land latitude —
  // every change waits for a human until health recovers.
  const autonomy = autonomyMode();
  if (autonomy.mode === 'stabilize' && !needsReview) {
    needsReview = true;
    reasons.push('stabilise mode: codebase health is dropping — auto-land suspended');
  }

  // PUBLIC-CONTRACT GATE: a change that removes a route, an export or a database column breaks
  // consumers OUTSIDE this repo, which no test here can observe. An undeclared breaking change
  // always wants a human, whatever the agent has earned; a declared one is surfaced, not blocked.
  const contractVerdictResult = contract ? contractVerdict(contract, { declaredBreaking, planned: plannedBreaking.length > 0 }) : null;
  if (contractVerdictResult?.reasons?.length) reasons.push(...contractVerdictResult.reasons);
  if (contractVerdictResult?.needsReview) needsReview = true;
  if (plannedBreaking.length) {
    needsReview = true;
    const more = plannedBreaking.length > 5 ? ', …' : '';
    reasons.push(`the plan removes public items on purpose (${plannedBreaking.slice(0, 5).join(', ') + more})`);
  }

  // Whether a licence can be accepted is not for a model to say, nor for a number.
  if (copied) { needsReview = true; reasons.push(copied); }
  if (toSee) { needsReview = true; reasons.push(toSee); } // why somebody has to look at it, whoever made it

  const contractBreaking = contract?.counts?.breaking > 0 || plannedBreaking.length > 0;
  const risk = sensitive || blastRisk === 'high' || (contractBreaking && !declaredBreaking)
    ? 'high'
    : blastRisk === 'medium' || big || contract?.counts?.behavioural > 0 ? 'medium' : 'low';

  // A protected path always waits for a person, and a person releases it. (With a list the operator saved the
  // change does not get this far: the engine refuses it.)
  const guarded = protectedViolations(files);
  const manualRelease = guarded.length
    ? `touches a protected path (${[...new Set(guarded.map((g) => g.rule))].slice(0, 3).join(', ')}): ${guarded.slice(0, 3).map((g) => g.file).join(', ')}${guarded.length > 3 ? ` and ${guarded.length - 3} more` : ''}`
    : null;
  const tooRisky = riskAboveGate(risk);
  for (const why of [manualRelease, tooRisky]) if (why) { needsReview = true; reasons.push(why); }

  const decision = needsReview ? 'review' : 'auto';
  if (!needsReview && !reasons.length) reasons.push(`low-risk change by a ${trust.level} agent`);

  // ORGANISATIONAL POLICY, layered on top. It can only TIGHTEN — a rule may force a human review or
  // bar promotion, but nothing in a policy document can grant latitude the logic above withheld.
  // A gap in a config file must never become a gap in the guardrails.
  return applyPolicy(
    { decision, risk, reasons, trust, manualRelease },
    { risk, sensitive, files, area, agent: agent || 'implementer', agentTrust: trust.level, filesChanged, additions },
  );
}

/** Record a landed change in the queue (pending if it needs a human, else auto-approved). */
export function enqueueReview({ iterationId, agent, area, title, commitSha, blast, filesChanged = 0, additions = 0, deletions = 0, files = [], contract = null, plannedBreaking = [], copied = null, toSee = null, authoredBy = null } = {}) {
  const cls = classifyChange({ agent, blast, filesChanged, additions, deletions, files, area, contract, plannedBreaking, copied, toSee });
  const { decision, risk, reasons, trust } = cls;
  const status = decision === 'review' ? 'pending' : 'auto';
  const { version, company } = policyInForce();
  const policyRecord = cls.policy?.matched?.length
    ? { version, ...(company ? { company } : {}), outcome: cls.policy.outcome, blocked: !!cls.policyBlocked, approvals: cls.requiredApprovals || 1, matched: cls.policy.matched }
    : null;
  const info = db
    .prepare(
      `INSERT INTO review_queue
       (iteration_id, agent, area, title, commit_sha, risk, sensitive, files_changed, additions, deletions,
        trust_level, land_rate, decision, reasons, status, created_at, authored_by, policy_json, files_json, manual_release)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      iterationId ?? null, agent ?? null, area ?? null, (title || '').slice(0, 200), commitSha ?? null,
      risk, blast?.sensitive ? 1 : 0, filesChanged, additions, deletions,
      trust.level, trust.landRate, decision, JSON.stringify(reasons), status, Date.now(),
      // Null = the autonomous loop originated it, so no human can be self-approving.
      authoredBy ? String(authoredBy).slice(0, 120) : null,
      policyRecord ? JSON.stringify(policyRecord) : null,
      JSON.stringify(files.slice(0, 300)),
      cls.manualRelease,
    );
  return { id: info.lastInsertRowid, decision, risk, status, reasons, policy: policyRecord };
}

const parse = (json, fallback) => { try { return JSON.parse(json) ?? fallback; } catch { return fallback; } };

/** Who approved so far, how many people have to, and how many are missing. */
function approvalsOf(r) {
  const given = parse(r.approvals_json, []);
  const required = Math.max(1, Number(parse(r.policy_json, null)?.approvals) || 1);
  return { required, given, missing: r.status === 'pending' ? Math.max(0, required - given.length) : 0 };
}

/**
 * Why a change must not be released by itself, or null. With `override`, not even a person releases it
 * without saying so: a policy rule denied it.
 */
export function releaseHold(r) {
  const policy = parse(r?.policy_json, null);
  if (policy?.blocked) {
    const why = (policy.matched || []).filter((x) => x.then === 'deny').map((x) => (x.reason && x.reason !== x.id ? `${x.id} (${x.reason})` : x.id));
    return { reason: `denied by policy rule ${why.join(', ') || 'unknown'}`, override: true };
  }
  return r?.manual_release ? { reason: r.manual_release, override: false } : null;
}

/**
 * What is still owed before a person may release this change alone, or null. A rejection holds it until the change is
 * `undone`. One that nobody decided on is held where a rule asks several people to approve: otherwise whoever releases it
 * is the person who had to decide.
 */
export function approvalsHold(r, { undone = false } = {}) {
  if (!r || r.status === 'approved') return null;
  if (r.status === 'rejected') return undone ? null : `rejected by ${r.decided_by || 'a person'}`;
  const { required, given } = approvalsOf(r);
  return required < 2 ? null : `waiting: it has ${given.length} of the ${required} approvals a policy rule asks for`;
}

/** Who started a change does not get round the review by releasing it: somebody else decides on it first, where there is somebody. */
export const ownHold = (r, by) => (r?.status === 'pending' && same(r.authored_by, by) && !decidesAlone(by) ? 'waiting for somebody else than who started it to approve it' : null);

/** The review row of a commit, named in full or abbreviated. A commit that was replayed on another branch is found by the run it names. */
export function reviewRowOf(sha, subject = '') {
  const run = /^\[ai-iter#(\d+)\]/.exec(subject)?.[1];
  return db.prepare('SELECT * FROM review_queue WHERE substr(commit_sha, 1, length(?1)) = ?1 ORDER BY id DESC LIMIT 1').get(sha || null)
    || (run ? db.prepare('SELECT * FROM review_queue WHERE iteration_id = ? ORDER BY id DESC LIMIT 1').get(Number(run)) : null)
    || null;
}

function rowToItem(r) {
  return {
    id: r.id,
    iterationId: r.iteration_id,
    agent: r.agent,
    area: r.area,
    title: r.title,
    commitSha: r.commit_sha,
    risk: r.risk,
    sensitive: !!r.sensitive,
    filesChanged: r.files_changed,
    additions: r.additions,
    deletions: r.deletions,
    trustLevel: r.trust_level,
    landRate: r.land_rate,
    decision: r.decision,
    reasons: JSON.parse(r.reasons || '[]'),
    status: r.status,
    createdAt: r.created_at,
    decidedAt: r.decided_at,
    decidedBy: r.decided_by,
    // Null = originated by the autonomous loop. Shown in the UI so a reviewer knows up front
    // whether they are eligible to decide, instead of finding out when the control refuses them.
    authoredBy: r.authored_by ?? null,
    // Which organisational rules held this change, and under which policy version.
    policy: r.policy_json ? JSON.parse(r.policy_json) : null,
    // Null on the rows from before the files were kept: not known, which is not the same as none.
    files: parse(r.files_json, null),
    manualRelease: releaseHold(r)?.reason ?? null,
    approvals: approvalsOf(r),
    note: r.decision_note ?? null,
    assignedTo: r.assigned_to ?? null, assignedBy: r.assigned_by ?? null, assignedAt: r.assigned_at ?? null, dueAt: r.due_at ?? null,
    remindedAt: r.reminded_at ?? null, handedOn: parse(r.handed_json, []),
  };
}

/** List queue items, optionally filtered by status ('pending' | 'approved' | 'rejected' | 'auto'). */
export function listReviewQueue({ status = null, limit = 100 } = {}) {
  const rows = status
    ? db.prepare('SELECT * FROM review_queue WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit)
    : db.prepare('SELECT * FROM review_queue ORDER BY id DESC LIMIT ?').all(limit);
  return rows.map(rowToItem);
}

export const reviewById = (id) => { const r = db.prepare('SELECT * FROM review_queue WHERE id = ?').get(id); return r ? rowToItem(r) : null; };

/**
 * Approve or reject a pending item.
 *
 * SEGREGATION OF DUTIES is enforced here rather than at the route, because this is the only place
 * every path to a decision passes through — a future caller that forgets the check cannot exist.
 * The refusal is thrown, not returned as a soft failure: a self-approval that "didn't work" but
 * returned normally would look like a bug and get retried, when it is a control firing.
 *
 * When a policy rule asks for several approvals, each one is written down and the item stays pending until
 * enough different people gave theirs. One rejection ends it.
 *
 * @throws {SodViolation} when the approver authored the change, or already approved it
 * @returns {object|null} the updated item, or null if it was not found or no longer pending
 */
const same = (a, b) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
/**
 * Who started a change does not decide on it, as long as somebody else could. Where one person works alone there is
 * nobody to ask: they decide, and the record says that they did it by themselves.
 */
export const decidesAlone = (email) => !listUsers().some((u) => u.status === 'active' && !same(u.email, email) && can(ACTIVE_PROJECT_ID, u, 'review.decide'));
/** The changes approved by who had started them, in a period. */
export const approvedAlone = (from, to) => db.prepare("SELECT authored_by, decided_by FROM review_queue WHERE status = 'approved' AND authored_by IS NOT NULL AND decided_at BETWEEN ? AND ?").all(from, to)
  .filter((r) => String(r.decided_by).split(',').some((by) => same(by, r.authored_by))).length;

export function decideReview(id, verdict, by = 'operator', { note = '', from = null } = {}) {
  const pending = db.prepare("SELECT * FROM review_queue WHERE id = ? AND status = 'pending'").get(id);
  if (!pending) return null;

  const sod = sodCheck({ authoredBy: pending.authored_by, decidedBy: by });
  const alone = same(pending.authored_by, by) && decidesAlone(by);
  if (!sod.allowed && !alone) {
    // A refused approval is exactly the event an investigation needs — record it, then refuse.
    audit('review.self_approval_denied', {
      actor: String(by),
      target: String(id),
      detail: { reason: sod.reason, authoredBy: pending.authored_by, verdict, commit: pending.commit_sha },
    });
    // Also surfaced to a human: a refused approval attempt is the kind of event that must not live
    // only in a log nobody reads.
    notifyOnce({
      kind: 'governance',
      severity: 'warn',
      title: `Self-approval refused for "${(pending.title || '').slice(0, 60)}"`,
      body: `${by} authored this change and cannot ${verdict} it. Another eligible reviewer must decide.`,
      link: 'review',
    });
    throw new SodViolation(sod.reason);
  }

  const read = () => rowToItem(db.prepare('SELECT * FROM review_queue WHERE id = ?').get(id));
  let decidedBy = String(by).slice(0, 80);
  if (verdict === 'approve') {
    const { required, given } = approvalsOf(pending);
    const who = String(by).trim().toLowerCase();
    if (given.some((g) => String(g.by).trim().toLowerCase() === who)) {
      throw new SodViolation('you already approved this change: the approvals still missing must come from other people');
    }
    given.push({ by: String(by).slice(0, 80), at: Date.now() });
    db.prepare('UPDATE review_queue SET approvals_json = ? WHERE id = ?').run(JSON.stringify(given), id);
    if (given.length < required) {
      audit('review.approval_given', { actor: String(by), target: String(id), detail: { commit: pending.commit_sha, given: given.length, required, ...(from ? { from } : {}) } });
      return read();
    }
    // Everybody who approved: the history and the evidence of a change read this one field.
    decidedBy = given.map((g) => g.by).join(', ');
  }

  const status = verdict === 'approve' ? 'approved' : 'rejected';
  const why = String(note || '').trim().slice(0, 4000); // room for what was written next to the lines
  const changed = db
    .prepare(`UPDATE review_queue SET status = ?, decided_at = ?, decided_by = ?, decision_note = ? WHERE id = ? AND status = 'pending'`)
    .run(status, Date.now(), decidedBy, why || null, id).changes;
  if (!changed) return null;

  audit(`review.${status}`, { actor: String(by), target: String(id), detail: { commit: pending.commit_sha, risk: pending.risk, ...(alone ? { alone: true } : {}), ...(from ? { from } : {}), ...(why ? { note: why } : {}) } });
  const item = read();

  // REJECTION-DRIVEN LEARNING: a human "no" is the strongest signal ISL gets. Turn it into a
  // durable, agent-scoped pitfall so the fleet stops repeating the shape of change that got
  // rejected. (An approval needs no memory — it's the expected, silent outcome.) The rejection
  // also counts against the agent's trust, handled in trust.js.
  if (verdict === 'reject') {
    try {
      remember({
        scope: `agent:${item.agent || 'implementer'}`,
        kind: 'pitfall',
        title: `Human rejected: ${item.title}`.slice(0, 110),
        content:
          (why ? `A human REJECTED this change, and said why: "${why}". ` : 'A human REJECTED this change. ') +
          `It was ${item.risk} risk${item.reasons?.length ? ` (${item.reasons.join('; ')})` : ''}. ` +
          `Avoid this shape of change${item.area ? ` in ${item.area}` : ''}, or make it smaller/safer and wire it in properly.`,
        source: 'review:rejected',
      });
    } catch { /* memory best-effort */ }
  }
  return item;
}

/** Who is expected to decide. Only if it still waits, and is still with whom it was. @returns whether it was written */
export const assignTo = (id, { from, to, by, at, dueAt, handed }) => db.prepare(
  `UPDATE review_queue SET assigned_to = ?, assigned_by = ?, assigned_at = ?, due_at = ?, reminded_at = NULL, handed_json = ?
   WHERE id = ? AND status = 'pending' AND assigned_to IS ?`,
).run(to, by, at, dueAt, JSON.stringify(handed), id, from ?? null).changes > 0;
export const noteReminder = (id, at) => db.prepare('UPDATE review_queue SET reminded_at = ? WHERE id = ?').run(at, id);

/** Summary counts for the dashboard. */
export function reviewStats() {
  const rows = db.prepare('SELECT status, COUNT(*) n FROM review_queue GROUP BY status').all();
  const by = { pending: 0, approved: 0, rejected: 0, auto: 0 };
  for (const r of rows) by[r.status] = r.n;
  return { ...by, total: Object.values(by).reduce((a, b) => a + b, 0) };
}

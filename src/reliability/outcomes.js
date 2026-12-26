import { computeMetrics, db, registerSchema } from '../db.js';
import { remember } from '../memory/memoryDb.js';
import { threshold } from '../managers/policy.js';

/**
 * DID THE REMEDY WORK?
 *
 * A correction used to be taught to everybody as good the moment it was applied. Now it is on trial: the figure it was
 * meant to improve is written down before, and looked at again when enough has happened after. Only what helped becomes
 * a lesson; what did not can be undone, because the values it replaced are kept.
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS signal_outcomes (
    signal_id  INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL,
    by         TEXT NOT NULL,
    what       TEXT NOT NULL,              -- the recommendation that was followed
    applied    TEXT NOT NULL,
    measure    TEXT NOT NULL,              -- JSON { figure: 'approval' | 'passRate', agent }
    before     REAL,                       -- in the days before, or null when there was too little to say
    after      REAL,
    verdict    TEXT NOT NULL DEFAULT 'trial', -- trial | helped | same | worse | unknown | undone
    judged_at  INTEGER,
    undo       TEXT                        -- JSON { applyTo, agentId, patch }: how it was before
  );
  `);
});

const DAY = 86_400_000;
const GIVE_UP = 21 * DAY; // too little work in three weeks: nobody will ever know
const ENOUGH = 10; //        percentage points: less than this is chance
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

/** What a correction is meant to improve. An agent switched off proposes nothing more: there it is the fleet that counts. */
const aimOf = (signal) => ({
  figure: signal.applyTo === 'agent' ? 'approval' : 'passRate',
  agent: signal.applyTo === 'agent' && signal.patch?.enabled !== false ? signal.agentId : null,
});

/** The figure over a stretch of days, with how many cases are behind it. */
function read({ figure, agent }, days) {
  const m = computeMetrics({ days });
  const [good, bad] = figure === 'passRate'
    ? [m.verification.passed, m.verification.failed]
    : agent
      ? (({ applied = 0, rejected = 0 } = {}) => [applied, rejected])(m.byAgent.find((a) => a.agentId === agent))
      : [m.totals.applied, m.totals.rejected];
  return { cases: good + bad, value: good + bad ? Math.round((good / (good + bad)) * 100) : null };
}

export function putOnTrial(signal, { applied, undo, by = 'operator' }, now = Date.now()) {
  const aim = aimOf(signal);
  const before = read(aim, threshold('judgeDays'));
  db.prepare(
    `INSERT INTO signal_outcomes (signal_id, applied_at, by, what, applied, measure, before, undo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(signal_id) DO UPDATE SET applied_at = excluded.applied_at, by = excluded.by, before = excluded.before, undo = excluded.undo, verdict = 'trial', judged_at = NULL, after = NULL`,
  ).run(signal.id, now, by, String(signal.recommendation).slice(0, 300), applied, JSON.stringify(aim), before.cases >= 3 ? before.value : null, undo ? JSON.stringify(undo) : null);
}

/** Look again at what is on trial. @returns the ones that got their verdict now */
export function judgeTrials(now = Date.now()) {
  const done = [];
  for (const r of db.prepare("SELECT * FROM signal_outcomes WHERE verdict = 'trial'").all()) {
    const days = (now - r.applied_at) / DAY;
    if (days < 0.01) continue;
    const after = read(parse(r.measure) || {}, days);
    if (after.cases < threshold('minCases')) {
      if (now - r.applied_at > GIVE_UP) done.push(judged(r, null, 'unknown', now));
      continue;
    }
    const verdict = r.before === null ? 'unknown' : after.value - r.before >= ENOUGH ? 'helped' : r.before - after.value >= ENOUGH ? 'worse' : 'same';
    done.push(judged(r, after.value, verdict, now));
  }
  return done;
}

function judged(r, after, verdict, now) {
  db.prepare('UPDATE signal_outcomes SET after = ?, verdict = ?, judged_at = ? WHERE signal_id = ?').run(after, verdict, now, r.signal_id);
  if (verdict === 'helped') {
    const { figure, agent } = parse(r.measure) || {};
    remember({
      scope: agent ? `agent:${agent}` : 'global', kind: 'fix', title: `Worked: ${r.what.slice(0, 110)}`,
      content: `${r.applied}. ${figure === 'passRate' ? 'Proposals that pass the checks' : 'Proposals that were accepted'}: from ${r.before}% to ${after}%.`, source: 'reliability:applied',
    });
  }
  return getOutcome(r.signal_id);
}

const shape = (r) => r && {
  id: r.signal_id, appliedAt: r.applied_at, by: r.by, what: r.what, applied: r.applied, ...parse(r.measure), before: r.before, after: r.after,
  verdict: r.verdict, judgedAt: r.judged_at, undo: parse(r.undo),
};
export const getOutcome = (id) => shape(db.prepare('SELECT * FROM signal_outcomes WHERE signal_id = ?').get(Number(id)));
export const listOutcomes = (limit = 30) => db.prepare('SELECT * FROM signal_outcomes ORDER BY applied_at DESC LIMIT ?').all(limit).map(shape);
export const markUndone = (id, now = Date.now()) => db.prepare("UPDATE signal_outcomes SET verdict = 'undone', judged_at = ? WHERE signal_id = ?").run(now, Number(id));

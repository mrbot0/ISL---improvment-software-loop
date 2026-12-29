import { ACTIVE_PROJECT_ID } from '../config.js';
import { db } from '../db.js';
import { pdb } from './platformDb.js';

/**
 * WHAT CHANGED MEANWHILE.
 *
 * A line that jumps says that something happened, not what. Here is what could have moved it: a release and one that was
 * undone, the models and the instructions the agents work with, the rules a change must pass. Who did it is not said:
 * that is in the audit record, and not everybody who sees a chart may read it.
 */
const HOUR = 3_600_000;
const MOST = 200;

// The rules of one project carry its name in the record; the ones of the company hold everywhere.
const OF_THE_PROJECT = { 'policy.updated': 'policy', 'governance.gates_changed': 'gates', 'governance.protected_paths_changed': 'protected', 'managers.settings': 'managers' };
const OF_THE_COMPANY = { 'company.rules_changed': 'company', 'models.approved_changed': 'approved', 'cost.rates_changed': 'prices' };
const marks = (o) => Object.keys(o).map(() => '?').join(', ');

const rows = (from, sql, ...args) => { try { return from.prepare(sql).all(...args); } catch { return []; } }; // a project not opened since the last update may miss a table

function releases({ since, until }) {
  return rows(db, 'SELECT id, ts, commit_count, undoes FROM deployments WHERE ts >= ? AND ts < ? ORDER BY ts', since, until)
    .map((r) => (r.undoes == null ? { t: r.ts, kind: 'release', n: r.commit_count } : { t: r.ts, kind: 'undone', n: 1 }));
}

const models = ({ since, until }) => rows(db, 'SELECT ts, agent, model FROM model_assignment_log WHERE ts >= ? AND ts < ? ORDER BY ts', since, until)
  .map((r) => ({ t: r.ts, kind: 'model', who: r.agent, model: r.model }));

const instructions = ({ since, until }) => rows(db, "SELECT agent_id, created_at FROM agent_prompts WHERE version > 1 AND by <> 'isl' AND created_at >= ? AND created_at < ? ORDER BY created_at", since, until)
  .map((r) => ({ t: r.created_at, kind: 'instructions', who: r.agent_id }));

const rules = ({ since, until }) => rows(pdb, `SELECT ts, action FROM audit WHERE ts >= ? AND ts < ? AND (action IN (${marks(OF_THE_COMPANY)}) OR (action IN (${marks(OF_THE_PROJECT)}) AND target = ?)) ORDER BY id`,
  since, until, ...Object.keys(OF_THE_COMPANY), ...Object.keys(OF_THE_PROJECT), ACTIVE_PROJECT_ID)
  .map((r) => ({ t: r.ts, kind: 'rules', what: OF_THE_COMPANY[r.action] ?? OF_THE_PROJECT[r.action] }));

/** Thirty agents that change model at the same start are one thing that happened. So is a rule saved four times while it is written. */
function together(list, key) {
  const out = [];
  for (const x of list) {
    const last = out.at(-1);
    if (last && last.key === key(x) && x.t - last.until < HOUR) { last.until = x.t; last.who.add(x.who); } else out.push({ key: key(x), t: x.t, until: x.t, first: x, who: new Set([x.who]) });
  }
  return out.map(({ t, first, who }) => {
    const { who: _one, ...rest } = first;
    const names = [...who].filter(Boolean);
    return { ...rest, t, ...(names.length > 0 && { who: names.slice(0, 3), n: names.length }) };
  });
}

/** @param {{ since: number, until: number }} during  Oldest first. */
export function changesDuring(during) {
  return [
    ...releases(during),
    ...together(models(during), (x) => x.model ?? ''),
    ...together(instructions(during), () => ''),
    ...together(rules(during), (x) => x.what),
  ].sort((a, b) => a.t - b.t).slice(-MOST);
}

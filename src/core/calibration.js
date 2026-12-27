import { db } from '../db.js';

/**
 * How sure an agent says it is, next to how it went.
 *
 * Each proposal carries a number from 0 to 100. On its own it is a tone of voice. Compared with what became of the
 * proposals that carried the same number, it says how much that agent's "90" is worth.
 */
const BANDS = [[0, 49], [50, 69], [70, 84], [85, 100]];
const ENOUGH = 5; // below this a rate is an anecdote
const pct = (a, b) => (b ? Math.round((100 * a) / b) : null);

function rows(agentId = null) {
  return db.prepare(
    `SELECT agent_id, confidence, status IN ('approved', 'applied') AS good FROM proposals
      WHERE confidence IS NOT NULL AND status IN ('approved', 'applied', 'rejected', 'failed') ${agentId ? 'AND agent_id = ?' : ''}
      ORDER BY id DESC LIMIT 1000`,
  ).all(...(agentId ? [agentId] : []));
}

function sum(list) {
  const good = list.filter((r) => r.good).length;
  const said = list.length ? Math.round(list.reduce((n, r) => n + r.confidence, 0) / list.length) : null;
  const happened = pct(good, list.length);
  return { decided: list.length, good, said, happened, enough: list.length >= ENOUGH, gap: list.length ? said - happened : null };
}

export function calibration() {
  const all = rows();
  const byAgent = Object.groupBy(all, (r) => r.agent_id);
  return {
    ...sum(all),
    bands: BANDS.map(([from, to]) => ({ from, to, ...sum(all.filter((r) => r.confidence >= from && r.confidence <= to)) })),
    agents: Object.entries(byAgent).map(([agentId, list]) => ({ agentId, ...sum(list), bands: BANDS.map(([from, to]) => ({ from, to, ...sum(list.filter((r) => r.confidence >= from && r.confidence <= to)) })) }))
      .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap)),
  };
}

/** What the agent itself is told, once there is enough to say and it is off by more than a little. */
export function calibrationNote(agentId) {
  let s;
  try { s = sum(rows(agentId)); } catch { return ''; }
  if (!s.enough || Math.abs(s.gap) < 15) return '';
  return `HOW SURE YOU SAY YOU ARE: over your last ${s.decided} decided proposals you declared ${s.said} on average, and ${s.happened}% of them were accepted. `
    + (s.gap > 0 ? 'Declare less, and look harder for what could be wrong before you propose.' : 'You can trust a verified change more than you do.');
}

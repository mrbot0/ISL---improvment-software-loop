import { bus, emit } from '../bus.js';
import { currentTrial, endTrial, getAgent, startTrial } from '../db.js';
import { notify } from '../db_iteration.js';
import { log } from '../logger.js';

/**
 * A NEW INSTRUCTION, TRIED ON HALF OF THE PASSES.
 *
 * Whoever rewrites the instructions of an agent believes they are better. Here the passes are shared out between the old
 * text and the new one, in the same days and on the same code, and people go on deciding on what is proposed without
 * knowing which of the two wrote it. When both have been judged enough times, the one with more accepted changes stays.
 */
export const ENOUGH = 6; // decisions on each side: with fewer, one refusal would decide
const lg = log.for('trials');

const rate = (s) => s.accepted / (s.accepted + s.rejected);
/** Who stays, or null while it is too early. The new one has to do better: with the same results nothing changes. */
export function verdict({ before, after }) {
  if ([before, after].some((s) => s.accepted + s.rejected < ENOUGH)) return null;
  return rate(after) > rate(before) ? 'new' : 'old';
}

/** The trial of an agent, with what became of each side, or null. */
export function trialOf(agentId) {
  const t = currentTrial(agentId);
  return t && { ...t, needed: ENOUGH, verdict: verdict(t) };
}

export function beginTrial(agentId, { systemPrompt, by }) {
  const agent = getAgent(agentId);
  if (!agent) throw Object.assign(new Error('Unknown agent'), { status: 404 });
  const text = String(systemPrompt || '').trim();
  if (!text || text === agent.systemPrompt) throw Object.assign(new Error('Write instructions that are different from those in use.'), { status: 400 });
  if (currentTrial(agentId)) throw Object.assign(new Error('One is being tried already: end that first.'), { status: 409 });
  startTrial(agentId, { systemPrompt: text.slice(0, 40_000), by });
  return trialOf(agentId);
}

/** A person can end it at any time, whichever way the figures point. */
export function closeTrial(agentId, keep) {
  if (!currentTrial(agentId)) throw Object.assign(new Error('Nothing is being tried.'), { status: 409 });
  if (!['new', 'old'].includes(keep)) throw Object.assign(new Error('Say which one stays: new or old.'), { status: 400 });
  endTrial(agentId, keep === 'new');
  return getAgent(agentId);
}

/** After a decision on a proposal: is it time to choose? */
export function settleTrial(agentId) {
  const t = trialOf(agentId);
  if (!t?.verdict) return null;
  endTrial(agentId, t.verdict === 'new');
  const name = getAgent(agentId).name;
  const body = `${t.after.accepted} of ${t.after.accepted + t.after.rejected} accepted with the new ones, ${t.before.accepted} of ${t.before.accepted + t.before.rejected} with the old ones.`;
  lg.info(`${agentId}: the ${t.verdict} instructions stay (${body})`);
  notify({ kind: 'agent', severity: 'info', title: t.verdict === 'new' ? `${name}: the new instructions stay` : `${name}: the old instructions stay`, body, link: '#agents' });
  emit('config.changed', { what: 'agents', agentId, note: `the ${t.verdict} instructions stay` });
  return t.verdict;
}

let wired = false;
export function wireTrials() {
  if (wired) return false;
  wired = true;
  bus.on('event', (e) => {
    if (!e.agentId || !['proposal.approved', 'proposal.rejected', 'proposal.applied'].includes(e.type)) return;
    try { settleTrial(e.agentId); } catch (err) { lg.warn(`could not look at the trial: ${err.message}`); }
  });
  return true;
}

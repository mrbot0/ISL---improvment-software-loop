import os from 'node:os';
import { SPECIALISTS, everyAgent, specialist } from '../agents/specialists.js';
import { db, getSetting, inOneWrite, registerSchema, setSetting } from '../db.js';
import { chosenModelFor, knowWhatIsThere, modelFor } from '../config.js';
import { isApproved } from './modelCatalogue.js';
import { placeOf } from './modelPlace.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';
import { detectModels, getDetected, inForce } from './models.js';
import { agentModelStats, recordModelAttempt } from './modelOutcomes.js';
import { routeDecision } from './modelRouting.js';
import { LIMITS, norm, same, strongest, usable as usableOf } from './usableModels.js';

/**
 * WHICH MODEL EACH AGENT WORKS WITH, AND WHICH MANAGER DECIDED IT.
 *
 * Every improvement agent has a manager responsible for it (`OWNERS`). That manager looks at the
 * models available RIGHT NOW and at how each one has actually done on that agent's tasks, and picks.
 * The decision is mechanical and explained in one sentence: no model is asked which model to use.
 *
 * Who wins, in order:
 *   1. the operator's pin: always that one;
 *   2. the manager's assignment, among the models the operator lets this agent use (all of them, until somebody says which);
 *   3. the model configured for the phase or, when it is not installed, the strongest there is;
 *   … and, unless the operator pinned it, a trivially mechanical task may still go one size down
 *   (`modelRouting.js`), measured against whatever the first three produced.
 * A choice that is no longer installed is skipped, never an error: `modelForAgent()` cannot throw. A list of models is
 * different: it is there because the others must not be used, so nothing outside it ever takes their place.
 *
 * WHAT A MANAGER MAY NOT DO. The judgement phases (review, security, plan) are not agents and are not
 * assignable here. And a manager never moves an agent to a SMALLER model on a hunch: a failed task
 * rolls back the whole iteration, so going down is earned with results.
 */

const lg = log.for('model-assignments');

/** Manager → the agents it answers for. Every agent has exactly one owner (checked by a test). */
const FIRST = {
  Quality: ['tests', 'quality'],
  Security: ['security'],
  Throughput: ['performance'],
  Implementation: ['refactor', 'frontend', 'ux'],
  Services: ['services'],
  Workbench: ['workbench'],
  Reliability: ['resilience'],
  Compliance: ['compliance'],
  Context: ['docs'],
  Deployment: ['infra'],
  // The team that comes with ISL has somebody for each of these too (`agents/teamWork.js`).
  Data: [], Director: [], Risk: [], Insights: [], Costs: [], Reviews: [], Knowledge: [], Operations: [],
};
export const OWNERS = Object.freeze(Object.fromEntries(Object.entries(FIRST).map(([m, agents]) => [m, [...agents, ...Object.keys(SPECIALISTS).filter((id) => SPECIALISTS[id].owner === m)]])));
const OWNER_OF = Object.freeze(Object.fromEntries(Object.entries(OWNERS).flatMap(([m, agents]) => agents.map((a) => [a, m]))));
/** An agent somebody added says itself which manager looks after it. */
const ownerOf = (agentId) => OWNER_OF[agentId] ?? (specialist(agentId)?.owner || null);
export const assignableAgents = () => everyAgent();

/** Who gets an agent somebody adds, by the kind of work it says it does. */
export const FIRST_THEME_OWNER = Object.freeze({
  ux: 'Implementation', frontend: 'Implementation', architecture: 'Implementation', backend: 'Services', security: 'Security',
  performance: 'Throughput', tests: 'Quality', docs: 'Context', infra: 'Deployment',
});
export const managerNames = () => Object.keys(OWNERS);

/** Who looks after whom can be changed: a project where security is half of the work may want another arrangement. */
const MOVED = 'manager.agents';
const moved = () => { try { return getSetting(MOVED, {}) || {}; } catch { return {}; } }; // no project open: as it comes
export const managerOf = (agentId) => { const own = ownerOf(agentId); return own && (moved()[agentId] ?? own); };
export const agentsOf = (manager) => { const now = moved(); return assignableAgents().filter((a) => (now[a] ?? ownerOf(a)) === manager); };

export function setManagerOf(patch = {}, managers = Object.keys(OWNERS)) {
  const next = { ...moved() };
  for (const [agent, manager] of Object.entries(patch)) {
    if (!assignableAgents().includes(agent)) throw Object.assign(new Error(`unknown agent "${agent}"`), { status: 400 });
    if (!managers.includes(manager)) throw Object.assign(new Error(`there is no manager called "${manager}"`), { status: 400 });
    if (manager === ownerOf(agent)) delete next[agent];
    else next[agent] = manager;
  }
  setSetting(MOVED, next);
  emit('config.changed', { what: 'managers' });
}

/** Agents whose output is code: for them a code-specialised model of the same size is a better fit. */
const PROSE_AGENTS = new Set(['docs']);

export const RULES = Object.freeze({
  ...LIMITS,
  failMinTrials: 4, //     attributable tasks before a model may be called failing
  failRate: 0.5, //        …and how often it must have failed
  provenMinTrials: 8, //   attributable tasks before another model may be called better
  provenBy: 0.15, //       …and by how much
  sameSize: 0.85, //       a "same size" specialist has at least this share of the parameters
  staleMs: 5 * 60_000, //  how old "available right now" may be before it is asked again
});

const RIVAL_SIZE = 0.6; // much smaller than this, and the second attempt is only a cost
const CODER = /cod(e|er|estral|ing)|devstral|starcoder/i;
const byId = (list, id) => list.find((m) => same(m.id, id)) ?? null;
const size = (m) => (m?.paramsB ? `${m.paramsB}B` : 'size unknown');

registerSchema(() => {
  db.exec(`
  -- Every change of model for an agent: who made it and why. The current state is a setting; this is
  -- the history, so "why did the security agent switch model last week" has an answer.
  CREATE TABLE IF NOT EXISTS model_assignment_log (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    ts       INTEGER NOT NULL,
    agent    TEXT NOT NULL,
    decided_by TEXT NOT NULL,      -- a manager's name, or 'operator'
    model    TEXT,
    previous TEXT,
    kind     TEXT NOT NULL,        -- baseline | specialist | escalated | proven | fallback | pinned | allowed | unpinned
    reason   TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_model_assignment_agent ON model_assignment_log(agent, id);
  `);
});

/* ------------------------------ availability ------------------------------ */

/** Models an agent could use. What makes one of them usable is in `usableModels.js`. */
export const usableModels = (detected = getDetected(), limits) => usableOf(detected?.models, limits);

let refreshing = null;
/** Keep "available right now" true without making anybody wait for the network. */
export function refreshIfStale() {
  const at = getDetected()?.detectedAt ?? 0;
  if (Date.now() - at < RULES.staleMs || refreshing) return;
  refreshing = detectModels().catch(() => {}).finally(() => { refreshing = null; });
}

/* -------------------------------- decision -------------------------------- */

const failing = (s) => !!s && s.decided >= RULES.failMinTrials && s.failed / s.decided >= RULES.failRate;
const record = (s) => `${s.landed} of ${s.decided} landed`;

/** The next model up: the smallest one that is clearly bigger than `from` and not itself failing. */
function nextUp(models, from, stats) {
  if (!from?.paramsB) return null;
  return models
    .filter((m) => m.paramsB && m.paramsB > from.paramsB * 1.1 && !failing(stats.get(norm(m.id))))
    .sort((a, b) => a.paramsB - b.paramsB)[0] ?? null;
}

/**
 * The manager's decision for one agent. Pure: everything it uses is an argument.
 * @returns {{model:string|null, kind:string, reason:string, advice?:string}}
 */
export function decide({ agentId, models, baselineId, currentId = null, stats = new Map(), fits = () => true }) {
  const out = (m, kind, reason, extra = {}) => ({ model: m?.id ?? null, kind, reason, ...extra });
  if (!models.length) return out(null, 'baseline', 'no usable model is known right now, so the configured one stays');

  const base = byId(models, baselineId);
  if (!base) {
    // The configured model is gone (or cannot call tools). Take the strongest one there is; between
    // equals, the one already in memory, which saves a load that can take minutes.
    const best = strongest(models);
    return out(best, 'fallback', `${baselineId || 'the configured model'} is not usable right now; ${best.id} is the strongest available (${size(best)})`);
  }

  const current = byId(models, currentId) ?? base;
  const now = stats.get(norm(current.id));

  if (failing(now)) {
    const up = nextUp(models, current, stats);
    if (up) return out(up, 'escalated', `${current.id} fails too often on this agent's tasks (${record(now)}); moving up to ${up.id} (${size(up)})`);
    const other = models.find((m) => !same(m.id, current.id) && !failing(stats.get(norm(m.id))) && (m.paramsB ?? 0) >= (current.paramsB ?? 0) * RULES.sameSize);
    if (other) return out(other, 'escalated', `${current.id} fails too often on this agent's tasks (${record(now)}); trying ${other.id}, of a similar size`);
    return out(current, 'baseline', `${current.id} fails too often (${record(now)}) but nothing stronger is installed`, {
      advice: `The ${agentId} agent needs a stronger model than ${current.id} (${size(current)}): install one from the Models page.`,
    });
  }

  // Somebody else has done measurably better on THIS agent's work.
  const rate = (s) => s?.successRate ?? 0;
  const better = models
    .filter((m) => !same(m.id, current.id))
    .map((m) => ({ m, s: stats.get(norm(m.id)) }))
    .filter(({ s }) => s && s.decided >= RULES.provenMinTrials && now && now.decided >= RULES.failMinTrials && rate(s) >= rate(now) + RULES.provenBy)
    .sort((a, b) => rate(b.s) - rate(a.s))[0];
  if (better) return out(better.m, 'proven', `${better.m.id} does better on this agent's tasks (${record(better.s)}, against ${record(now)} for ${current.id})`);

  // Already moved off the configured model, and nothing says to go back.
  if (!same(current.id, base.id)) return out(current, 'kept', `${current.id} stays: ${now?.decided ? record(now) : 'no result yet to judge it by'}`);

  if (!PROSE_AGENTS.has(agentId) && !CODER.test(base.id) && !(now?.decided >= RULES.failMinTrials)) {
    const coders = models
      .filter((m) => CODER.test(m.id) && !failing(stats.get(norm(m.id))) && m.paramsB && base.paramsB && m.paramsB >= base.paramsB * RULES.sameSize)
      .sort((a, b) => b.paramsB - a.paramsB);
    const coder = coders.find(fits);
    if (coder) return out(coder, 'specialist', `this agent writes code and ${coder.id} (${size(coder)}) is code-specialised and at least as large as ${base.id}`);
    // A name is a hunch. It is not worth loading a model from the disk every time the work passes from one agent to the next.
    if (coders.length) return out(base, 'baseline', `${base.id} stays: ${coders[0].id} is made for code, but this computer cannot hold both in memory, and they would be loaded in turn at every step`);
  }
  return out(base, 'baseline', now?.decided ? `${base.id} is doing fine (${record(now)})` : `${base.id} is the configured model and there is no result yet that says otherwise`);
}

/* ---------------------------------- state --------------------------------- */

const KEY = 'modelAssignments';
const read = () => {
  const s = getSetting(KEY, null) || {};
  return { auto: s.auto !== false, duels: s.duels === true, agents: s.agents || {}, pins: s.pins || {}, allowed: s.allowed || {} };
};
const write = (s) => setSetting(KEY, s);

const among = (list, id) => list.some((x) => same(x, id));
knowWhatIsThere({ isForAgents: (id) => { const { pins, allowed } = read(); return among([...Object.values(pins), ...Object.values(allowed).flat()], id); } });
/** Who judges or advises writes nothing: it works with the model of the review, not with one chosen from how its changes went. */
const onlyReads = (agentId) => (specialist(agentId)?.role ?? 'writes') !== 'writes';
/** What this agent can use right now. A model somebody named for it is a choice of theirs, like a pin: wherever it runs. */
function modelsOf(agentId, state, { chosen = [], ...more } = {}) {
  const may = state.allowed[agentId] ?? [];
  const all = usableModels(undefined, { ...more, chosen: [...chosen, ...may] });
  return may.length ? all.filter((m) => among(may, m.id)) : all;
}
/** The model its manager starts from: the one of the phase or, when this agent may not use it, the strongest of those it may. */
function startOf(agentId, state, configured, models) {
  const may = state.allowed[agentId] ?? [];
  return !may.length || among(may, configured) ? configured : strongest(models)?.id ?? may[0];
}

function logChange({ agent, by, model, previous, kind, reason }) {
  db.prepare('INSERT INTO model_assignment_log (ts, agent, decided_by, model, previous, kind, reason) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(Date.now(), agent, by, model ?? null, previous ?? null, kind, reason);
  emit('models.assigned', { agent, manager: by, model, previous, kind, reason });
  lg.info(`${agent}: ${previous || '(configured)'} → ${model || '(configured)'} — ${by}: ${reason}`);
}

/**
 * A manager reviews the models of its own agents. Called from the manager's periodic analysis.
 * @returns {{agent:string, model:string|null, kind:string, reason:string, advice?:string}[]}
 */
export function reviewAssignments(manager, { memoryBytes = os.totalmem() } = {}) {
  const mine = agentsOf(manager);
  if (!mine.length) return [];
  refreshIfStale();
  const state = read();
  if (!state.auto || !getDetected()) return [];
  const configured = modelFor('implement');
  const models = usableModels(undefined, { memoryBytes, chosen: [configured] });
  const decisions = [];
  // Whether one more model can be in memory together with those the agents already use.
  const sizeOf = (id) => byId(models, id)?.sizeGB ?? 0;
  const inUse = () => new Set([configured, ...assignableAgents().map((a) => state.pins[a] ?? state.agents[a]?.model)].filter(Boolean).map(norm));
  const fits = (m) => {
    const used = inUse();
    return used.has(norm(m.id)) || [...used].reduce((sum, id) => sum + sizeOf(id), m.sizeGB ?? 0) <= (memoryBytes / 1e9) * RULES.maxMemoryShare;
  };
  let dirty = false;
  for (const agent of mine) {
    const previous = state.agents[agent]?.model ?? null;
    // Taken only because the configured one was missing: that is looked at again each time, and is not a choice that stays.
    const stoodIn = state.agents[agent]?.kind === 'fallback';
    const its = modelsOf(agent, state, { memoryBytes, chosen: [configured] });
    if (onlyReads(agent) || (state.allowed[agent]?.length && !its.length)) continue; // nothing to choose for it
    const baselineId = startOf(agent, state, configured, its);
    const d = decide({ agentId: agent, models: its, baselineId, currentId: stoodIn ? null : previous, stats: agentModelStats(agent), fits });
    decisions.push({ agent, ...d });
    if (d.kind === 'kept' || !d.model) continue;
    // The configured model is stored as "no assignment": if the operator changes it tomorrow, agents
    // sitting on the default must follow, not stay stuck on yesterday's.
    const next = same(d.model, baselineId) ? null : d.model;
    if ((next ?? '') === (previous ?? '')) continue;
    if (next) state.agents[agent] = { model: next, by: manager, kind: d.kind, reason: d.reason, at: Date.now() };
    else delete state.agents[agent];
    dirty = true;
    logChange({ agent, by: manager, model: next, previous, kind: d.kind, reason: d.reason });
  }
  if (dirty) write(state);
  return decisions;
}

/** The operator's word: `model` pins the agent to it, null gives the choice back to the manager. */
export const pinModel = (agent, model, { by = 'operator' } = {}) => chooseModels({ agents: [agent], way: model ? 'fixed' : 'manager', models: model ? [model] : [], by });

export const WAYS = Object.freeze(['manager', 'among', 'fixed']);
/** What people decided about the models, and not what the managers picked: read once for all the agents. */
export function choicesFor() {
  const { pins, allowed, auto, duels } = read();
  return {
    of: (agent) => ({ way: pins[agent] ? 'fixed' : allowed[agent]?.length ? 'among' : 'manager', models: pins[agent] ? [pins[agent]] : allowed[agent] ?? [] }),
    all: { managersChoose: auto, twoOnTrial: duels },
  };
}
/**
 * A person says which models some agents may use: `manager` every one there is, `among` only the ones named, and their
 * manager picks between those; `fixed` always the same one. All the agents or none: half a choice is hard to notice.
 */
export function chooseModels({ agents = [], way, models = [], by = 'operator' } = {}) {
  const refuse = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  const who = [...new Set([agents].flat().map(String))];
  const which = [...new Map([models].flat().map((m) => String(m ?? '').trim()).filter(Boolean).map((m) => [norm(m), m])).values()];
  if (!who.length) refuse('Say for which agents.');
  if (!WAYS.includes(way)) refuse('Say how the model is chosen.');
  for (const agent of who) if (!assignableAgents().includes(agent)) refuse(`unknown agent "${agent}"`);
  if (way === 'among' && !which.length) refuse('Choose at least one model: with none the agent could not work.');
  if (way === 'fixed' && which.length !== 1) refuse('Choose one model.');
  const known = getDetected()?.models;
  if (way !== 'manager' && known?.length) {
    const can = usableModels(undefined, { chosen: which });
    for (const m of which) {
      if (!byId(known, m)) refuse(`${m} is not installed`);
      if (!isApproved(placeOf(m).name)) refuse(`the company has not approved the model ${m}`);
      if (!byId(can, m)) refuse(`${m} cannot be used by an agent: it must be able to chat and to call tools`);
    }
  }
  inOneWrite(() => {
    const state = read();
    for (const agent of who) {
      const previous = state.pins[agent] ?? state.agents[agent]?.model ?? null;
      if (way === 'manager' && !state.pins[agent] && !state.allowed[agent]) continue;
      delete state.pins[agent]; // one model, or a list: the two together would say different things
      delete state.allowed[agent];
      if (way === 'fixed') state.pins[agent] = which[0];
      if (way === 'among') state.allowed[agent] = which;
      if (way === 'among' && state.agents[agent] && !among(which, state.agents[agent].model)) delete state.agents[agent];
      write(state);
      logChange({
        agent, by: by || 'operator', model: way === 'fixed' ? which[0] : modelForAgent(agent).model, previous, kind: { fixed: 'pinned', among: 'allowed', manager: 'unpinned' }[way],
        reason: way === 'fixed' ? 'pinned by the operator' : way === 'among' ? `it may use only ${which.join(', ')}` : `${managerOf(agent)} decides again`,
      });
    }
  });
  return assignmentsSnapshot();
}

/** The agents a person left only some models, none of which is there now: what they get to do fails. */
export function withoutModel() {
  if (!getDetected()?.models?.length) return []; // then nobody has one, and that is said elsewhere
  const state = read();
  return assignableAgents().filter((a) => !state.pins[a] && state.allowed[a]?.length && !modelsOf(a, state).length).map((agent) => ({ agent, models: state.allowed[agent] }));
}

export function setAutoAssign(on) {
  write({ ...read(), auto: !!on });
  return assignmentsSnapshot();
}

/* -------------------------------- resolution ------------------------------ */

/** The model of the phase, and whether it is the one somebody chose or one that takes its place. */
function ofThePhase(agentId, role, model) {
  const { from, missing } = inForce(role);
  if (missing && missing !== model) return { model, source: 'fallback', by: managerOf(agentId), reason: `${missing} is not installed: ${model} works in its place` };
  if (from === 'installed') return { model, source: 'installed', by: null, reason: 'the strongest model installed: nobody chose another' };
  return { model, source: 'phase', by: null, reason: `configured for the ${role} phase` };
}

/**
 * The model `agentId` should use for `task`, with the reason. Never throws, never waits.
 * @returns {{model:string, source:'pinned'|'manager'|'allowed'|'phase'|'installed'|'routing'|'fallback', by:string|null, reason:string, unavailable?:true}}
 */
export function modelForAgent(agentId, task = null, { role = 'implement' } = {}) {
  let configured = '';
  try {
    configured = modelFor(role);
    refreshIfStale();
    const state = read();
    const may = state.allowed[agentId] ?? [];
    const models = modelsOf(agentId, state, { chosen: [configured, state.pins[agentId]] });
    if (may.length && !models.length && getDetected()?.models?.length) {
      return { model: may[0], source: 'allowed', by: 'operator', unavailable: true, reason: 'none of the models it may use is available now' };
    }
    const usable = (id) => (!may.length || among(may, id)) && (!models.length || !!byId(models, id)); // nothing known → do not second-guess
    if (state.pins[agentId] && usable(state.pins[agentId])) {
      return { model: state.pins[agentId], source: 'pinned', by: 'operator', reason: 'pinned by the operator' };
    }
    const a = state.auto && role === 'implement' ? state.agents[agentId] : null;
    const chosen = a && usable(a.model)
      ? { model: a.model, source: 'manager', by: a.by, reason: a.reason }
      : may.length && !among(may, configured)
        ? { model: startOf(agentId, state, configured, models), source: 'allowed', by: 'operator', reason: 'the strongest of the models it may use' }
        : ofThePhase(agentId, role, configured);
    if (!usable(chosen.model)) {
      const d = decide({ agentId, models, baselineId: configured });
      return { model: d.model ?? configured, source: 'fallback', by: managerOf(agentId), reason: d.reason };
    }
    const r = routeDecision(role, task, { baseline: chosen.model, only: may });
    return r.routed ? { model: r.model, source: 'routing', by: null, reason: r.reason } : chosen;
  } catch (e) {
    return { model: configured, source: 'phase', by: null, reason: `configured model (${e.message})` };
  }
}

/**
 * Who judges a change, given the models that wrote it.
 *
 * The one the operator named for the job, always. Otherwise not the one that wrote it: a model reads its
 * own work with the same blind spots it was written with. It must be of a similar size, because a much
 * smaller judge is worse than the same one twice.
 *
 * @returns {{model:string, sameAsWriter:boolean}}
 */
export function reviewerFor(role, writers = []) {
  const configured = modelFor(role);
  const wrote = (id) => writers.some((w) => same(w, id));
  if (same(chosenModelFor(role), configured) || !wrote(configured) || placeOf(configured).remote) return { model: configured, sameAsWriter: wrote(configured) };
  try {
    refreshIfStale();
    const models = usableModels(undefined, { chosen: [configured] });
    const least = (byId(models, configured)?.paramsB ?? 0) * RULES.sameSize;
    const other = models
      .filter((m) => !wrote(m.id) && m.paramsB && m.paramsB >= least && least > 0)
      .sort((a, b) => Number(!!b.loaded) - Number(!!a.loaded) || b.paramsB - a.paramsB)[0];
    if (other) return { model: other.id, sameAsWriter: false };
  } catch (e) { lg.debug?.(`no other reviewer: ${e.message}`); }
  return { model: configured, sameAsWriter: true };
}

/** The same, for one of the agents that judge or advise: what a person chose for it comes first. */
export function readerFor(agentId, role, writers = []) {
  let state;
  try { state = read(); } catch { return reviewerFor(role, writers); }
  const wrote = (id) => writers.some((w) => same(w, id));
  const pin = state.pins[agentId];
  const may = state.allowed[agentId] ?? [];
  const models = modelsOf(agentId, state, { chosen: [pin] });
  if (pin && (!models.length || byId(models, pin))) return { model: pin, sameAsWriter: wrote(pin) };
  if (!may.length) return reviewerFor(role, writers);
  const model = strongest(models.filter((m) => !wrote(m.id)))?.id ?? strongest(models)?.id ?? may[0];
  return { model, sameAsWriter: wrote(model) };
}

/**
 * Who should try again after `failedModel` produced nothing? The agent's normal model if the task had
 * been sent a size down, otherwise the next size up. Null when there is nobody stronger: repeating the
 * same request to the same model costs as much as the first time and rarely ends differently.
 */
export function escalationFor(agentId, failedModel, { source = null } = {}) {
  try {
    if (source === 'pinned') return null; // the operator chose; retrying elsewhere would overrule them
    const models = modelsOf(agentId, read(), { chosen: [failedModel, modelFor('implement')] });
    const failed = byId(models, failedModel);
    if (!failed) return null;
    const normal = byId(models, modelForAgent(agentId).model);
    if (normal && !same(normal.id, failed.id) && (normal.paramsB ?? 0) > (failed.paramsB ?? 0)) return normal.id;
    return nextUp(models, failed, agentModelStats(agentId))?.id ?? null;
  } catch {
    return null;
  }
}

/** Whether a critical task is done twice, by two models. Off until somebody asks for it: it takes twice the time. */
export const duelsOn = () => { try { return read().duels; } catch { return false; } };
export function setDuels(on) { write({ ...read(), duels: !!on }); return assignmentsSnapshot(); }

/** The other model for a critical task: of a similar size, not one that fails, with the best results on this agent's work. */
export function rivalOf(agentId, model) {
  const models = modelsOf(agentId, read(), { chosen: [model] });
  const least = (byId(models, model)?.paramsB ?? 0) * RIVAL_SIZE;
  const stats = agentModelStats(agentId);
  const of = (m) => stats.get(norm(m.id));
  return models.filter((m) => !same(m.id, model) && !failing(of(m)) && (m.paramsB ?? 0) >= least)
    .sort((a, b) => (of(b)?.successRate ?? 0) - (of(a)?.successRate ?? 0) || (b.paramsB ?? 0) - (a.paramsB ?? 0))[0]?.id ?? null;
}

/** Record that `model` took on a task: this is the evidence the managers decide on. */
export function recordAttempt({ taskId, iterationId, model }) {
  return recordModelAttempt({ taskId, iterationId, role: 'implement', model, paramsB: byId(getDetected()?.models ?? [], model)?.paramsB ?? null });
}

/** Everything the dashboard needs: per agent the model in force, who chose it, why, and its record. */
export function assignmentsSnapshot({ historyLimit = 40 } = {}) {
  const state = read();
  const detected = getDetected();
  const every = (detected?.models ?? []).filter((m) => m.chat !== false);
  const usable = new Set(usableModels().map((m) => m.id));
  const pickable = new Set(usableModels(undefined, { chosen: every.map((m) => m.id) }).map((m) => m.id)); // when a person asks for it
  return {
    auto: state.auto,
    duels: state.duels,
    configured: modelFor('implement'),
    detectedAt: detected?.detectedAt ?? null,
    models: every.map((m) => ({ ...m, usable: usable.has(m.id), pickable: pickable.has(m.id) })),
    agents: assignableAgents().map((agent) => {
      const r = modelForAgent(agent, null, { role: specialist(agent)?.role === 'researches' ? 'research' : onlyReads(agent) ? 'review' : 'implement' });
      return {
        agent, manager: managerOf(agent), ...r,
        pinned: state.pins[agent] ?? null,
        pinUnavailable: !!state.pins[agent] && r.source !== 'pinned',
        unavailable: !!r.unavailable,
        allowed: state.allowed[agent] ?? [],
        way: state.pins[agent] ? 'fixed' : state.allowed[agent]?.length ? 'among' : 'manager',
        assigned: state.agents[agent] ?? null,
        record: [...agentModelStats(agent).values()].filter((s) => s.trials > 0),
      };
    }),
    history: db.prepare('SELECT * FROM model_assignment_log ORDER BY id DESC LIMIT ?').all(historyLimit),
  };
}

import { getSetting, setSetting } from '../db.js';
import { emit } from '../bus.js';

/**
 * WHAT A PERSON DECIDES ABOUT THE MANAGERS.
 *
 * Three things were written in the code, so nobody could change them: the numbers that make a manager raise its
 * voice, how far each one may go by itself, and who is right when two of them want different things.
 */
export const NAMES = Object.freeze([
  'Operations', 'Risk', 'Security', 'Workbench', 'Data', 'Quality', 'Reliability', 'Director', 'Implementation', 'Reviews', 'Throughput', 'Costs', 'Services', 'Deployment',
  'Compliance', 'Knowledge', 'Context', 'Insights',
]);

const T = (manager, value, min, max, unit, text) => Object.freeze({ manager, value, min, max, unit, text });
/** `unit` is one of: days, %, points, seconds, runs, cases, GB, times. */
export const THRESHOLDS = Object.freeze({
  judgeDays: T(null, 14, 1, 365, 'days', 'How many days of work the managers judge. What is older no longer counts'),
  minCases: T(null, 5, 2, 100, 'cases', 'Decided proposals needed before an agent is judged'),
  passRate: T('Quality', 50, 0, 100, '%', 'Alarm when fewer proposals than this pass the checks'),
  approvalRate: T('Quality', 25, 0, 100, '%', 'Say so when you approve fewer proposals than this'),
  iterationScore: T('Quality', 60, 0, 100, 'points', 'Alarm when the average score of the runs is below this'),
  effectiveness: T('Insights', 20, 0, 100, '%', 'Point out an agent when fewer of its proposals than this land'),
  slowRunSeconds: T('Throughput', 600, 30, 7200, 'seconds', 'Call the runs of an agent slow above this'),
  failuresInARow: T('Operations', 3, 2, 50, 'runs', 'Alarm after this many failures in a row'),
  stopAfterFailures: T('Operations', 0, 0, 100, 'runs', 'Stop the improvement cycle after this many failures in a row. 0 never stops it'),
  freeDiskGb: T('Operations', 5, 0, 1000, 'GB', 'Alarm when the disk has less free space than this'),
  freeMemoryPct: T('Operations', 8, 0, 90, '%', 'Alarm when less memory than this is free'),
  bootSlowdown: T('Workbench', 2, 1.1, 20, 'times', 'Say so when the app takes this many times longer to start than it used to'),
  budgetWarnPct: T('Costs', 80, 10, 100, '%', 'Say so when this much of the budget is used'),
  scanDays: T('Security', 7, 1, 365, 'days', 'Ask for a new check of the libraries after this long'),
  reviewDays: T('Reviews', 2, 0, 90, 'days', 'Say so when a change has waited this long for a review'),
  forgottenDays: T('Knowledge', 120, 14, 1000, 'days', 'Call a lesson forgotten when nobody has needed it for this long'),
  remindDays: T('Director', 3, 0, 90, 'days', 'Remind you of what has waited for you this long. 0 never reminds'),
});

const read = (key, fallback) => { try { return getSetting(key, fallback) ?? fallback; } catch { return fallback; } }; // no project open: the defaults
const bad = (message) => Object.assign(new Error(message), { status: 400 });

export function threshold(key) {
  const own = read('manager.thresholds', {})[key];
  return Number.isFinite(own) ? own : THRESHOLDS[key].value;
}

/** `null` puts a number back to the one that comes with ISL. */
export function setThresholds(patch = {}) {
  const next = { ...read('manager.thresholds', {}) };
  for (const [key, value] of Object.entries(patch)) {
    const t = Object.hasOwn(THRESHOLDS, key) ? THRESHOLDS[key] : null;
    if (!t) throw bad(`there is no threshold called "${key}"`);
    if (value === null || value === t.value) { delete next[key]; continue; }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < t.min || value > t.max) throw bad(`"${key}" must be a number from ${t.min} to ${t.max}`);
    next[key] = value;
  }
  setSetting('manager.thresholds', next);
}

/* ------------------------------- how far ---------------------------------- */

/**
 *   observes   it watches and answers. It advises nothing and touches nothing.
 *   proposes   it says what it would do, with a button.
 *   acts       it does it, and says so.
 * The choice of the models is apart: it has its own switch, on the Models page. Only `observes` stops that too.
 */
export const FREEDOMS = Object.freeze(['observes', 'proposes', 'acts']);
const ACTS_FROM_THE_START = new Set(['Director', 'Services']);
export const usualFreedom = (name) => (ACTS_FROM_THE_START.has(name) ? 'acts' : 'proposes');
export function freedomOf(name) {
  const own = read('manager.freedom', {})[name];
  return FREEDOMS.includes(own) ? own : usualFreedom(name);
}
export const mayAct = (name) => freedomOf(name) === 'acts';

export function setFreedom(patch = {}) {
  const next = { ...read('manager.freedom', {}) };
  for (const [name, level] of Object.entries(patch)) {
    if (!NAMES.includes(name)) throw bad(`there is no manager called "${name}"`);
    if (!FREEDOMS.includes(level)) throw bad(`a manager can be one of: ${FREEDOMS.join(', ')}`);
    next[name] = level;
  }
  setSetting('manager.freedom', next);
}

/* ------------------------------ who is right ------------------------------ */

const HELD_MS = 6 * 3_600_000;
export function precedence() {
  const own = read('manager.order', []).filter((n) => NAMES.includes(n));
  return [...own, ...NAMES.filter((n) => !own.includes(n))];
}
export function setPrecedence(order) {
  if (!Array.isArray(order) || new Set(order).size !== NAMES.length || order.some((n) => !NAMES.includes(n))) throw bad('the order must name every manager once');
  setSetting('manager.order', order);
}
/** A person comes before all of them. */
const rank = (who) => precedence().indexOf(who);

/** Who has already decided about this, when that one comes before `name`. */
export function decidedBy(topic, name) {
  const held = read('manager.claims', {})[topic];
  return held && held.by !== name && Date.now() - held.at < HELD_MS && rank(held.by) < rank(name) ? held : null;
}

/**
 * Take a decision about `topic` ("parallel", "batch", "agent:tests"). Two managers that want different numbers would
 * otherwise undo each other for ever, each one sure to be putting things right.
 * @returns {{by, at}|null} who already decided and comes first, or null when the decision is taken
 */
export function decideOn(topic, name) {
  const held = decidedBy(topic, name);
  if (held) return held;
  try { setSetting('manager.claims', { ...read('manager.claims', {}), [topic]: { by: name, at: Date.now() } }); } catch { /* no project open */ }
  return null;
}

/* --------------------------------- all of it ------------------------------ */

export const policySnapshot = () => ({
  thresholds: Object.entries(THRESHOLDS).map(([key, t]) => ({ key, ...t, usual: t.value, value: threshold(key) })),
  freedoms: FREEDOMS,
  freedom: Object.fromEntries(NAMES.map((n) => [n, freedomOf(n)])),
  order: precedence(),
});

export function changePolicy({ thresholds, freedom, order } = {}) {
  if (thresholds) setThresholds(thresholds);
  if (freedom) setFreedom(freedom);
  if (order) setPrecedence(order);
  emit('config.changed', { what: 'managers' });
  return policySnapshot();
}

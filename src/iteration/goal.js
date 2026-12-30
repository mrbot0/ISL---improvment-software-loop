import { computeMetrics, getSetting, setSetting } from '../db.js';
import { countFeaturesByStatus } from '../db_iteration.js';
import { lastComplianceRun } from '../bestpractices/complianceDb.js';
import { projectAreas } from '../context/contextAgent.js';
import { lastCoverage } from './coverageRun.js';
import { healthReport } from './healthIndex.js';
import { emit } from '../bus.js';
import { ofField } from '../core/ofField.js';

/**
 * THE OBJECTIVE, AND HOW FAR IT IS.
 *
 * "Make it more solid" steers the choice of the work and never ends. With a figure to reach, what is missing is a
 * number, and the day it is reached somebody says so.
 */
const M = (unit, read, less = false) => Object.freeze({ unit, read, less });
export const MEASURES = Object.freeze({
  coverage: M('%', () => lastCoverage()?.totals?.pct ?? null),
  health: M('points', () => healthReport({ limit: 2 }).score ?? null),
  passRate: M('%', () => computeMetrics({ days: 14 }).verification.passRate),
  compliance: M('points', () => lastComplianceRun()?.score ?? null),
  backlog: M('entries', () => countFeaturesByStatus().pending ?? 0, true), // fewer is better
});
const now = (measure) => { try { return MEASURES[measure].read(); } catch { return null; } };

/** Never fails: an objective without a measure, or a measure nobody has taken yet, is an objective all the same. */
export function goalProgress(goal = getSetting('projectGoal', null)) {
  if (!goal?.measure || !MEASURES[goal.measure]) return null;
  const { unit, less } = MEASURES[goal.measure];
  const at = now(goal.measure);
  const { start, target } = goal;
  const reached = at !== null && (less ? at <= target : at >= target);
  const way = start === null ? 0 : Math.abs(target - start);
  const done = at === null || start === null ? 0 : (less ? start - at : at - start);
  return { measure: goal.measure, unit, start, target, now: at, reached, pct: reached ? 100 : way ? Math.min(99, Math.max(0, Math.round((done / way) * 100))) : 0 };
}

/** The health to reach, when that is what the objective of the project is measured by. */
export const healthGoal = (goal = getSetting('projectGoal', null)) => (goal?.measure === 'health' ? goal.target : null);

export const goalAnswer = (goal = getSetting('projectGoal', null)) => ({
  ...(goal || { text: '', area: '' }), areas: projectAreas(), progress: goalProgress(goal),
  measures: Object.entries(MEASURES).map(([key, m]) => ({ key, unit: m.unit, less: m.less, now: now(key) })),
});

const bad = (message) => Object.assign(new Error(message), { status: 400 });
export function setGoal({ text = '', area = '', measure = '', target = null } = {}) {
  const said = String(text || '').slice(0, 400).trim();
  const before = getSetting('projectGoal', null);
  if (!said) { setSetting('projectGoal', null); emit('config.changed', { what: 'goal' }); return goalAnswer(null); }
  const goal = { text: said, area: [...projectAreas(), before?.area].includes(String(area)) ? String(area) : '', setAt: Date.now() };
  if (measure) {
    if (!Object.hasOwn(MEASURES, measure)) throw bad(`an objective can be measured by one of: ${Object.keys(MEASURES).join(', ')}`);
    const n = Number(target);
    if (target === null || target === '' || !Number.isFinite(n) || n < 0 || (MEASURES[measure].unit !== 'entries' && n > 100)) throw ofField('target', bad('say the figure to reach, as a number'));
    // The way done is counted from the day the figure was chosen, not from the last time the text was corrected.
    const kept = before?.measure === measure && before.target === n;
    Object.assign(goal, { measure, target: n, start: kept ? before.start : now(measure), ...(kept && { setAt: before.setAt }) });
  }
  setSetting('projectGoal', goal);
  emit('config.changed', { what: 'goal' });
  return goalAnswer(goal);
}

import { audit, getPlatformSetting, setPlatformSetting } from '../platform/platformDb.js';
import { getRates } from './costMeter.js';

/**
 * WHAT WORK COSTS IN THIS COMPANY.
 *
 * Hours saved and hours owed are estimates, and an estimate is worth what it is made of. So every figure in it is here,
 * one can read it next to the result, and whoever runs ISL can put their own in its place. Nothing else multiplies by a
 * number that is not in this list.
 */
const KEY = 'company.figures';

/** [usual, lowest, highest] */
const FIGURES = {
  hourly: [50, 0, 10_000], //            what an hour of a developer costs
  minutesPerChange: [45, 0, 2400], //    understanding what to do, checking it, describing it: whatever its size
  linesPerHour: [40, 1, 2000], //        lines written by a person in an hour, on top of that
  mostHours: [8, 0.5, 200], //           no change is worth more than this, however long
  reviewMinutes: [10, 0, 480], //        what a person spends on a change that waited for them
  machineHourly: [0, 0, 1000], //        an hour of this computer at work with its own models
  minutesPerLine: [30, 1, 480], //       what a line of this code cost to write: the debt is compared with it
};
const USUAL = Object.fromEntries(Object.entries(FIGURES).map(([k, [usual]]) => [k, usual]));

/** @returns the figures in force; `chosen` says whether somebody of the company looked at them */
export function companyFigures() {
  const kept = getPlatformSetting(KEY, null);
  return { ...USUAL, ...(kept || {}), currency: getRates().currency || 'EUR', chosen: !!kept };
}

export function setCompanyFigures(patch, actor = 'system') {
  const next = { ...USUAL, ...(getPlatformSetting(KEY, null) || {}) };
  for (const [name, value] of Object.entries(patch ?? {})) {
    const known = FIGURES[name];
    if (!known) throw new Error(`unknown figure: ${name}`);
    const n = typeof value === 'string' && !value.trim() ? NaN : Number(value);
    if (!Number.isFinite(n) || n < known[1] || n > known[2]) throw new Error(`${name} must be a number from ${known[1]} to ${known[2]}`);
    next[name] = n;
  }
  setPlatformSetting(KEY, next);
  audit('company.figures_changed', { actor, detail: next });
  return companyFigures();
}

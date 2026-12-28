import { COMPANY_RULES, companyRules } from '../core/companyRules.js';
import { validatePolicy } from '../core/policy.js';
import { audit, setPlatformSetting } from './platformDb.js';

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const percent = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw bad('Write a number from 0 to 100, or leave it empty.');
  return Math.round(n);
};
const oneOf = (v, among, what) => { if (!among.includes(v)) throw bad(`${what} must be one of ${among.map((x) => x ?? 'empty').join(', ')}`); return v; };

/** Change what the company asks of every project. What is not in `patch` stays as it is. */
export function setCompanyRules(patch = {}, actor = 'system') {
  const now = companyRules();
  const gates = { ...now.gates, ...patch.gates };
  const coverage = { ...now.coverage, ...patch.coverage };
  const paths = patch.protectedPaths === undefined ? now.protectedPaths : patch.protectedPaths;
  const rules = patch.rules === undefined ? now.rules : patch.rules;
  if (!Array.isArray(paths)) throw bad('paths must be a list');
  const errors = validatePolicy({ rules });
  if (errors.length) throw bad(`invalid policy: ${errors.join('; ')}`);
  // A name of these is written next to the change it stopped, beside the ones of the project: it says whose it is.
  const next = {
    gates: {
      minScore: percent(gates.minScore), maxRisk: oneOf(gates.maxRisk || null, [null, 'low', 'medium'], 'maxRisk'),
      requireTests: !!gates.requireTests, blockOnHighCve: !!gates.blockOnHighCve,
    },
    coverage: { mode: oneOf(coverage.mode, ['off', 'advisory', 'enforce'], 'coverage.mode'), minPct: percent(coverage.minPct) },
    protectedPaths: [...new Set(paths.map((p) => String(p).trim()).filter(Boolean))].slice(0, 200),
    rules: rules.map((r) => ({ ...r, id: r.id.startsWith('company/') ? r.id : `company/${r.id}` })),
    personReleases: patch.personReleases === undefined ? now.personReleases : !!patch.personReleases,
    version: now.version + 1, updatedAt: Date.now(), updatedBy: actor,
  };
  setPlatformSetting(COMPANY_RULES, next);
  audit('company.rules_changed', { actor, detail: { version: next.version, gates: next.gates, coverage: next.coverage, protectedPaths: next.protectedPaths.length, rules: next.rules.length, personReleases: next.personReleases } });
  return next;
}

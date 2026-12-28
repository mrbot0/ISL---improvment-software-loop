import { getPlatformSetting } from '../platform/platformDb.js';

/**
 * WHAT THE COMPANY ASKS OF EVERY PROJECT.
 *
 * Each project has its checks, its protected files, its rules on approvals. In a company somebody answers for all of
 * them, and going round eighty projects to look is not an answer. What is written here holds everywhere, and a project
 * can only ask for more: of two values the stricter counts, two lists of files are added up, and the rules on approvals
 * are read together with those of the project.
 *
 * Nothing is asked until an administrator writes it. Here it is read; `platform/companyRulesAdmin.js` changes it.
 */
export const COMPANY_RULES = 'company.rules';

export const NOTHING_ASKED = Object.freeze({
  gates: Object.freeze({ minScore: null, maxRisk: null, requireTests: false, blockOnHighCve: false }),
  coverage: Object.freeze({ mode: 'off', minPct: null }),
  protectedPaths: Object.freeze([]),
  rules: Object.freeze([]),
  personReleases: false,
  version: 0, updatedAt: null, updatedBy: null,
});

export function companyRules() {
  const kept = getPlatformSetting(COMPANY_RULES, null);
  if (!kept) return NOTHING_ASKED;
  return { ...NOTHING_ASKED, ...kept, gates: { ...NOTHING_ASKED.gates, ...kept.gates }, coverage: { ...NOTHING_ASKED.coverage, ...kept.coverage } };
}

const RISK = ['low', 'medium', 'high'];
/** The gates of a project with what the company asks on top. */
export function stricterGates(own, asked = companyRules().gates) {
  return {
    ...own,
    minScore: Math.max(own.minScore, asked.minScore ?? 0),
    maxRisk: asked.maxRisk && RISK.indexOf(asked.maxRisk) < RISK.indexOf(own.maxRisk) ? asked.maxRisk : own.maxRisk,
    requireTests: own.requireTests || asked.requireTests,
    blockOnHighCve: own.blockOnHighCve || asked.blockOnHighCve,
  };
}

const MODES = ['off', 'advisory', 'enforce'];
export const stricterMode = (own, asked) => MODES[Math.max(MODES.indexOf(own), MODES.indexOf(asked))];

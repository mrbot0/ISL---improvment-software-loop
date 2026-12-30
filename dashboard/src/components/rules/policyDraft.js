/**
 * The approval policy while it is being edited: rules carry a key of their own, so a field keeps its
 * focus when a rule is renamed or another one is removed.
 */
let last = 0;
const keyed = (rule) => ({ key: ++last, rule });

export const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** What each condition is filled in with. One the server adds later is a list of words until it is known here. */
export const CONDITION_TYPES = {
  paths: { type: 'words', label: 'Changed files', hint: 'Patterns separated by commas, for example payments/**' },
  risk: { type: 'many', label: 'Risk', values: { low: 'low risk', medium: 'medium risk', high: 'high risk' } },
  sensitive: { type: 'flag', label: 'Sensitive code', yes: 'touches sign-in, payments or migrations', no: 'does not touch them' },
  area: { type: 'words', label: 'Part of the project', hint: 'Names separated by commas, as ISL shows them on the changes' },
  agentTrust: { type: 'many', label: 'Trust in the agent', values: { probation: 'on probation', trusted: 'trusted', proven: 'proven' } },
  minFilesChanged: { type: 'number', label: 'At least this many files' },
  minAdditions: { type: 'number', label: 'At least this many added lines' },
  agents: { type: 'words', label: 'Agents', hint: 'Names separated by commas' },
};
export const typeOf = (condition) => CONDITION_TYPES[condition]?.type || 'words';

/** The rules of the company carry its mark in front, so that next to a change it is clear whose they are. */
export const ownName = (id) => String(id).replace(/^company\//, '');
export const toDraft = (policy) => ({ enabled: !!policy?.enabled, rules: (policy?.rules || []).map(keyed) });
export const toDocument = (draft) => ({ enabled: draft.enabled, rules: draft.rules.map((r) => r.rule) });

/** Rules most teams want, ready to be added and then changed. */
export const READY_RULES = [
  { id: 'sensitive-code', label: 'Sign-in, payments and migrations', rule: { when: { sensitive: true }, then: 'review' } },
  { id: 'large-changes', label: 'Large changes', rule: { when: { minFilesChanged: 10 }, then: 'review' } },
  { id: 'high-risk', label: 'High risk: two people', rule: { when: { risk: ['high'] }, then: 'review', approvals: 2 } },
  { id: 'new-agents', label: 'Agents still on probation', rule: { when: { agentTrust: ['probation'] }, then: 'review' } },
  { id: 'data-and-pipelines', label: 'Database, containers and pipelines', rule: { when: { paths: ['**/migrations/**', '**/*.sql', '**/Dockerfile*', '.github/**', '**/*.tf'] }, then: 'deny' } },
];

export function newRule(rules, from = null) {
  const taken = new Set(rules.map((r) => r.rule.id));
  const name = from?.id ?? 'rule';
  let n = from ? 1 : rules.length + 1;
  const called = () => (from && n === 1 ? name : `${name}-${n}`);
  while (taken.has(called())) n++;
  return keyed({ when: {}, then: 'review', reason: '', ...structuredClone(from?.rule ?? {}), id: called() });
}

/** The same rule, to be changed in one thing: next to the first, with a name of its own. */
export function withACopy(rules, key) {
  const at = rules.findIndex((r) => r.key === key);
  const { rule } = rules[at];
  return rules.toSpliced(at + 1, 0, newRule(rules, { id: String(rule.id || 'rule').replace(/-\d+$/, ''), rule }));
}

export const emptyValue = (condition) => ({ many: [], words: [], flag: true, number: 1 })[typeOf(condition)];

const filled = (condition, value) => (typeOf(condition) === 'number' ? Number(value) >= 1 : typeOf(condition) === 'flag' ? value != null : asList(value).length > 0);

/** The first thing missing from a rule: a half-filled condition matches nothing, and does it in silence. */
export function gapOf(rule, rules) {
  const id = String(rule.id || '').trim();
  if (!id) return 'name';
  if (rules.filter((r) => r.rule.id === rule.id).length > 1) return 'sameName';
  const conditions = Object.entries(rule.when || {});
  if (!conditions.length && !rule.matchAll) return 'conditions';
  return conditions.every(([k, v]) => filled(k, v)) ? null : 'value';
}

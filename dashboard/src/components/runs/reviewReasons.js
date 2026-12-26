import { t as tr } from '../../i18n.js';
import { DIFFERENCE } from './differences.js';

/*
 * Why a change waits. The server stores the reason as an English sentence for its log
 * (src/core/reviewQueue.js, contractDiff.js, policy.js); here it becomes one a reviewer can use.
 */
const RULES = [
  [/^touches a sensitive area/, () => ({ text: tr('It touches a delicate part of the code: access, payments or database migrations.') })],
  [/^high blast radius \((\d+|\?) dependents?\)/, ([, n]) => ({
    text: n === '?' ? tr('A lot of other code depends on what it changes.') : n === '1' ? tr('1 other file depends on what it changes.') : tr('{n} other files depend on what it changes.', { n }),
  })],
  [/^moderate blast radius/, () => ({ text: tr('Some other files depend on what it changes.') })],
  [/^large diff \((\d+) files, \+(\d+)\)/, ([, files, lines]) => ({ text: tr('It is a big change: {files} files and {lines} new lines.', { files, lines }) })],
  [/^agent on probation \((\d+)% land rate over (\d+)\)/, ([, rate, tries]) => ({
    text: tries === '0' ? tr('The agent is new: it has no history to trust yet.') : tr('The agent is still on trial: {rate}% of its {tries} attempts landed.', { rate, tries }),
  })],
  [/^stabilise mode/, () => ({ text: tr('The health of the code is dropping, so every change waits for a person.') })],
  [/^UNDECLARED breaking contract change\(s\) \((\d+)\) — (.*)$/s, ([, , list]) => ({ text: tr('It breaks something other software uses, and the plan did not say so.'), detail: differences(list) })],
  [/^\d+ declared breaking contract change\(s\) — (.*)$/s, ([, list]) => ({ text: tr('It breaks something other software uses. The plan said so.'), detail: differences(list) })],
  [/^\d+ behavioural contract change\(s\) — (.*)$/s, ([, list]) => ({ text: tr('Something other software uses may behave differently.'), detail: list })],
  [/^the plan removes public items on purpose \((.*)\)$/s, ([, list]) => ({ text: tr('The plan removes on purpose something other code may use.'), detail: list })],
  [/^policy ([^:]+): (.*)$/s, ([, id, why]) => ({ text: tr('Your rule "{id}" asks for a review.', { id }), detail: why === id ? '' : why })],
  [/^touches a protected path \(.*?\): (.*)$/s, ([, files]) => ({ text: tr('It changes files that are protected, so a person has to decide and to release it.'), detail: files })],
  [/^quality gate maxRisk = \w+: this change is \w+ risk$/, () => ({ text: tr('It is riskier than your quality bar lets through without a person.') })],
  [/^low-risk change by a (\w+) agent/, () => ({ text: tr('Small risk, from an agent that earned trust.') })],
];

const differences = (list) => list.split('; ').map((part) => {
  const [, kind, subject] = part.match(/^([a-z-]+): (.*)$/s) || [];
  return DIFFERENCE[kind] ? `${tr(DIFFERENCE[kind])}: ${subject}` : part;
}).join('; ');

/** One stored reason → { text, detail }. One this file does not know is shown as it is: a wrong guess is worse. */
export function explainReason(reason) {
  for (const [shape, say] of RULES) {
    const m = String(reason).match(shape);
    if (m) return say(m);
  }
  return { text: String(reason) };
}

/** The reasons of an item, never empty: "waiting" with no reason is the question this page must answer. */
export const reasonsOf = (item) => (item.reasons?.length ? item.reasons.map(explainReason) : [{ text: tr('No reason was recorded.') }]);

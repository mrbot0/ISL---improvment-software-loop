import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';
import { useAgents } from '../fleet/useAgents.js';
import { when } from '../metrics/parts.jsx';
import { dayText } from '../period.js';

/** What a rule that changed is called. The server sends one of these names. */
export const RULE = {
  policy: 'The rules on the changes', gates: 'The lowest score and the other limits of a change', protected: 'The protected files', managers: 'The settings of the managers',
  company: 'The rules of the company', approved: 'The approved models', prices: 'The prices of the models',
};
const people = (c, nameOf) => { const names = c.who.map(nameOf).join(', '); return c.n > c.who.length ? tr('{names} and {n} more', { names, n: c.n - c.who.length }) : names; };

/** One thing that happened, in a sentence. The server sends the agents by id. */
export function said(c, nameOf = (id) => id) {
  const agent = c.who && people(c, nameOf);
  switch (c.kind) {
    case 'release': return c.n === 1 ? tr('Release with 1 change') : tr('Release with {n} changes', { n: c.n });
    case 'undone': return tr('A release was undone');
    case 'model':
      if (c.n > 1) return c.model ? tr('{agents} now work with {model}', { agents: agent, model: c.model }) : tr('{agents} are back on the model set in Settings', { agents: agent });
      return c.model ? tr('{agent} now works with {model}', { agent, model: c.model }) : tr('{agent} is back on the model set in Settings', { agent });
    case 'instructions': return tr('New instructions for {agent}', { agent });
    default: return tr('Changed: {what}', { what: tr(RULE[c.what] ?? c.what) });
  }
}

export const marksOf = (changes = [], nameOf) => changes.map((c) => ({ t: c.t, kind: c.kind, text: said(c, nameOf), day: when(c.t, { dateStyle: 'medium' }) }));

/** The releases and the changes of models and rules in a period, to stand on its charts. Without them a chart is a chart all the same. */
export function useMoments(period) {
  const { data } = useResource(`timeline:${period.key}`, () => api.timeline(period.query), { interval: SAFETY_NET_MS, keep: true });
  const { nameOf } = useAgents();
  return marksOf(data?.changes, nameOf);
}

/** The address of the runs of a day: what a press on a point of a line opens. */
export const runsOf = (ts) => `#/iterations?on=${dayText(ts)}`;
export const openRunsOf = (d) => { location.hash = runsOf(d.t ?? d.ts); };

/** The measurements of the period before, moved forward onto this one, to be seen behind it. Fewer than two make no line. */
export function shiftedOnto(period, rows = []) {
  if (rows.length < 2) return null;
  const by = period.from - period.before.from;
  return { rows: rows.map((r) => ({ ...r, t: (r.t ?? r.ts) + by })), label: period.before.name };
}

import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';
import { num } from '../metrics/parts.jsx';

/** EVERY PROJECT A PERSON MAY SEE, with what is known of it: how it is now, and what it did in a period. */

const FELL = 5; // points of health in a month: less than this is the noise of a measurement

/** Why somebody should look at this project, the most pressing first. `[tone, sentence]`; nothing when all is well. */
export function reasons(p) {
  const out = [];
  if (p.last?.status === 'error') out.push(['bad', tr('its last run broke half way')]);
  if (p.warnings > 0) out.push(['bad', p.warnings === 1 ? tr('1 manager needs attention') : tr('{n} managers need attention', { n: num(p.warnings) })]);
  if (p.reviews > 0) out.push(['warn', p.reviews === 1 ? tr('1 change to review') : tr('{n} changes to review', { n: num(p.reviews) })]);
  if (p.questions > 0) out.push(['warn', p.questions === 1 ? tr('1 question to answer') : tr('{n} questions to answer', { n: num(p.questions) })]);
  if (p.health != null && p.healthBefore != null && p.healthBefore - p.health >= FELL) out.push(['warn', tr('its health fell by {n} points in a month', { n: p.healthBefore - p.health })]);
  return out;
}

const weight = (p) => p.why.reduce((n, [tone]) => n + (tone === 'bad' ? 10 : 1), 0);

/** The three answers put together. What one of them does not say stays unknown, never a zero. */
export function together(list = [], now = [], money = []) {
  return list.filter((p) => !p.archived).map((p) => {
    const is = now.find((x) => x.id === p.id), did = money.find((x) => x.id === p.id);
    const row = { ...is, id: p.id, name: p.name, closed: p.closed, started: is ? is.started : null, over: did?.over ?? [], ...(did && { landed: did.landed, undone: did.undone, undoneShare: did.undoneShare, hours: did.hours, value: did.value, cost: did.cost, unpriced: did.unpriced, debt: did.debt, costPerChange: did.costPerChange }) };
    row.why = row.started ? reasons(row) : [];
    row.waiting = row.started ? (row.reviews ?? 0) + (row.questions ?? 0) : null;
    return row;
  }).sort((a, b) => weight(b) - weight(a) || !!b.started - !!a.started || a.name.localeCompare(b.name));
}

/** The state in one word, for the table and its filter. */
export const stateOf = (p) => (p.started === false ? 'new' : p.working ? 'working' : p.why.length ? 'needs' : 'quiet');
export const STATE = { needs: ['Needs somebody', 'warn'], working: ['At work', 'info'], quiet: ['All well', 'good'], new: ['Never opened', 'quiet'] };

/** `{ rows, money, …}` as a resource: the names are what it cannot do without. */
export function useAllProjects(period) {
  const names = useResource('projects', api.projects, { interval: SAFETY_NET_MS });
  const now = useResource('projects-overview', api.projectsOverview, { interval: SAFETY_NET_MS });
  const money = useResource(`economics:${period.key}`, () => api.economics(period.query), { interval: SAFETY_NET_MS, keep: true });
  const ready = names.data && (now.data || now.error) && (money.data || money.error);
  return {
    data: ready ? { rows: together(names.data.list, now.data?.projects, money.data?.projects), money: money.data ?? null, active: names.data.active?.id ?? null } : null,
    error: names.error, loading: !ready && !names.error, partly: now.error || money.error || null,
    refetch: () => { names.refetch(); now.refetch(); money.refetch(); },
  };
}

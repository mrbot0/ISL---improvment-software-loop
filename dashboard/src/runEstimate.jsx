import { api } from './api.js';
import { useResource } from './hooks.js';
import { SAFETY_NET_MS } from './liveKeys.js';
import { compact } from './components/metrics/parts.jsx';
import { getLocale, t as tr } from './i18n.js';

const money = (n, currency) => {
  try { return new Intl.NumberFormat(getLocale(), { style: 'currency', currency }).format(n); } catch { return `${Number(n).toFixed(2)} ${currency}`; }
};

/** "About 40 minutes, 1.2M tokens, €0.30", or null when there are too few runs to go by. */
export function estimateLine(e) {
  if (!e?.known) return null;
  const parts = [tr('about {n} minutes', { n: Math.max(1, e.minutes.usual) }), tr('{n} tokens', { n: compact(e.tokens.usual) }), e.cost != null && money(e.cost, e.currency)];
  return parts.filter(Boolean).join(', ');
}

/** What the next run will probably take. Asked for only where it is shown. */
export function RunEstimate({ className = 'text-[11px] text-slate-500' }) {
  const { data } = useResource('run-estimate', () => api.runEstimate(), { interval: SAFETY_NET_MS });
  const line = estimateLine(data);
  return line ? <span className={className} title={tr('From the last {n} runs of this project', { n: data.basedOn })}>{tr('One run: {what}', { what: line })}</span> : null;
}

/** Starts one run, asking first when it is expected to take more than the figure chosen in the costs. */
export async function startRun({ run, confirm }) {
  const e = await api.runEstimate().catch(() => null); // no estimate is not a reason to stop
  if (e?.ask) {
    const sure = await confirm({
      title: tr('Start a run that may use a lot?'),
      message: tr('It will probably take {what}. You asked to be told before a run like this one.', { what: estimateLine(e) }),
      confirmLabel: tr('Start it'),
      tone: 'primary',
    });
    if (!sure) return false;
  }
  return run();
}

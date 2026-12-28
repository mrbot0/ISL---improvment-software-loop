import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Resource } from './Resource.jsx';
import { Spinner } from './ui.jsx';
import Icon from './Icon.jsx';
import { t as tr } from '../i18n.js';
import { count, money } from './rules/amounts.js';
import { useAction } from './rules/hooks.js';
import { Field, Note, Panel } from './rules/parts.jsx';
import CostRates from './rules/CostRates.jsx';

/**
 * What the models consumed in this period, and the limits on it. A hard limit is the one setting here that
 * stops the fleet, so the page says first whether that happened, and only then offers the numbers to change.
 */
const FIELDS = [
  ['softCost', 'Warn me at (money)'], ['hardCost', 'Stop at (money)'],
  ['softTokens', 'Warn me at (tokens)'], ['hardTokens', 'Stop at (tokens)'],
  ['askCost', 'Ask me before a run over (money)'], ['askTokens', 'Ask me before a run over (tokens)'],
];

export default function CostBudget({ toast, canWrite = true }) {
  const res = useResource('governance-cost:now', () => api.costGovernance(), { interval: SAFETY_NET_MS });
  const [editing, setEditing] = useState(null); // 'limits' | 'prices'
  return (
    <Panel
      title={tr('Costs')}
      subtitle={tr('What the models used in this period, and the limits you put on it.')}
      action={canWrite && res.data?.state && !editing && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" onClick={() => setEditing('limits')}><Icon name="edit" /> {tr('Set the limits')}</button>
          {res.data.mayChangeRates && <button type="button" className="btn-ghost" onClick={() => setEditing('prices')}><Icon name="cost" /> {tr('Set the prices')}</button>}
        </div>
      )}
    >
      <Resource {...res} isEmpty={(d) => !d?.state?.budget} emptyIcon="cost" emptyTitle={tr('No figures yet')}>
        {(d) => (
          <>
            <Figures state={d.state} />
            <CompanyLimits limits={d.limits} currency={d.state.currency} />
            {editing === 'limits' && <Limits budget={d.state.budget} toast={toast} onSaved={res.refetch} onClose={() => setEditing(null)} />}
            {editing === 'prices' && <CostRates rates={d.rates} used={d.breakdown?.byModel} toast={toast} onSaved={res.refetch} onClose={() => setEditing(null)} />}
            {d.breakdown?.byPurpose?.length > 0 && (
              <div>
                <div className="stat-label mb-1.5">{tr('What the tokens were used for')}</div>
                <ul className="flex flex-wrap gap-1.5">{d.breakdown.byPurpose.slice(0, 8).map((b) => <li key={b.key} className="rounded-lg bg-ink-800/60 px-2 py-1 text-[11px] text-slate-400">{b.key} <span className="tabular-nums text-slate-200">{count(b.tokens)}</span></li>)}</ul>
              </div>
            )}
          </>
        )}
      </Resource>
    </Panel>
  );
}

function Figures({ state: s }) {
  const { budget } = s;
  const noPrice = s.calls > 0 && s.unpricedCalls >= s.calls;
  const cost = (n) => (noPrice ? '—' : money(n, s.currency));
  const limit = (soft, hard, show) => (hard != null ? tr('stops at {n}', { n: show(hard) }) : soft != null ? tr('warns at {n}', { n: show(soft) }) : tr('no limit'));
  const tiles = [
    [tr('Spent'), cost(s.cost), limit(budget.softCost, budget.hardCost, (n) => money(n, s.currency))],
    [tr('Tokens used'), count(s.tokens), limit(budget.softTokens, budget.hardTokens, count)],
    [tr('At this pace'), cost(s.forecast?.cost), budget.period === 'month' ? tr('{n} tokens at the end of the month', { n: count(s.forecast?.tokens) }) : tr('{n} tokens at the end of the day', { n: count(s.forecast?.tokens) })],
  ];
  return (
    <>
      {s.hardBreached && <Note tone="bad" role="alert"><p className="font-medium">{tr('The limit is reached: the runs wait.')}</p><p>{budget.period === 'month' ? tr('Raise the limit, or wait for next month.') : tr('Raise the limit, or wait for tomorrow.')}</p></Note>}
      {!s.hardBreached && s.softBreached && <Note tone="warn" role="alert">{tr('The warning level is reached. Runs go on.')}</Note>}
      <div className="grid gap-2 sm:grid-cols-3">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="rounded-lg bg-ink-800/40 px-3 py-2">
            <div className="stat-label">{label}</div>
            <div className="mt-0.5 text-lg font-semibold tabular-nums text-white">{value}</div>
            <div className="text-[11px] text-slate-500">{sub}</div>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-slate-500">
        {budget.period === 'month' ? tr('Counted since the first of the month.') : tr('Counted since midnight.')}{' '}
        {s.unpricedCalls === 1 ? tr('1 call has no price: its cost is not included.') : s.unpricedCalls > 1 ? tr('{n} calls have no price: their cost is not included.', { n: s.unpricedCalls }) : ''}
      </p>
    </>
  );
}

/** What the company allows this person, their groups and this project. It is on top of the limit above, and set elsewhere. */
function CompanyLimits({ limits, currency }) {
  const all = [...(limits?.yours || []).map((l) => [l, l.of === 'person' ? tr('For you') : tr('For the group {name}', { name: l.name })]), ...(limits?.project || []).map((l) => [l, tr('For this project')])];
  if (!all.length) return null;
  const parts = (l) => [
    l.tokens != null && tr('{used} of {max} tokens', { used: count(l.used.tokens), max: count(l.tokens) }),
    l.cost != null && tr('{used} of {max}', { used: money(l.used.cost, currency), max: money(l.cost, currency) }),
  ].filter(Boolean).join(' · ');
  return (
    <div>
      <div className="stat-label mb-1.5">{tr('Limits set by the company')}</div>
      <ul className="space-y-1">
        {all.map(([l, whose]) => (
          <li key={l.id} className="flex flex-wrap items-baseline gap-x-2 text-[12px] text-slate-300">
            <span>{whose}, {l.period === 'month' ? tr('this month') : tr('today')}:</span>
            <span className="tabular-nums">{parts(l)}</span>
            {l.reached && <span className="text-rose-300"><Icon name="alert" /> {l.of === 'project' ? tr('reached: no new run starts here') : tr('reached: what you ask waits')}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Limits({ budget, toast, onSaved, onClose }) {
  const [form, setForm] = useState({ period: budget.period || 'day', ...Object.fromEntries(FIELDS.map(([k]) => [k, budget[k] ?? ''])) });
  const [busy, act] = useAction(toast);
  const over = (soft, hard) => form[soft] !== '' && form[hard] !== '' && Number(form[hard]) < Number(form[soft]);
  const upsideDown = over('softCost', 'hardCost') || over('softTokens', 'hardTokens');
  const save = async (e) => {
    e.preventDefault();
    const body = { period: form.period, ...Object.fromEntries(FIELDS.map(([k]) => [k, form[k] === '' ? null : Number(form[k])])) };
    if (await act(() => api.setCostBudget(body), tr('Limits saved'))) { onSaved(); onClose(); }
  };
  return (
    <form className="space-y-3 border-t border-ink-800 pt-3" onSubmit={save}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tr('Count for each')} className="sm:col-span-2">
          <select className="input sm:w-44" value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value })}><option value="day">{tr('Day')}</option><option value="month">{tr('Month')}</option></select>
        </Field>
        {FIELDS.map(([k, label]) => (
          <Field key={k} label={tr(label)}>
            <input type="number" min="0" step="any" className="input" value={form[k]} placeholder={tr('no limit')} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          </Field>
        ))}
      </div>
      <p className="text-[11px] leading-relaxed text-slate-500">{tr('At the stop level nothing more starts and the run in progress is stopped: its work is kept, and goes on in the next period. Alfred still answers. Leave a field empty for no limit. A limit in money only counts the models that have a price.')}</p>
      {upsideDown && <p role="alert" className="text-[12px] text-amber-300">{tr('The stop level must be higher than the warning.')}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy || upsideDown}>{busy && <Spinner />}{tr('Save the limits')}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
      </div>
    </form>
  );
}

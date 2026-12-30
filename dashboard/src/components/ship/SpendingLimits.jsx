import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Empty } from '../ui.jsx';
import { useDraft } from '../rules/hooks.js';
import { count, money } from '../rules/amounts.js';
import { Field, Note, Panel, SaveButton } from '../rules/parts.jsx';
import Chips from '../runs/Chips.jsx';
import Table from '../table/Table.jsx';
import { useAction } from './useAction.js';

const OF = { person: 'Person', group: 'Group', project: 'Project' };

/** How much a person, a group or a project may use. The limit in Costs is one, for the whole of ISL: these are on top of it. */
export default function SpendingLimits() {
  const res = useResource('admin:limits', api.spendingLimits, { interval: SAFETY_NET_MS });
  return (
    <Panel title={tr('Spending limits')} subtitle={tr('What a person asks Alfred and the runs they start count for them and for their groups. What the loop does by itself counts only for the project.')}>
      <Resource {...res} rows={5}>{(d) => <><Form data={d} onSaved={res.refetch} /><WhoUsed data={d} /></>}</Resource>
    </Panel>
  );
}

const asRow = ({ id, of, who, period, tokens, cost }) => ({ id, of, who, period, tokens: tokens ?? '', cost: cost ?? '' });
const rowsOf = (data) => data.limits.filter((l) => l.name).map(asRow);
let fresh = 0;

function Form({ data, onSaved }) {
  // One for somebody who is no longer there limits nothing, and the server does not take it back.
  const form = useDraft({ rows: rowsOf(data) });
  const [busy, run] = useAction();
  const toast = useToast();
  const { rows } = form.value;
  const set = (id, patch) => form.set({ rows: rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  const twice = rows.some((a, i) => a.who && rows.some((b, j) => j > i && a.of === b.of && a.who === b.who && a.period === b.period));
  const complete = rows.every((r) => r.who && (r.tokens !== '' || r.cost !== ''));
  const save = async (e) => {
    e.preventDefault();
    const list = rows.map(({ id, tokens, cost, ...r }) => ({ ...r, ...(String(id).startsWith('new-') ? {} : { id }), tokens: tokens === '' ? null : Number(tokens), cost: cost === '' ? null : Number(cost) }));
    const answer = await run('limits', () => api.saveSpendingLimits(list));
    if (answer) { form.replace({ rows: rowsOf(answer) }); toast(tr('Limits saved'), { type: 'success' }); onSaved(); }
  };
  return (
    <form className="space-y-3" onSubmit={save}>
      {!rows.length && <Empty icon="cost" title={tr('No limit')} hint={tr('Everybody can use as much as the limit of the whole ISL allows.')} />}
      <ul className="space-y-2">
        {rows.map((r) => {
          const now = data.limits.find((l) => l.id === r.id);
          const name = data.who[r.of].find((x) => x.id === r.who)?.name;
          return (
            <li key={r.id} className="space-y-2 rounded-lg border border-ink-800 p-3">
              <div className="flex flex-wrap items-end gap-2">
                <Field label={tr('Limit for')} className="basis-28">
                  <select className="input" value={r.of} onChange={(e) => set(r.id, { of: e.target.value, who: '' })}>{Object.entries(OF).map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select>
                </Field>
                <Field label={tr('Which one')} className="min-w-0 flex-1 basis-44">
                  <select className="input" value={r.who} onChange={(e) => set(r.id, { who: e.target.value })}>
                    <option value="" disabled>{tr('Choose')}</option>
                    {data.who[r.of].map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </Field>
                <Field label={tr('Count for each')} className="basis-28">
                  <select className="input" value={r.period} onChange={(e) => set(r.id, { period: e.target.value })}><option value="day">{tr('Day')}</option><option value="month">{tr('Month')}</option></select>
                </Field>
                <Field label={tr('Tokens')} className="basis-32"><input type="number" min="1" className="input" value={r.tokens} placeholder={tr('no limit')} onChange={(e) => set(r.id, { tokens: e.target.value })} /></Field>
                <Field label={tr('Money ({currency})', { currency: data.currency })} className="basis-32"><input type="number" min="0.01" step="any" className="input" value={r.cost} placeholder={tr('no limit')} onChange={(e) => set(r.id, { cost: e.target.value })} /></Field>
                <button type="button" className="btn-ghost" aria-label={name ? tr('Remove the limit for {name}', { name }) : tr('Remove this limit')} onClick={() => form.set({ rows: rows.filter((x) => x.id !== r.id) })}><Icon name="trash" /></button>
              </div>
              {now && (
                <p className={`text-note ${now.reached ? 'text-bad' : 'text-slate-500'}`}>
                  {now.reached && <><Icon name="alert" /> {tr('Reached.')} </>}
                  {tr('Used so far: {n} tokens', { n: count(now.used.tokens) })}{data.anyPrice && <> · {money(now.used.cost, data.currency)}</>}
                  {data.anyPrice && r.cost !== '' && now.used.unpriced > 0 && <span className="text-warn"> {now.used.unpriced === 1 ? tr('1 call has no price: its cost is not included.') : tr('{n} calls have no price: their cost is not included.', { n: now.used.unpriced })}</span>}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {!data.anyPrice && rows.some((r) => r.cost !== '') && <Note tone="warn" role="status">{tr('No model has a price yet, so a limit in money stops nothing. The prices are in the rules, under Costs.')}</Note>}
      {twice && <p role="alert" className="text-body text-warn">{tr('Two limits are for the same one and the same period: keep one.')}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost" onClick={() => form.set({ rows: [...rows, { id: `new-${++fresh}`, of: 'person', who: '', period: 'month', tokens: '', cost: '' }] })}><Icon name="plus" /> {tr('Add a limit')}</button>
        <SaveButton busy={!!busy} dirty={form.dirty} onUndo={form.undo} disabled={!complete || twice} />
      </div>
    </form>
  );
}

function WhoUsed({ data }) {
  const [period, setPeriod] = useState('month');
  const rows = data.usedBy[period];
  const nameOf = (r) => (r.person === null ? tr('ISL by itself') : r.name || tr('somebody who is no longer here'));
  return (
    <div className="space-y-2 border-t border-ink-800 pt-3">
      <div className="flex flex-wrap items-center gap-3">
        <h4 className="text-lead font-medium text-slate-200">{tr('Who used what')}</h4>
        <Chips label={tr('Period')} value={period} onChange={setPeriod} options={[{ id: 'day', label: tr('Today') }, { id: 'month', label: tr('This month') }]} />
      </div>
      {!rows.length ? <p className="text-body text-slate-500">{tr('Nothing was used yet.')}</p> : (
        <Table id="used" name={tr('Who used what')} rows={rows} rowKey={(r) => r.person ?? '-'} columns={[
          { key: 'who', label: tr('Who'), main: true, value: nameOf },
          { key: 'calls', label: tr('Calls'), num: true, total: 'sum' },
          { key: 'tokens', label: tr('Tokens'), num: true, total: 'sum' },
          data.anyPrice && { key: 'cost', label: tr('Cost'), num: true, total: 'sum', value: (r) => (r.unpriced >= r.calls ? null : r.cost), render: (r) => (r.unpriced >= r.calls ? '—' : money(r.cost, data.currency)), format: (n) => money(n, data.currency) },
        ]} />
      )}
    </div>
  );
}

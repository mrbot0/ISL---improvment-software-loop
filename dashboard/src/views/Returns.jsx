import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { AreaChart, Kpi } from '../components/charts.jsx';
import { Panel, TONE_PILL, TONE_TEXT, num, tone, when } from '../components/metrics/parts.jsx';
import { LETTER, cash, hours, time } from '../components/metrics/worth.js';
import Period, { usePeriod } from '../components/Period.jsx';
import { Resource } from '../components/Resource.jsx';
import { SavedTable } from '../components/Saved.jsx';
import { useAction, useDraft } from '../components/rules/hooks.js';
import { Field, SaveButton } from '../components/rules/parts.jsx';
import { PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

const day = (ts) => when(ts, { day: 'numeric', month: 'short' });

/**
 * What ISL gave back, in every project the person may see, and what it cost.
 *
 * The hours are an estimate, and the page says so next to them: what they are made of is written here, and whoever
 * looks after ISL can put the figures of the company in the place of the usual ones.
 */
export default function Returns({ toast }) {
  const [days] = usePeriod();
  const res = useResource(`economics:${days}`, () => api.economics(days), { interval: SAFETY_NET_MS, keep: true });
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={tr('Economic return')} subtitle={tr('What the changes ISL kept would have cost by hand, and what they cost instead, in every project you can see.')}><Period /></PageHeader>
      <Resource {...res} rows={5} isEmpty={(d) => !d?.projects?.length} emptyIcon="chart" emptyTitle={tr('No project has worked yet')} emptyHint={tr('Open a project and start a run: the figures appear here.')}>
        {(d) => (
          <>
            <InAll d={d} />
            <ByProject d={d} />
            <Made key={Object.values(d.figures).join()} d={d} toast={toast} />
          </>
        )}
      </Resource>
    </div>
  );
}

function InAll({ d }) {
  const s = d.totals;
  const line = d.over.map((o) => ({ ...o, value: Math.max(0, o.value) }));
  const scored = d.over.filter((o) => o.health != null);
  const ends = [day(d.over[0].from), day(d.over.at(-1).to)];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={tr('Hours saved, estimated')} value={hours(s.hours)} sub={s.landed === 1 ? tr('1 change kept') : tr('{n} changes kept', { n: num(s.landed) })} accent={s.hours > 0 ? 'emerald' : 'slate'} icon="clock" />
        <Kpi label={tr('What they are worth')} value={cash(s.value, d.currency)} sub={tr('at {money} an hour', { money: cash(d.figures.hourly, d.currency) })} icon="chart" />
        <Kpi label={tr('What they cost')} value={cash(s.cost, d.currency)} sub={s.costPerChange == null ? tr('no change was kept') : tr('{money} for each change', { money: cash(s.costPerChange, d.currency) })} icon="cost" />
        <Kpi label={tr('Changes undone later')} value={s.undoneShare == null ? '—' : `${s.undoneShare}%`} sub={tr('{n} of {m}', { n: num(s.undone), m: num(s.undone + s.landed) })} accent={s.undoneShare > 10 ? 'amber' : 'slate'} icon="undo" />
      </div>
      {s.back != null && s.back > 0 && <p className="text-[12px] text-slate-400">{tr('For each {one} spent on the models, work worth {back} came back.', { one: cash(1, d.currency), back: cash(s.back, d.currency) })}</p>}
      {s.unpriced > 0 && <p className="text-[12px] text-amber-300">{s.unpriced === 1 ? tr('1 call went to a paid model without a price: its cost is missing here.') : tr('{n} calls went to paid models without a price: their cost is missing here.', { n: num(s.unpriced) })} <a className="underline" href="#/governance">{tr('Set the prices')}</a></p>}
      {d.unread.length > 0 && <p className="text-[12px] text-slate-500">{tr('Never opened, so not counted: {names}', { names: d.unread.map((p) => p.name).join(', ') })}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title={tr('Worth and cost over time')}>
          <AreaChart label={tr('Worth and cost over time')} data={line} series={[{ key: 'value', accent: 'emerald', label: tr('Worth') }, { key: 'cost', accent: 'amber', label: tr('Cost') }]} ends={ends} />
          <p className="mt-2 flex gap-4 text-[11px] text-slate-400"><Key accent="bg-emerald-500">{tr('Worth')}</Key><Key accent="bg-amber-500">{tr('Cost')}</Key></p>
        </Panel>
        <Panel title={tr('Quality over time')} note={tr('average of the projects')}>
          {scored.length > 1
            ? <AreaChart label={tr('Codebase health')} data={scored} series={[{ key: 'health', accent: tone(scored.at(-1).health), label: tr('Health') }]} max={100} ends={[day(scored[0].to), day(scored.at(-1).to)]} />
            : <p className="text-[12px] text-slate-500">{tr('The line appears after the second measurement. ISL takes one after each run that changes the code.')}</p>}
        </Panel>
      </div>
    </>
  );
}

const Key = ({ accent, children }) => <span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-sm ${accent}`} aria-hidden="true" />{children}</span>;

function ByProject({ d }) {
  return (
    <Panel title={tr('Project by project')}>
      <SavedTable name={tr('Economic return')}>
        <table className="table min-w-[760px]">
          <thead>
            <tr>
              <th scope="col">{tr('Project')}</th>
              {['Changes kept', 'Undone', 'Hours saved', 'Worth', 'Cost', 'For each change', 'Health', 'Debt'].map((h) => <th key={h} scope="col" className="text-right">{tr(h)}</th>)}
            </tr>
          </thead>
          <tbody>
            {d.projects.map((p) => (
              <tr key={p.id} className="tabular-nums [&>td]:text-right">
                <th scope="row" className="!text-left font-medium text-slate-200">{p.name}</th>
                <td>{num(p.landed)}</td>
                <td>{num(p.undone)}</td>
                <td>{hours(p.hours)}</td>
                <td>{cash(p.value, d.currency)}</td>
                <td>{cash(p.cost, d.currency)}{p.unpriced > 0 && <span title={tr('Some calls went to models without a price')}> +?</span>}</td>
                <td>{p.costPerChange == null ? '—' : cash(p.costPerChange, d.currency)}</td>
                <td><Moved now={p.health} before={p.healthBefore} /></td>
                <td>{p.debt ? <Owed debt={p.debt} currency={d.currency} /> : <span className="text-slate-500">{tr('not counted yet')}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </SavedTable>
    </Panel>
  );
}

function Moved({ now, before }) {
  if (now == null) return <span className="text-slate-500">—</span>;
  const by = before == null ? 0 : now - before;
  return <><span className={TONE_TEXT[tone(now)]}>{now}</span>{by !== 0 && <span className="text-slate-500"> ({by > 0 ? '+' : '−'}{Math.abs(by)})</span>}</>;
}

const Owed = ({ debt, currency }) => (
  <span title={cash(debt.money, currency)}>
    {debt.letter && <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold ${TONE_PILL[LETTER[debt.letter][0]]}`}>{debt.letter}</span>}{time(debt.minutes)}
  </span>
);

const FIGURES = [
  ['hourly', 'Cost of an hour of work', 'What an hour of a developer costs the company, taxes included.'],
  ['minutesPerChange', 'Minutes for any change', 'Understanding what to do, checking it, describing it: whatever its size.'],
  ['linesPerHour', 'Lines written in an hour', 'Added to the minutes above, for the lines the change adds.'],
  ['mostHours', 'Most hours for one change', 'A change with thousands of lines does not count for more than this.'],
  ['reviewMinutes', 'Minutes for a review', 'Taken away for each change a person had to decide about.'],
  ['machineHourly', 'Cost of an hour of this computer', 'For the models that run here: electricity and wear. Zero if you do not count it.'],
  ['minutesPerLine', 'Minutes a line of code cost', 'What the code cost to write: the technical debt is compared with it.'],
];

/** The estimate, in the open. */
function Made({ d, toast }) {
  const [open, setOpen] = useState(false);
  const [busy, act] = useAction(toast);
  const saved = Object.fromEntries(FIGURES.map(([k]) => [k, d.figures[k]]));
  const form = useDraft(saved);
  const f = d.figures;
  const save = async (e) => {
    e.preventDefault();
    if (await act(() => api.setCompanyFigures(form.value), tr('Figures saved'), () => () => api.setCompanyFigures(saved).then(() => invalidateResource('economics:*')))) { invalidateResource('economics:*'); invalidateResource('debt'); }
  };
  return (
    <Panel title={tr('How it is worked out')}>
      <p className="max-w-3xl text-[12px] leading-relaxed text-slate-400">
        {tr('Nobody wrote the same changes by hand to compare, so this is an estimate. Each change that was kept counts for {minutes} minutes, plus an hour for every {lines} lines it adds, and never more than {most} hours. {review} minutes are taken away for each one a person reviewed. A change that was undone counts for nothing, and what it cost stays.', { minutes: num(f.minutesPerChange), lines: num(f.linesPerHour), most: num(f.mostHours), review: num(f.reviewMinutes) })}
      </p>
      {!f.chosen && <p className="mt-2 text-[12px] text-amber-300">{tr('These are the usual figures: nobody has put the ones of your company yet.')}</p>}
      {d.mayChange && !open && <button type="button" className="btn-ghost mt-3" onClick={() => setOpen(true)}>{tr('Put the figures of my company')}</button>}
      {d.mayChange && open && (
        <form className="mt-3 space-y-3 border-t border-ink-800 pt-3" onSubmit={save}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIGURES.map(([k, label, hint]) => (
              <Field key={k} label={tr(label)} hint={tr(hint)}>
                <input type="number" min="0" step="any" required className="input w-32" value={form.value[k]} onChange={(e) => form.set({ [k]: e.target.value === '' ? '' : Number(e.target.value) })} />
              </Field>
            ))}
          </div>
          <div className="flex gap-2">
            <SaveButton busy={busy} dirty={form.dirty} />
            <button type="button" className="btn-ghost" onClick={() => { form.replace(null); setOpen(false); }}>{tr('Close')}</button>
          </div>
        </form>
      )}
    </Panel>
  );
}

import { AreaChart } from '../charts.jsx';
import Table from '../table/Table.jsx';
import { t as tr, getLocale } from '../../i18n.js';
import { say } from '../../serverText.js';

const ACCENTS = ['info', 'cat-2', 'cat-3'];
/** The names of columns and figures are words of a page; everything else is a sentence of the server. */
const word = (s) => { const own = tr(s); return own === s ? say(s) : own; };
const day = (t) => new Date(t).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short' });

/** What is behind what a manager says: curves, tables and figures, drawn without knowing which manager they are of. */
export default function Blocks({ blocks }) {
  return blocks.map((b) => (
    <section key={b.title}>
      <h3 className="text-lead font-medium text-slate-200">{say(b.title)}</h3>
      {b.hint && <p className="mt-0.5 text-body text-slate-500">{say(b.hint)}</p>}
      <div className="mt-2">{b.kind === 'curve' ? <Curve b={b} /> : b.kind === 'table' ? <Rows b={b} /> : <Facts b={b} />}</div>
    </section>
  ));
}

function Curve({ b }) {
  // A mark stands at the first point that came after it.
  const marks = [...new Set(b.marks.map((m) => b.points.findIndex((p) => p.t >= m.t)).filter((i) => i >= 0))];
  return (
    <>
      <AreaChart data={b.points} series={b.series.map((s, i) => ({ ...s, label: word(s.label), accent: ACCENTS[i] }))} marks={marks} height={110} label={say(b.title)} ends={[day(b.points[0].t), day(b.points.at(-1).t)]} />
      <p className="mt-1 flex flex-wrap gap-x-4 text-note text-slate-500">
        {b.series.map((s, i) => <span key={s.key}><i aria-hidden="true" className={`mr-1.5 inline-block h-2 w-2 rounded-full ${['bg-info', 'bg-cat-2', 'bg-cat-3'][i]}`} />{word(s.label)}: <span className="tabular-nums text-slate-300">{b.points.at(-1)[s.key] ?? '—'}{b.unit}</span></span>)}
      </p>
      {b.marks.length > 0 && (
        <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-note text-slate-500">
          {b.marks.map((m, i) => <li key={i}>{day(m.t)}: {m.what === 'model' ? (m.model ? tr('{agent} now works with {model}', { agent: m.agent, model: m.model }) : tr('{agent} is back on the model set in Settings', { agent: m.agent })) : tr('new instructions for {agent}', { agent: m.agent })}</li>)}
        </ul>
      )}
    </>
  );
}

const cell = (v) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString(getLocale()) : say(v));

const Rows = ({ b }) => (
  <Table plain name={say(b.title)} maxHeight="18rem" rows={b.rows} rowKey={(_, i) => i} columns={b.columns.map((c, j) => ({ key: `c${j}`, label: word(c), main: !j, value: (r) => r[j], render: (r) => cell(r[j]), className: j ? 'tabular-nums' : 'break-all' }))} />
);

const Facts = ({ b }) => (
  <dl className="grid gap-x-6 gap-y-1 text-body sm:grid-cols-2">
    {b.items.map((f) => <div key={f.label} className="flex justify-between gap-3"><dt className="text-slate-500">{word(f.label)}</dt><dd className="text-right tabular-nums text-slate-300">{cell(f.value)}</dd></div>)}
  </dl>
);

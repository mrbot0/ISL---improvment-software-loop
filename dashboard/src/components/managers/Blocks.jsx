import { AreaChart } from '../charts.jsx';
import { said } from '../charts/moments.js';
import Table from '../table/Table.jsx';
import { t as tr, getLocale } from '../../i18n.js';
import { say } from '../../serverText.js';
import { when } from '../../dates.js';

const ACCENTS = ['info', 'cat-2', 'cat-3'];
/** The names of columns and figures are words of a page; everything else is a sentence of the server. */
const word = (s) => { const own = tr(s); return own === s ? say(s) : own; };
const day = (t) => when(t, { day: 'numeric', month: 'short' });

/** What is behind what a manager says: curves, tables and figures, drawn without knowing which manager they are of. */
export default function Blocks({ blocks, nameOf }) {
  return blocks.map((b) => (
    <section key={b.title}>
      <h3 className="text-lead font-medium text-slate-200">{say(b.title)}</h3>
      {b.hint && <p className="mt-0.5 text-body text-slate-500">{say(b.hint)}</p>}
      <div className="mt-2">{b.kind === 'curve' ? <Curve b={b} nameOf={nameOf} /> : b.kind === 'table' ? <Rows b={b} /> : <Facts b={b} />}</div>
    </section>
  ));
}

function Curve({ b, nameOf }) {
  const marks = b.marks.map((m) => ({ t: m.t, kind: m.what, day: day(m.t), text: said({ kind: m.what, who: [m.agent], n: 1, model: m.model }, nameOf) }));
  return <AreaChart data={b.points} series={b.series.map((s, i) => ({ ...s, label: word(s.label), accent: ACCENTS[i] }))} label={say(b.title)} at={(p) => day(p.t)} marks={marks} />;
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

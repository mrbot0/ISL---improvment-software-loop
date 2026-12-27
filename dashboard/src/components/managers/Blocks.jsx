import { AreaChart } from '../charts.jsx';
import { t as tr, getLocale } from '../../i18n.js';
import { say } from '../../serverText.js';

const ACCENTS = ['sky', 'violet', 'teal'];
/** The names of columns and figures are words of a page; everything else is a sentence of the server. */
const word = (s) => { const own = tr(s); return own === s ? say(s) : own; };
const day = (t) => new Date(t).toLocaleDateString(getLocale(), { day: 'numeric', month: 'short' });

/** What is behind what a manager says: curves, tables and figures, drawn without knowing which manager they are of. */
export default function Blocks({ blocks }) {
  return blocks.map((b) => (
    <section key={b.title}>
      <h3 className="text-[13px] font-medium text-slate-200">{say(b.title)}</h3>
      {b.hint && <p className="mt-0.5 text-[12px] text-slate-500">{say(b.hint)}</p>}
      <div className="mt-2">{b.kind === 'curve' ? <Curve b={b} /> : b.kind === 'table' ? <Table b={b} /> : <Facts b={b} />}</div>
    </section>
  ));
}

function Curve({ b }) {
  // A mark stands at the first point that came after it.
  const marks = [...new Set(b.marks.map((m) => b.points.findIndex((p) => p.t >= m.t)).filter((i) => i >= 0))];
  return (
    <>
      <AreaChart data={b.points} series={b.series.map((s, i) => ({ ...s, label: word(s.label), accent: ACCENTS[i] }))} marks={marks} height={110} label={say(b.title)} ends={[day(b.points[0].t), day(b.points.at(-1).t)]} />
      <p className="mt-1 flex flex-wrap gap-x-4 text-[11px] text-slate-500">
        {b.series.map((s, i) => <span key={s.key}><i aria-hidden="true" className={`mr-1.5 inline-block h-2 w-2 rounded-full ${['bg-sky-400', 'bg-violet-400', 'bg-teal-400'][i]}`} />{word(s.label)}: <span className="tabular-nums text-slate-300">{b.points.at(-1)[s.key] ?? '—'}{b.unit}</span></span>)}
      </p>
      {b.marks.length > 0 && (
        <ul className="mt-2 max-h-32 space-y-0.5 overflow-y-auto text-[11px] text-slate-500">
          {b.marks.map((m, i) => <li key={i}>{day(m.t)}: {m.what === 'model' ? (m.model ? tr('{agent} now works with {model}', { agent: m.agent, model: m.model }) : tr('{agent} is back on the model set in Settings', { agent: m.agent })) : tr('new instructions for {agent}', { agent: m.agent })}</li>)}
        </ul>
      )}
    </>
  );
}

const cell = (v) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'number' ? v.toLocaleString(getLocale()) : say(v));

const Table = ({ b }) => (
  <div tabIndex={0} role="region" aria-label={say(b.title)} className="max-h-72 overflow-auto rounded-lg border border-ink-800">
    <table className="w-full text-left text-[12px]">
      <thead className="sticky top-0 bg-ink-900 text-[11px] text-slate-500"><tr>{b.columns.map((c) => <th key={c} scope="col" className="px-2.5 py-1.5 font-normal">{word(c)}</th>)}</tr></thead>
      <tbody className="divide-y divide-ink-800">
        {b.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j} className={`px-2.5 py-1.5 ${j ? 'tabular-nums text-slate-400' : 'break-all text-slate-300'}`}>{cell(v)}</td>)}</tr>)}
      </tbody>
    </table>
  </div>
);

const Facts = ({ b }) => (
  <dl className="grid gap-x-5 gap-y-1 text-[12px] sm:grid-cols-2">
    {b.items.map((f) => <div key={f.label} className="flex justify-between gap-3"><dt className="text-slate-500">{word(f.label)}</dt><dd className="text-right tabular-nums text-slate-300">{cell(f.value)}</dd></div>)}
  </dl>
);

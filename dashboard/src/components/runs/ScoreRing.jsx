import { useId, useState } from 'react';
import { accentRgb } from '../charts.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { CHECKS } from '../metrics/parts.jsx';
import { scoreTone } from './pills.jsx';

/** One mark out of 100. A step that gave no mark shows a dash, never a zero. */
export function ScoreRing({ score, size = 52, label, open, onOpen, panel }) {
  const r = (size - 8) / 2;
  const around = 2 * Math.PI * r;
  const colour = accentRgb(scoreTone(score));
  return (
    <button type="button" onClick={onOpen} aria-expanded={open} aria-controls={open ? panel : undefined} title={tr('Where does this number come from?')} className={`flex flex-col items-center gap-1 rounded-lg px-1.5 py-1 transition-colors hover:bg-ink-800 ${open ? 'bg-ink-800' : ''}`}>
      <span className="relative grid place-items-center" style={{ width: size, height: size }}>
        <svg className="-rotate-90" width={size} height={size} aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--ink-800))" strokeWidth="4" />
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={colour} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${around * ((score ?? 0) / 100)} ${around}`} />
        </svg>
        <span className="absolute text-xs font-bold" style={{ color: colour }}>{score ?? '—'}</span>
      </span>
      <span className="text-[11px] text-slate-500">{label}</span>
    </button>
  );
}

/** The marks of a run. Pressing one says how it was made: `rule` is what was in force when the run was judged. */
export function Scores({ scores, rule, phases }) {
  const [open, setOpen] = useState(null);
  const panel = useId();
  const ring = (id, label, size) => <ScoreRing key={id} score={scores[id]} label={label} size={size} open={open === id} panel={panel} onOpen={() => setOpen(open === id ? null : id)} />;
  return (
    <div className="border-b border-ink-800 bg-ink-900/40 px-3 py-2">
      <div className="flex flex-wrap items-center justify-around gap-2">
        {ring('total', tr('Total'), 62)}
        {CHECKS.map((c) => ring(c.id, tr(c.label)))}
      </div>
      {open && (
        <div id={panel} className="mt-2 rounded-lg border border-ink-800 bg-ink-950/40 p-3 text-[12px] leading-relaxed text-slate-300">
          {open === 'total' ? <Sum scores={scores} rule={rule} /> : <Check id={open} scores={scores} rule={rule} phase={phases?.find((p) => p.phase === open)} />}
        </div>
      )}
    </div>
  );
}

const n1 = (v) => Math.round(v * 10) / 10;

function Sum({ scores, rule }) {
  if (scores.total == null) return <p>{tr('This run ended before it was judged.')}</p>;
  if (!rule) return <p>{tr('It is the average of the checks, each with the weight it has in Settings. This run is from before ISL kept the weights of each run.')}</p>;
  const used = CHECKS.map((c) => ({ ...c, score: scores[c.id], weight: rule.weights?.[c.id] || 0 })).filter((c) => c.score != null && c.weight > 0);
  const all = used.reduce((a, c) => a + c.weight, 0);
  const out = CHECKS.filter((c) => scores[c.id] == null && rule.weights?.[c.id] > 0);
  return (
    <>
      <p>{tr('Each check counts for its weight. The parts below add up to {n}.', { n: scores.total })}</p>
      <table className="mt-2 w-full max-w-md text-left">
        <thead className="text-[11px] text-slate-500"><tr><th scope="col" className="py-0.5 font-normal">{tr('Check')}</th><th scope="col" className="text-right font-normal">{tr('Mark')}</th><th scope="col" className="text-right font-normal">{tr('Weight')}</th><th scope="col" className="text-right font-normal">{tr('Points')}</th></tr></thead>
        <tbody className="tabular-nums">
          {used.map((c) => (
            <tr key={c.id}><th scope="row" className="py-0.5 font-normal text-slate-300">{tr(c.label)}</th><td className="text-right">{c.score}</td><td className="text-right text-slate-400">{Math.round((c.weight / all) * 100)}%</td><td className="text-right text-white">{n1((c.score * c.weight) / all)}</td></tr>
          ))}
        </tbody>
      </table>
      {out.length > 0 && <p className="mt-2 text-slate-400">{tr('Not counted, because they gave no mark: {checks}.', { checks: out.map((c) => tr(c.label)).join(', ') })}</p>}
      {rule.bar != null && <p className="mt-2 text-slate-400">{scores.total >= rule.bar ? tr('The lowest total accepted was {n}: this run is above it.', { n: rule.bar }) : tr('The lowest total accepted was {n}: this run is below it, so its changes were undone.', { n: rule.bar })}</p>}
    </>
  );
}

function Check({ id, scores, rule, phase }) {
  const c = CHECKS.find((x) => x.id === id);
  const floor = rule?.floors?.[id];
  return (
    <>
      <p>{tr(c.hint)}</p>
      {phase?.summary && <p className="mt-1.5 text-slate-200">{say(phase.summary)}</p>}
      {scores[id] == null && <p className="mt-1.5 text-slate-400">{tr('In this run it gave no mark, so the total does not count it.')}</p>}
      {floor > 0 && scores[id] != null && <p className="mt-1.5 text-slate-400">{scores[id] >= floor ? tr('Below {n} the changes would have been undone, whatever the total.', { n: floor }) : tr('It is below {n}: the changes are undone, whatever the total.', { n: floor })}</p>}
    </>
  );
}

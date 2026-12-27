import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { SeverityPill } from '../ui.jsx';

/** Who else read the change before it got its mark, and what they saw. */
export default function Specialists({ phases = [] }) {
  const read = phases.find((p) => p.phase === 'review')?.result?.specialists ?? [];
  if (!read.length) return null;
  const points = read.reduce((n, r) => n + r.points.length, 0);
  return (
    <details className="border-b border-ink-800 px-4 py-2.5" open={points > 0}>
      <summary className="cursor-pointer text-[12px] text-slate-300">{tr('Specialists who read the change')} <span className="text-slate-500">{tr('the reviewer checks what they say and gives the mark')}</span></summary>
      <ul className="mt-3 space-y-3 text-[12px]">
        {read.map((r) => (
          <li key={r.id}>
            <p className="text-slate-300">{r.name} {!r.points.length && <span className="text-slate-500">· {r.error ? tr('did not answer: {why}', { why: say(r.error) }) : tr('saw nothing wrong')}</span>}</p>
            {r.notRead > 0 && <p className="text-[11px] text-amber-300">{tr('The change was long: a part of it was not read.')}</p>}
            {r.points.length > 0 && (
              <ul className="mt-1.5 space-y-2 border-l border-ink-700 pl-3">
                {r.points.map((p) => (
                  <li key={p.file + p.quote} className="space-y-0.5">
                    <p className="break-words text-slate-300"><SeverityPill severity={p.severity} /> <span className="ml-1">{p.problem}</span></p>
                    <p className="break-all font-mono text-[11px] text-slate-500">{p.file}: {p.quote}</p>
                    {p.fix && <p className="break-words text-slate-400">{tr('What to do: {fix}', { fix: p.fix })}</p>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Who read the plan before any code was written, and what they said. The second reader of the plan checked it against the code. */
export function PlanSpecialists({ phases = [] }) {
  const read = phases.find((p) => p.phase === 'plan')?.result?.specialists ?? [];
  if (!read.length) return null;
  return (
    <details className="border-b border-ink-800 px-4 py-2.5">
      <summary className="cursor-pointer text-[12px] text-slate-300">{tr('Specialists who read the plan')} <span className="text-slate-500">{tr('before any code was written; what they say is checked against the code')}</span></summary>
      <ul className="mt-3 space-y-3 text-[12px]">
        {read.map((r) => (
          <li key={r.id}>
            <p className="text-slate-300">{r.name} {!r.points.length && <span className="text-slate-500">· {r.error ? tr('did not answer: {why}', { why: say(r.error) }) : tr('had nothing to add')}</span>}</p>
            {r.points.length > 0 && (
              <ul className="mt-1.5 space-y-2 border-l border-ink-700 pl-3">
                {r.points.map((p) => (
                  <li key={p.task + p.problem} className="space-y-0.5">
                    <p className="break-words text-slate-300">{p.problem}</p>
                    <p className="break-words text-[11px] text-slate-500">{p.title}</p>
                    {p.fix && <p className="break-words text-slate-400">{tr('What to do: {fix}', { fix: p.fix })}</p>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

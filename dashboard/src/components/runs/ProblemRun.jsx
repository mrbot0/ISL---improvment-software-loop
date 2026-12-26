import { useState } from 'react';
import { GatePills } from '../GateRecord.jsx';
import { ago } from '../ui.jsx';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { failureOf } from './FailureCard.jsx';
import { failureText } from './failureWords.js';
import { RunStatus } from './pills.jsx';
import { nFiles } from './words.js';

/** A run that ended badly: why, what is left of its work, and what a restart would do. */
export default function ProblemRun({ run, busy, onRestart, onClear }) {
  const [open, setOpen] = useState(false);
  const { done = 0, failed = 0, pending = 0 } = run.taskCounts || {};
  const f = run.failure;
  const title = failureText(f?.title);
  const why = failureText(f?.explanation) || run.error;
  const facts = [
    ago(run.finishedAt || run.startedAt),
    run.totalTasks > 0 && tr('{done} tasks landed, {failed} did not', { done, failed }),
    pending > 0 && tr('{n} never started', { n: pending }),
    run.filesChanged > 0 && nFiles(run.filesChanged),
    run.restarts > 0 && (run.restarts === 1 ? tr('Restarted once') : tr('Restarted {n} times', { n: run.restarts })),
  ].filter(Boolean);

  return (
    <li className="card p-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex items-center gap-2">
            <RunStatus status={run.status} />
            <span className="font-mono text-[11px] text-slate-500">#{run.id}</span>
          </div>
          <h3 className="mt-1 text-[13px] font-medium text-slate-200">{run.planTitle || title || tr('Run without a plan')}</h3>
          {title && run.planTitle && <p className={`text-[12px] ${failureOf(f).tint}`}>{title}</p>}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
            <span>{facts.join(' · ')}</span>
            <GatePills gates={run.gates} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {f && (
            <button type="button" disabled={busy} onClick={() => onRestart(run)} className="btn-primary" aria-label={tr('Restart run #{id}', { id: run.id })}>
              <Icon name="restart" /> {run.resumable ? tr('Restart from this work') : tr('Restart this run')}
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => onClear(run)} className="btn-ghost" aria-label={tr('Take run #{id} off this list', { id: run.id })} title={tr('Take it off this list. It stays in the history.')}><Icon name="x" /></button>
        </div>
      </div>

      {(why || f?.remedy) && (
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="mt-2 text-[12px] text-slate-400 hover:text-slate-200">
          <Icon name={open ? 'chevron-down' : 'chevron-right'} /> {tr('Why it failed, and what a restart does')}
        </button>
      )}
      {open && (
        <dl className="mt-2 space-y-2 rounded-lg border border-ink-800 bg-ink-950/40 p-3 text-[12px]">
          {why && <div><dt className="text-[11px] text-slate-500">{tr('Why')}</dt><dd className="break-words text-slate-300">{why}</dd></div>}
          {f?.remedy && <div><dt className="text-[11px] text-slate-500">{tr('What a restart does')}</dt><dd className="break-words text-slate-300">{failureText(f.remedy)}</dd></div>}
        </dl>
      )}
    </li>
  );
}

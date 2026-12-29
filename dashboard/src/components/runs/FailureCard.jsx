import { Spinner } from '../ui.jsx';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { nFiles } from './words.js';
import { failureText } from './failureWords.js';
import { phaseLabel } from './phases.js';

/** What went wrong, in three kinds. The one question behind them: was the work stopped, or is it wrong? */
export const FAILURE = {
  interruption: { icon: 'pause', tint: 'text-slate-300', box: 'border-slate-600/50 bg-slate-500/10', label: 'interrupted', verdict: 'The run was stopped. Nothing says its work is wrong.' },
  implementation: { icon: 'x', tint: 'text-bad', box: 'border-bad bg-bad-soft', label: 'the change is wrong', verdict: 'The change itself does not work.' },
  infrastructure: { icon: 'alert', tint: 'text-warn', box: 'border-warn bg-warn-soft', label: 'a problem on the machine', verdict: 'The machine got in the way. This says nothing about the change.' },
};
export const failureOf = (failure) => FAILURE[failure?.kind] || FAILURE.implementation;

/** Why it broke, and what pressing restart would do. */
export default function FailureCard({ it, onRestart, busy }) {
  if (!it.failure) return null;
  const f = failureOf(it.failure);

  return (
    <section className={`border-b px-4 py-3 ${f.box}`}>
      <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
        <span className={`mt-0.5 text-title ${f.tint}`}><Icon name={f.icon} /></span>
        <div className="min-w-0 flex-1">
          <h3 className={`text-lead font-semibold ${f.tint}`}>{failureText(it.failure.title)}</h3>
          <p className="mt-0.5 text-body text-slate-400">{tr(f.verdict)}</p>
          <p className="mt-1.5 text-body leading-relaxed text-slate-300">{failureText(it.failure.explanation)}</p>
          {it.failure.remedy && <p className="mt-1.5 text-body leading-relaxed text-slate-400">{failureText(it.failure.remedy)}</p>}
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-note text-slate-400">
            {it.failure.resumeFrom && <span>{tr('A restart begins from: {step}', { step: phaseLabel(it.failure.resumeFrom) })}</span>}
            {it.restarts > 0 && <span>{it.restarts === 1 ? tr('Restarted once') : tr('Restarted {n} times', { n: it.restarts })}</span>}
            {it.filesChanged > 0 && <span>{tr('Work already done, kept for the restart: {files}', { files: nFiles(it.filesChanged) })} (+{it.additions}/−{it.deletions})</span>}
          </div>
        </div>
        <button type="button" onClick={() => onRestart(it.id)} disabled={busy} className="btn-primary shrink-0">
          {busy ? <Spinner /> : <Icon name="restart" />} {it.resumable ? tr('Restart from this work') : tr('Restart this run')}
        </button>
      </div>
    </section>
  );
}

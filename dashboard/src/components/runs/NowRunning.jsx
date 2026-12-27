import { accentRgb } from '../charts.jsx';
import { GatePills } from '../GateRecord.jsx';
import { AGENT_META, Spinner, ago } from '../ui.jsx';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { PHASES, phaseLabel, phaseWhat } from './phases.js';
import { RunStatus, Score } from './pills.jsx';
import { startedBy } from './states.js';
import { elapsed, nFiles } from './words.js';

const since = (ts) => (ts ? elapsed(Date.now() - ts) : '—');

/** The run in progress: what it is trying to do, how far it got, and for how long. */
export function NowRunning({ run, title }) {
  const at = PHASES.indexOf(run.phase);
  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center gap-2">
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
        <h2 className="text-[12px] font-medium text-slate-300">{tr('Running')}</h2>
        {run.id != null && <span className="ml-auto font-mono text-[11px] text-slate-500">#{run.id}</span>}
      </div>

      <p className="text-[13px] font-medium leading-snug text-slate-100">{title || tr('Deciding what to do…')}</p>
      {run.trigger && <p className="mt-0.5 text-[11px] text-slate-500">{startedBy(run.trigger)}</p>}

      <div className="mt-3 flex items-center gap-0.5" aria-hidden="true">
        {PHASES.map((p, i) => (
          <span key={p} title={`${phaseLabel(p)}: ${phaseWhat(p)}`} className={`h-1.5 flex-1 rounded-sm ${i < at ? 'bg-emerald-600/70' : i === at ? 'bg-emerald-400' : 'bg-ink-700'}`} />
        ))}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-[12px] font-medium text-emerald-300">{run.phase ? phaseLabel(run.phase) : tr('Starting')}</span>
        {at >= 0 && <span className="text-[11px] text-slate-500">{tr('step {n} of {m}', { n: at + 1, m: PHASES.length })}</span>}
        <span className="ml-auto font-mono text-[11px] tabular-nums text-slate-400" title={tr('time in this step')}>{since(run.phaseAt)}</span>
      </div>
      {run.phase && <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{phaseWhat(run.phase)}</p>}
      {run.summary && <p className="mt-1 break-words text-[11px] leading-snug text-slate-400">{say(run.summary)}</p>}

      <div className="mt-3 flex justify-between border-t border-ink-800 pt-2 text-[11px] text-slate-500">
        <span>{tr('Total time')}</span>
        <span className="font-mono tabular-nums text-slate-400">{since(run.startedAt)}</span>
      </div>
    </section>
  );
}

/** No run, but an agent is reading the code to write proposals. */
export function AgentWorking({ agent }) {
  return (
    <section className="card p-4">
      <h2 className="mb-2 text-[12px] font-medium text-slate-300">{tr('Running')}</h2>
      <p className="flex items-center gap-2 text-sm font-medium text-white"><Icon name={AGENT_META[agent]?.icon} /> {agent} <Spinner className="text-emerald-400" /></p>
      <p className="mt-0.5 text-[11px] text-slate-500">{tr('It reads the code and writes proposals. It changes nothing by itself.')}</p>
    </section>
  );
}

/** Nothing is running: what the last run did, and whether another one is coming. */
export function LastRun({ run, looping }) {
  return (
    <section className="card p-4">
      <h2 className="mb-2 text-[12px] font-medium text-slate-300">{tr('Nothing is running. The last run:')}</h2>
      {!run ? <p className="text-[12px] text-slate-500">{tr('No runs yet')}</p> : (
        <>
          <div className="flex items-center gap-2">
            <RunStatus status={run.status} />
            <span className="font-mono text-[11px] text-slate-500">#{run.id}</span>
            <Score value={run.scores?.total} className="ml-auto" />
          </div>
          <p className="mt-1.5 text-[12px] leading-snug text-slate-200">{run.planTitle || tr('Run without a plan')}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5"><GatePills gates={run.gates} /></div>
          <div className="mt-2 flex justify-between text-[11px] text-slate-500">
            <span>{ago(run.finishedAt || run.startedAt)}</span>
            <span>{run.filesChanged ? nFiles(run.filesChanged) : tr('No files')}</span>
          </div>
        </>
      )}
      <p className={`mt-3 border-t border-ink-800 pt-2 text-[11px] ${looping ? 'text-emerald-400' : 'text-slate-500'}`}>
        {looping ? tr('The loop is on: another run will start on its own.') : tr('The loop is stopped: nothing starts until you say so.')}
      </p>
    </section>
  );
}

const LOOK = {
  error: { icon: 'x', tint: 'text-rose-400' },
  skipped: { icon: 'minus', tint: 'text-slate-600' },
  running: { icon: 'refresh', tint: 'text-emerald-400' },
};
const DONE = { icon: 'check', tint: 'text-emerald-500' };

/** Where the time went: the answer to "is it stuck, or is this step just slow?", during a run and after it. */
export function StepTimes({ timings, runId, live }) {
  if (!timings.length) {
    return (
      <p className="card px-4 py-3 text-[12px] text-slate-500">
        {runId != null ? tr('The steps of run #{id} are no longer in the recent events.', { id: runId }) : tr('The steps of a run show up here, with how long each one takes.')}
      </p>
    );
  }
  const known = timings.filter((t) => t.ms != null);
  const longest = Math.max(1, ...known.map((t) => t.ms));
  const total = known.reduce((a, t) => a + t.ms, 0);

  return (
    <section className="card">
      <div className="flex items-baseline gap-2 border-b border-ink-800 px-4 py-2.5">
        <h2 className="text-[13px] font-medium text-slate-200">{live ? tr('This run, step by step') : tr('The last run, step by step')}</h2>
        {runId != null && <span className="font-mono text-[11px] text-slate-500">#{runId}</span>}
        {total > 0 && <span className="ml-auto text-[11px] tabular-nums text-slate-500">{tr('{time} in all', { time: elapsed(total) })}</span>}
      </div>
      <ol className="divide-y divide-ink-800/60">
        {timings.map((t) => {
          const look = LOOK[t.live ? 'running' : t.status] || DONE;
          return (
            <li key={t.phase} className="flex items-center gap-2 px-4 py-1.5 text-[11px]">
              <span className={`w-4 shrink-0 text-center ${look.tint}`}><Icon name={look.icon} label={t.status === 'error' ? tr('error') : undefined} /></span>
              <span className={`w-24 shrink-0 ${t.live ? 'font-medium text-emerald-300' : 'text-slate-300'}`}>{phaseLabel(t.phase)}</span>
              <span className="hidden h-1.5 w-28 shrink-0 overflow-hidden rounded-sm bg-ink-800 sm:block" aria-hidden="true">
                {t.ms != null && <span className="block h-full rounded-sm" style={{ width: `${Math.max(2, (t.ms / longest) * 100)}%`, background: accentRgb(t.status === 'error' ? 'rose' : 'sky', 0.6) }} />}
              </span>
              <span className="min-w-0 flex-1 truncate text-slate-500" title={say(t.summary) || phaseWhat(t.phase)}>{say(t.summary)}</span>
              {t.score != null && <span className="shrink-0 font-mono text-slate-500">{t.score}</span>}
              <span className="w-14 shrink-0 text-right font-mono tabular-nums text-slate-400">{t.ms != null ? elapsed(t.ms) : t.live ? since(t.startedAt) : '—'}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

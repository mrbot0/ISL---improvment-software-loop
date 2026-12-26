import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';
import { AgentWorking, NowRunning } from '../runs/NowRunning.jsx';
import { RunStatus, Score } from '../runs/pills.jsx';
import { Spinner, ago } from '../ui.jsx';
import { Panel, kept, num } from './parts.jsx';

/** With no limit set, the server sends a very high number: showing it would look like a real limit. */
const NO_LIMIT = 10_000;
const SHORT = 5;

/**
 * The run in progress, put together from what the server says is going on and from the recent events.
 * `null` when nothing is running. The events are a short memory: what they no longer hold is left out.
 */
export function currentRun(control, events = []) {
  if (!control?.running) return null;
  const id = control.current ?? null;
  const run = { id, phase: null, phaseAt: null, startedAt: null, trigger: null, summary: null };
  for (const e of events) {
    if (id == null || e.iterationId !== id) continue;
    if (e.type === 'iteration.started') { run.startedAt = e.ts; run.trigger = e.trigger; }
    if (e.type === 'iteration.phase') {
      if (e.phase !== run.phase) run.phaseAt = e.ts;
      run.phase = e.phase;
      run.summary = e.summary || null;
    }
  }
  return run;
}

/** Why nothing is running, in one sentence, and what makes it go on. */
function standing(control) {
  if (!control.looping) return { colour: 'bg-slate-600', title: tr('ISL is stopped'), text: tr('Nothing starts by itself. Press Start, at the top, when you want it to work.') };
  if (control.maxPerDay != null && control.todayCount >= control.maxPerDay) return { colour: 'bg-amber-400', title: tr('Finished for today'), text: tr('The runs allowed for today are finished. It goes on by itself tomorrow.') };
  return { colour: 'bg-emerald-400', title: tr('ISL is on, waiting for the next run'), text: tr('A new run starts by itself, {n} seconds after the last one.', { n: num(control.intervalSeconds) }) };
}

/** First question of the first page: is it working right now? */
export default function Now({ control, activeRun, events, onNavigate }) {
  const { data } = useResource('iterations', () => api.iterations(250), { interval: SAFETY_NET_MS });
  const [, tick] = useState(0);
  const running = !!(activeRun || control?.running);
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(() => tick((n) => n + 1), 1000); // the two clocks of the run
    return () => clearInterval(t);
  }, [running]);
  if (!control) return <section className="card grid min-h-[8rem] place-items-center p-4"><Spinner /></section>;

  const runs = Array.isArray(data) ? data : [];
  const run = activeRun || currentRun(control, events);
  const done = runs.filter((r) => r.status !== 'running');
  const last = done.slice(0, SHORT);
  // Three in a row can be chance; the last five all undone is a pattern somebody should look at.
  const wasted = last.length === SHORT && !last.some(kept);
  const today = control.todayCount;
  const state = standing(control);
  const agent = control.fleet?.current?.agentId; // started by hand, outside a run

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      {run
        ? <NowRunning run={run} title={runs.find((r) => r.id === run.id)?.planTitle} />
        : agent ? <AgentWorking agent={agent} /> : (
          <section className="card p-4">
            <h2 className="flex items-center gap-2 text-[14px] font-medium text-white"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${state.colour}`} aria-hidden="true" />{state.title}</h2>
            <p className="mt-1 text-[12px] leading-relaxed text-slate-400">{state.text}</p>
            {today > 0 && (
              <p className="mt-3 text-[12px] text-slate-500">
                {control.maxPerDay < NO_LIMIT ? tr('{today} of {max} runs today', { today: num(today), max: num(control.maxPerDay) }) : today === 1 ? tr('1 run started today.') : tr('{n} runs started today.', { n: num(today) })}
              </p>
            )}
          </section>
        )}

      <Panel title={tr('The last runs')} level={2} onOpen={last.length ? () => onNavigate?.('iterations') : null} openLabel={tr('All runs')}>
        {!last.length ? <p className="text-[12px] text-slate-500">{tr('No run has finished yet. Here you will see what each one did, and whether its changes were kept.')}</p> : (
          <>
            {wasted && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-900/50 bg-amber-950/30 px-3 py-2 text-[12px] text-amber-300">
                <span className="min-w-0 flex-1 basis-48">{tr('None of the last {n} runs kept its changes.', { n: SHORT })}</span>
                <button type="button" className="btn-ghost" onClick={() => onNavigate?.('runs')}>{tr('See why')}</button>
              </div>
            )}
            <ul className="divide-y divide-ink-800">
              {last.map((r) => (
                <li key={r.id} className="flex items-center gap-2.5 py-1.5 text-[12px]">
                  <span className="shrink-0 font-mono text-[11px] text-slate-500">#{r.id}</span>
                  <span className="min-w-0 flex-1 truncate text-slate-300" title={r.planTitle || undefined}>{r.planTitle || tr('Run without a plan')}</span>
                  <Score value={r.scores?.total} />
                  <RunStatus status={r.status} />
                  <span className="hidden w-16 shrink-0 text-right text-[11px] text-slate-500 sm:inline">{ago(r.finishedAt || r.startedAt)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
    </div>
  );
}

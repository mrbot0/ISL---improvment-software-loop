import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { AGENT_META, Empty } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Older, { pagesOf } from '../components/Older.jsx';
import Stale from '../components/runs/Stale.jsx';
import Timeline from '../components/runs/Timeline.jsx';
import { AgentWorking, LastRun, NowRunning, StepTimes } from '../components/runs/NowRunning.jsx';
import { mergeFlowEvents, phaseTimings, timeline } from '../components/runs/flowEvents.js';
import Working from '../components/runs/Working.jsx';
import { t as tr } from '../i18n.js';

export { mergeFlowEvents, phaseTimings };

/** What the fleet is doing right now, and whether it is stuck. */
export default function Flow({ events, orchestrator, iteration, activeRun }) {
  const [, tick] = useState(0);
  // `events` is what the socket delivered to this tab. The stored ones make the page survive a reload.
  const [pages, setPages] = useState(1);
  const history = useResource(`events:${pages}`, () => pagesOf(async (limit, before) => [...await api.events(limit, before)].reverse(), pages, 400), { interval: SAFETY_NET_MS, keep: true });
  const merged = useMemo(() => mergeFlowEvents(history.data?.rows, events), [history.data, events]);
  const steps = useMemo(() => timeline(merged, pages * 300), [merged, pages]);

  const run = activeRun || (iteration?.controller?.running ? { id: iteration.controller.current ?? null } : null);
  const running = !!run;
  const busy = running || !!orchestrator?.fleet?.current; // the times shown go on by themselves
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  // The list of runs has the title of the plan and the results; the events have the step.
  const recent = iteration?.recent || [];
  const title = recent.find((r) => r.id === run?.id)?.planTitle;
  const last = recent.find((r) => r.status !== 'running') || null;
  const runId = running ? run.id : last?.id;
  const agent = orchestrator?.fleet?.current?.agentId;

  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[300px_minmax(0,1fr)]">
      <div className="min-h-0 space-y-3 lg:overflow-auto">
        {running ? <NowRunning run={run} title={title} /> : agent ? <AgentWorking agent={agent} /> : <LastRun run={last} looping={orchestrator?.looping} />}
        <WaitingAgents agents={orchestrator?.fleet?.queued || []} />
      </div>

      <div className="grid min-h-0 gap-3 lg:grid-rows-[auto_minmax(0,1fr)]">
        <div className="space-y-3">
          <Stale {...history} />
          <Working />
          <StepTimes timings={phaseTimings(merged, runId)} runId={runId} live={running} />
        </div>
        <section className="card flex min-h-0 flex-col">
          <h2 className="border-b border-ink-800 px-4 py-2.5 text-[13px] font-medium text-slate-200">{tr('What is happening')}</h2>
          <div className="max-h-[70vh] min-h-0 flex-1 overflow-auto p-4 lg:max-h-none">
            {steps.length ? <Timeline steps={steps} /> : <Empty icon="pulse" title={tr('Nothing has happened yet')} hint={tr('Start the loop, or run it once.')} />}
            <Older end={history.data?.end ?? true} loading={history.loading} onMore={() => setPages(pages + 1)} />
          </div>
        </section>
      </div>
    </div>
  );
}

/** The agents that will look for things to propose, in the order they will start. */
function WaitingAgents({ agents }) {
  return (
    <section className="card p-4">
      <h2 className="mb-2 text-[12px] font-medium text-slate-300">{tr('Agents waiting to start')}</h2>
      {!agents.length ? <p className="text-[12px] text-slate-500">{tr('No agent is waiting')}</p> : (
        <ol className="space-y-1">
          {agents.map((a, i) => (
            <li key={`${a}-${i}`} className="flex items-center gap-2 text-[12px] text-slate-300">
              <span className="w-4 tabular-nums text-slate-500">{i + 1}</span> <Icon name={AGENT_META[a]?.icon} className={AGENT_META[a]?.tint} /> {a}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

import { useCallback, useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { useLive } from '../live.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import AgentCard from '../components/AgentCard.jsx';
import AgentPanel from '../components/fleet/AgentPanel.jsx';
import NewAgent from '../components/fleet/NewAgent.jsx';
import Icon from '../components/Icon.jsx';
import { Empty, PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

/** The agents: a card each, and a side panel with everything about the one that is opened. */
export default function Fleet({ agents, orchestrator, metrics, runs, actions, toast }) {
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(false);
  const live = useLive();
  const thinking = (id) => live[`agent:${id}`]?.thinks.slice(-280);
  const close = useCallback(() => setOpenId(null), []);
  // Extras on the cards. If they cannot be read the cards still stand, and the panel says why.
  const { data: assignments } = useResource('model-assignments', api.modelAssignments, { interval: SAFETY_NET_MS });
  const { data: network } = useResource('decisions', () => api.decisions(), { interval: SAFETY_NET_MS });

  // `orchestrator.current` is the number of the improvement run; who is working alone is in `fleet`.
  const fleet = orchestrator?.fleet;
  const opened = agents.find((a) => a.id === openId);
  const on = agents.filter((a) => a.enabled).length;

  const attempt = async (fn, done) => {
    try {
      await fn();
      if (done) toast?.(done, { type: 'success' });
      return true;
    } catch (e) {
      toast?.(e.message, { type: 'error' });
      return false;
    }
  };
  const stateOf = (id) => ({ isRunning: fleet?.current?.agentId === id, isQueued: !!fleet?.queued?.includes(id) });
  const run = (agent, instruction) => attempt(() => actions.runAgent(agent.id, instruction), tr('{name} is in the queue and starts as soon as it can', { name: agent.name }));
  const update = (agent, patch, done) => attempt(() => actions.updateAgent(agent.id, patch), done);

  const remove = (agent) => attempt(async () => {
    const answer = await api.deleteAgent(agent.id);
    setOpenId(null);
    actions.refetch?.();
    toast?.(tr('Deleted: "{title}"', { title: agent.name }), { type: 'success', undo: answer.undo ? () => api.undo(answer.undo).then(() => actions.refetch?.()) : null });
  });

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={tr('Agents')} subtitle={tr('The specialists that improve your code. Open one to see how it is doing and what it may touch.')}>
        {agents.length > 0 && <span className="text-[12px] text-slate-400">{tr('{n} of {m} take part in the work', { n: on, m: agents.length })}</span>}
        <button type="button" className="btn-ghost" onClick={() => setAdding(true)}><Icon name="plus" /> {tr('New agent')}</button>
      </PageHeader>

      {!agents.length && <div className="card"><Empty icon="agents" title={tr('No agents in this project')} hint={tr('They are created when the project is opened. Reload the page in a moment.')} /></div>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {agents.map((a) => (
          <AgentCard
            key={a.id}
            agent={a}
            {...stateOf(a.id)}
            liveThought={thinking(a.id)}
            model={assignments?.agents.find((m) => m.agent === a.id)?.model}
            record={network?.agents.find((n) => n.agent === a.id)}
            toReview={metrics?.byAgent?.find((m) => m.agentId === a.id)?.pending}
            lastRun={runs?.find((r) => r.agentId === a.id)}
            onOpen={() => setOpenId(a.id)}
            onRun={() => run(a)}
            onToggle={(enabled) => update(a, { enabled })}
          />
        ))}
      </div>

      {adding && <NewAgent toast={toast} onClose={() => setAdding(false)} onCreated={() => { setAdding(false); actions.refetch?.(); }} />}
      {opened && (
        <AgentPanel
          key={opened.id}
          agent={opened}
          {...stateOf(opened.id)}
          thought={thinking(opened.id)}
          runs={(runs || []).filter((r) => r.agentId === opened.id)}
          stats={metrics?.byAgent?.find((m) => m.agentId === opened.id)}
          onClose={close}
          onRun={(instruction) => run(opened, instruction)}
          onUpdate={(patch, done) => update(opened, patch, done)}
          onRemove={opened.custom ? () => remove(opened) : null}
          toast={toast}
        />
      )}
    </div>
  );
}

import { useCallback, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { useLive } from '../live.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import AgentCard from '../components/AgentCard.jsx';
import AgentPanel from '../components/fleet/AgentPanel.jsx';
import Steps from '../components/Steps.jsx';
import FindAgents from '../components/fleet/FindAgents.jsx';
import ImportPlugin from '../components/fleet/ImportPlugin.jsx';
import NewAgent from '../components/fleet/NewAgent.jsx';
import { pickAgents, pluginsOf } from '../components/fleet/trades.js';
import Icon from '../components/Icon.jsx';
import { Empty, PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

/** The agents: a card each, and a side panel with everything about the one that is opened. */
export default function Fleet({ agents, orchestrator, metrics, runs, actions, toast }) {
  const [openId, setOpenId] = useState(null);
  const [adding, setAdding] = useState(null); // 'one' | 'plugin'
  const [wanted, setWanted] = useState({ text: '', trade: 'all', from: '' });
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
  const plugins = useMemo(() => pluginsOf(agents), [agents]);
  const shown = useMemo(() => pickAgents(agents, wanted), [agents, wanted]);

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

  const removeAll = (plugin) => attempt(async () => {
    const answer = await api.removePlugin(plugin.name);
    setOpenId(null);
    actions.refetch?.();
    toast?.(tr('Agents of {name} deleted: {n}', { name: plugin.title, n: answer.deleted }), { type: 'success', undo: answer.undo ? () => api.undo(answer.undo).then(() => actions.refetch?.()) : null });
  });

  return (
    <div className="page">
      <PageHeader title={tr('Agents')} subtitle={tr('The specialists that improve your code. Open one to see how it is doing and what it may touch.')}>
        {agents.length > 0 && <span className="text-body text-slate-400">{tr('{n} of {m} take part in the work', { n: on, m: agents.length })}</span>}
        <button type="button" className="btn-ghost" onClick={() => setAdding('plugin')}><Icon name="box" /> {tr('Agents of a plugin')}</button>
        <button type="button" className="btn-ghost" data-key="n" onClick={() => setAdding('one')}><Icon name="plus" /> {tr('New agent')}</button>
      </PageHeader>

      {!agents.length && <div className="card"><Empty icon="agents" title={tr('No agents in this project')} hint={tr('They are created when the project is opened. Reload the page in a moment.')} /></div>}
      {agents.length > 0 && <FindAgents wanted={wanted} onChange={(p) => setWanted((w) => ({ ...w, ...p }))} agents={agents} shown={shown.length} />}
      {agents.length > 0 && !shown.length && <div className="card"><Empty icon="search" title={tr('No agent like this')} hint={tr('Try with fewer words, or with all the kinds.')} /></div>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((a) => (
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

      {adding === 'one' && <NewAgent toast={toast} onClose={() => setAdding(null)} onCreated={() => { setAdding(null); actions.refetch?.(); }} />}
      {adding === 'plugin' && <ImportPlugin start={plugins[0]?.root} toast={toast} onClose={() => setAdding(null)} onDone={() => { setAdding(null); actions.refetch?.(); }} />}
      {opened && (
        <AgentPanel
          key={opened.id}
          steps={<Steps ids={shown.map((a) => a.id)} current={opened.id} onGo={setOpenId} />}
          agent={opened}
          {...stateOf(opened.id)}
          thought={thinking(opened.id)}
          runs={(runs || []).filter((r) => r.agentId === opened.id)}
          stats={metrics?.byAgent?.find((m) => m.agentId === opened.id)}
          onClose={close}
          onRun={(instruction) => run(opened, instruction)}
          onUpdate={(patch, done) => update(opened, patch, done)}
          onRemove={opened.custom ? () => remove(opened) : null}
          onRemoveAll={removeAll}
          toast={toast}
        />
      )}
    </div>
  );
}

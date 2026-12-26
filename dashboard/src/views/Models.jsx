import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import ModelAssignments from '../components/ModelAssignments.jsx';
import ModelLibrary from '../components/fleet/ModelLibrary.jsx';
import Bench from '../components/fleet/Bench.jsx';
import ModelCompare from '../components/fleet/ModelCompare.jsx';
import RoutingCard from '../components/fleet/RoutingCard.jsx';
import { PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

/** Who works with which model, when a smaller one is enough, and how to get another. */
export default function Models({ toast, events, agents }) {
  const { data } = useResource('model-assignments', api.modelAssignments, { interval: SAFETY_NET_MS });
  // The agents that write changes: they have a manager, and only their tasks can go to a smaller model.
  const workers = (data?.agents || []).map((a) => ({ id: a.agent, name: agents?.find((x) => x.id === a.agent)?.name || a.agent }));

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Models')} subtitle={tr('Which model each agent works with, and the ones you can choose from.')} />
      <ModelAssignments toast={toast} agents={agents} />
      <ModelCompare />
      <Bench toast={toast} />
      <RoutingCard toast={toast} agents={workers} models={data?.models} />
      <ModelLibrary toast={toast} events={events} />
    </div>
  );
}

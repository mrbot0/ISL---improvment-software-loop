import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Bench from '../components/fleet/Bench.jsx';
import ModelCompare from '../components/fleet/ModelCompare.jsx';
import ModelLibrary from '../components/fleet/ModelLibrary.jsx';
import RoutingCard from '../components/fleet/RoutingCard.jsx';
import { PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

/** The models there are, how they compare, when a smaller one is enough, and how to get another. */
export default function ModelShelf({ toast, events, agents }) {
  const { data } = useResource('model-assignments', api.modelAssignments, { interval: SAFETY_NET_MS });
  // The agents that write changes: they have a manager, and only their tasks can go to a smaller model.
  const workers = (data?.agents || []).map((a) => ({ id: a.agent, name: agents?.find((x) => x.id === a.agent)?.name || a.agent }));

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Models on this machine')} subtitle={tr('The ones you can choose from, how they compare, and how to get another.')} />
      <ModelLibrary toast={toast} events={events} />
      <ModelCompare />
      <Bench toast={toast} />
      <RoutingCard toast={toast} agents={workers} models={data?.models} />
    </div>
  );
}

import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';

/** The agents of this project, for the pages that only need to call them by name. */
export function useAgents() {
  const { data } = useResource('agents', () => api.agentsList(), { interval: SAFETY_NET_MS });
  const agents = Array.isArray(data) ? data : [];
  return { agents, nameOf: (id) => agents.find((a) => a.id === id)?.name || id };
}

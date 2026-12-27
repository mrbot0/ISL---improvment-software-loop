import { useSyncExternalStore } from 'react';

/**
 * WHO IS AT WORK, AS IT HAPPENS: what each agent is thinking, which tool it is using, what it has changed.
 *
 * A model writes tens of words a second. Kept in the store of the page they would draw the whole dashboard again at
 * every word: here only who shows them is drawn again, and a few times a second at most.
 */
const TEXT = 1200; // the end of what it is saying: the whole of it is in the conversation
const DID = 12;
const EVERY_MS = 200;
const WRITES = new Set(['edit_file', 'write_file', 'delete_file', 'propose_change', 'propose_edit']);

const keyOf = (e) => (e.type.startsWith('agent.') ? `agent:${e.agentId}` : `task:${e.taskId ?? e.taskTitle ?? e.title}`);
const fresh = (e) => ({
  key: keyOf(e), agent: e.agentId ?? e.agent ?? null, run: e.runId ?? null, iteration: e.iterationId ?? null, task: e.taskId ?? null,
  title: e.taskTitle ?? e.title ?? e.instruction ?? null, n: e.index ?? null, of: e.total ?? null,
  since: e.ts ?? Date.now(), thinks: '', says: '', turned: false, did: [], touched: [],
});
const adds = (list, x) => (!x || list.includes(x) ? list : [...list, x]);

/** Who is at work after this event. Pure: the same object when nothing changed. */
export function follow(workers, e) {
  const without = (gone) => (Object.values(workers).some(gone) ? Object.fromEntries(Object.entries(workers).filter(([, w]) => !gone(w))) : workers);
  const change = (fn) => { const w = workers[keyOf(e)] || fresh(e); return { ...workers, [w.key]: { ...w, ...fn(w) } }; };
  switch (e.type) {
    case 'agent.started': case 'impl.task_started': return { ...workers, [keyOf(e)]: fresh(e) };
    case 'agent.token': case 'impl.token': {
      const field = e.kind === 'thinking' ? 'thinks' : 'says';
      // After a tool it starts another thought: the one before is over.
      return change((w) => ({ ...(w.turned ? { thinks: '', says: '', turned: false } : {}), [field]: ((w.turned ? '' : w[field]) + e.text).slice(-TEXT) }));
    }
    case 'agent.tool_call': case 'impl.tool': {
      const on = e.path ?? e.args?.path ?? e.args?.query ?? e.args?.pattern ?? null;
      return change((w) => ({ turned: true, did: [...w.did, { tool: e.tool, on, ts: e.ts ?? null }].slice(-DID), touched: WRITES.has(e.tool) ? adds(w.touched, on) : w.touched }));
    }
    case 'agent.proposal_drafted': return change((w) => ({ touched: adds(w.touched, e.path) }));
    case 'agent.finished': case 'agent.error': case 'impl.task_finished': return without((w) => w.key === keyOf(e));
    case 'iteration.started': case 'iteration.finished': return without((w) => w.iteration != null);
    default: return workers;
  }
}

let workers = {};
let shown = workers;
let timer = null;
const listeners = new Set();
const publish = () => {
  clearTimeout(timer);
  timer = null;
  if (shown === workers) return;
  shown = workers;
  listeners.forEach((fn) => fn());
};

export function tell(e) {
  workers = follow(workers, e);
  if (/\.token$/.test(e.type)) timer ??= setTimeout(publish, EVERY_MS);
  else publish();
}

/** From the events of a page that has just been opened, or of another project. */
export function startFrom(events = []) {
  workers = events.reduce(follow, {});
  publish();
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
/** @returns {Record<string, object>} who is at work: `agent:<id>` for one that looks for improvements, `task:<id>` for a task of a run */
export const useLive = () => useSyncExternalStore(subscribe, () => shown);

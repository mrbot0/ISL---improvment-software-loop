import { useCallback, useEffect, useRef, useState } from 'react';
import { api, connectEvents, showing } from './api.js';
import { startFrom, tell } from './live.js';
import { othersAre } from './looking.js';
import { mergeFlowEvents } from './components/runs/flowEvents.js';

const MAX_EVENTS = 500;
const MAX_LOGS = 1000;

/** The stored lines and the ones that arrived since, each once. Both come oldest first. */
function together(stored = [], live = []) {
  const key = (l) => l.id ?? `${l.ts}|${l.source}|${l.message}`;
  const have = new Set(stored.map(key));
  return [...stored, ...live.filter((l) => !have.has(key(l)))].sort((a, b) => a.ts - b.ts);
}

/**
 * Single source of truth for the whole dashboard. Does the initial REST snapshot,
 * then keeps it live from the WebSocket: high-volume streams (tokens, logs) are
 * applied directly for zero-latency UX, while anything that mutates a DB row
 * triggers a debounced refetch so derived data (metrics, manager briefs) stays exact.
 */
export function useDashboardStore({ onUnauthorized, onEvent } = {}) {
  // The latest callback, so the socket is not reopened every time the caller renders.
  const listener = useRef(onEvent);
  listener.current = onEvent;
  const [snapshot, setSnapshot] = useState(null);
  const [events, setEvents] = useState([]);
  // The run in flight, tracked incrementally (see the event handler) rather than folded from the
  // bounded event log, which forgets `iteration.started` long before a run ends.
  const [activeRun, setActiveRun] = useState(null);
  const [logs, setLogs] = useState([]);
  const [wsStatus, setWsStatus] = useState('offline');
  const [error, setError] = useState(null);
  const project = useRef(null);
  const here = useRef(false); // an answer that arrives after the page was left is nobody's

  const refetch = useCallback(async () => {
    try {
      const s = await api.state();
      if (!here.current) return;
      setSnapshot(s);
      // Joined, not replaced: some events are only told and never stored, and they are part of what happened.
      // What came from another project is not.
      const same = project.current == null || project.current === s.project;
      if (project.current !== s.project) startFrom(s.events);
      project.current = s.project;
      showing(s.project);
      setEvents((had) => mergeFlowEvents(s.events, same ? had : []).slice(-MAX_EVENTS));
      setLogs((had) => together(s.logs, same ? had : []).slice(-MAX_LOGS));
      setError(null);
    } catch (e) {
      if (!here.current) return;
      if (e.status === 401) return onUnauthorized?.();
      setError(e.message);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coalesce refetches so an agent emitting a burst doesn't hammer the API.
  const pending = useRef(null);
  useEffect(() => {
    here.current = true;
    refetch();
    return () => { here.current = false; clearTimeout(pending.current); pending.current = null; };
  }, [refetch]);

  const refetchSoon = useCallback(() => {
    if (pending.current) return;
    pending.current = setTimeout(() => {
      pending.current = null;
      refetch();
    }, 300);
  }, [refetch]);

  useEffect(() => {
    let wasOffline = false;
    const onStatus = (status) => {
      setWsStatus(status);
      if (status !== 'online') othersAre(null); // nobody knows any more
      // On (re)connect, pull a fresh snapshot: while the socket was down we missed
      // every event, so the cached view is stale until we resync once.
      if (status === 'online' && wasOffline) refetch();
      wasOffline = status !== 'online';
    };
    return connectEvents((evt) => {
      if (evt.type === 'presence') return othersAre(evt);

      /**
       * CURRENT-RUN STATE, tracked here rather than derived from the event log.
       *
       * The log is a bounded tail (`MAX_EVENTS`), and a single chatty type — `manager.brief` runs at
       * roughly 170/minute — fills it in under three minutes. A run takes longer than that, so
       * `iteration.started` is evicted while the run is still going and anything folding the log
       * concludes there is no run: every later phase event then looks orphaned. Run state must not
       * be a function of a buffer that forgets. Updated incrementally here, where each event is seen
       * exactly once and nothing is ever evicted.
       */
      if (evt.type === 'iteration.started') {
        setActiveRun({ id: evt.iterationId, trigger: evt.trigger, phase: null, summary: null, startedAt: Date.now(), phaseAt: Date.now() });
      } else if (evt.type === 'iteration.finished') {
        setActiveRun(null);
      } else if (evt.type === 'iteration.phase') {
        setActiveRun((r) => {
          // A phase event with no known run means this client connected mid-run: adopt it rather
          // than discard it, or the strip sits on "starting" while the run visibly progresses.
          const base = r || { id: evt.iterationId ?? null, startedAt: Date.now(), phase: null, summary: null, phaseAt: Date.now() };
          if (evt.status === 'running') return { ...base, phase: evt.phase, summary: null, phaseAt: Date.now() };
          if (evt.phase === base.phase) return { ...base, summary: evt.summary || base.summary };
          return base;
        });
      }

      // Control-plane heartbeat / hello: patch the control slice. One loop, one shape.
      if (evt.type === 'state' || evt.type === 'hello') {
        setSnapshot((s) => (s ? { ...s, control: evt.state } : s));
        return;
      }

      // What each agent is thinking and doing is kept apart: it changes at every word (live.js).
      tell(evt);
      if (/\.token$/.test(evt.type)) return;

      // Structured logs stream.
      if (evt.type === 'log') {
        setLogs((l) => [...l, evt].slice(-MAX_LOGS));
        return;
      }

      // Everything else is a semantic event for the activity feed.
      listener.current?.(evt);
      setEvents((prev) => [...prev, evt].slice(-MAX_EVENTS));

      if (
        evt.type.startsWith('proposal.') ||
        evt.type.startsWith('verify.') ||
        evt.type.startsWith('manager.') ||
        evt.type.startsWith('iteration.') ||
        evt.type.startsWith('deploy.') ||
        evt.type === 'agent.finished' ||
        evt.type === 'notice.added' ||
        evt.type === 'config.changed'
      ) {
        refetchSoon();
      }
    }, onStatus);
  }, [refetchSoon, refetch]);

  // Action wrapper: run, then refetch so the UI reflects the result immediately.
  const act = useCallback(
    async (fn) => {
      try {
        const r = await fn();
        await refetch();
        return r;
      } catch (e) {
        if (e.status === 401) onUnauthorized?.();
        setError(e.message);
        throw e;
      }
    },
    [refetch],
  );

  const actions = {
    refetch,
    updateAgent: (id, patch) => act(() => api.updateAgent(id, patch)),
    runAgent: (id, instruction) => act(() => api.runAgent(id, instruction)),
    approve: (id, note) => act(() => api.approve(id, note)),
    reject: (id, reason) => act(() => api.reject(id, reason)),
    reverify: (id) => act(() => api.reverify(id)),

    // The one control plane. `startLoop`/`stopLoop` are kept as names because that
    // is what the operator calls them — they just no longer drive a second engine.
    startLoop: () => act(api.controlStart),
    stopLoop: () => act(api.controlStop),
    restartLoop: () => act(api.controlRestartLoop),
    forgetWaiting: () => act(api.controlForgetWaiting),
    /*
     * Deliberatamente FUORI da `act`. Quel wrapper fa un refetch subito dopo l'azione per mostrare
     * il risultato aggiornato, ma qui il risultato è che il server non c'è più: il refetch
     * fallirebbe e la dashboard mostrerebbe un errore di connessione al posto della conferma che
     * lo spegnimento è riuscito. Chi chiama gestisce lo stato terminale.
     */
    shutdown: () => api.controlShutdown(),
    cancelCurrent: () => act(api.controlCancel),
    runIteration: () => act(api.controlRun),
    restartIteration: (id) => act(() => api.controlRestart(id)),
    setControl: (body) => act(() => api.controlConfig(body)),

    settings: (body) => act(() => api.controlConfig(body)),
    setKpi: (body) => act(() => api.setKpi(body)),
    readNotifications: () => act(api.readNotifications),
    markNotifications: (ids, mark) => act(() => api.markNotifications(ids, mark)),
    promote: (upTo, opts) => act(() => api.promote(upTo, opts)),
  };

  return {
    ready: !!snapshot,
    project: snapshot?.project,
    error,
    setError,
    wsStatus,
    events,
    activeRun,
    logs,
    control: snapshot?.control,
    agents: snapshot?.agents || [],
    proposals: snapshot?.proposals || [],
    runs: snapshot?.runs || [],
    metrics: snapshot?.metrics,
    managers: snapshot?.managers || { briefs: [], messages: [] },
    iteration: snapshot?.iteration,
    notifications: snapshot?.notifications || { list: [], unread: 0 },
    deploy: snapshot?.deploy,
    plans: snapshot?.plans || { list: [], byCriticality: {} },
    repo: snapshot?.repo,
    codeStats: snapshot?.codeStats || null,
    actions,
  };
}

import { EventEmitter } from 'node:events';
import { recordEvent } from './db.js';

/**
 * Central event bus. Everything the agents do flows through here:
 * the WebSocket layer rebroadcasts it to the dashboard, and durable
 * events are persisted so the activity feed survives a restart.
 */
class Bus extends EventEmitter {}
export const bus = new Bus();
bus.setMaxListeners(200);

/**
 * Event types written to the DB. Everything else is broadcast to open dashboards and then gone.
 *
 * This list had never been updated past the agent era: `agent.*`, `proposal.*`, `orchestrator.*`.
 * Not one event from the iteration pipeline the product is now built around — no `iteration.*`, no
 * `impl.*`, no `survey.*`, no `workbench.*`. A run's whole history therefore existed only as a
 * WebSocket broadcast, so closing the tab, reloading, or simply opening the dashboard after the run
 * had finished left nothing behind. Measured on this database: 400 stored events across three
 * types, 384 of them tool calls, and no trace of 435 runs.
 *
 * The pipeline events below are what a run actually consists of. `impl.tool` is the high-volume one
 * — one row per file operation — and it is included deliberately: it is the only record of the
 * longest phase of a run, the UI folds consecutive ones into a single line, and `trimEvents` caps
 * the table at 20k rows. Token deltas stay out; those are a stream, not a history.
 */
const DURABLE = new Set([
  /* the agents */
  'agent.started',
  'agent.finished',
  'agent.error',
  'agent.tool_call',
  'agent.plan',
  'agent.proposal_drafted',
  'agent.critique',
  /* proposals and their verification */
  'proposal.created',
  'verify.started',
  'verify.finished',
  'proposal.approved',
  'proposal.rejected',
  'proposal.applied',
  'proposal.apply_failed',
  /* the iteration pipeline — the part that was missing entirely */
  'iteration.started',
  'iteration.phase',
  'iteration.finished',
  /*
   * L'attribuzione di un difetto all'onda che lo ha introdotto è l'unico posto in cui esiste la
   * risposta a "quale task ha rotto questo". Emetterla senza persisterla la rendeva una notifica
   * che svaniva: quando l'iterazione fallisce e qualcuno indaga, arriva dopo. Qui sopravvive.
   */
  'iteration.wave_defects',
  'impl.task_started',
  'impl.task_finished',
  'impl.escalated',
  /* a finished task was asked to correct itself, or its work was left out so that the rest could land */
  'impl.repair_started',
  'impl.repair_finished',
  'impl.left_out',
  /* a run that does not end even after it was stopped, and what became of the runs a person asked to start again */
  'control.stuck',
  'control.restart_all_done',
  'impl.duel',
  'impl.asked',
  'impl.answered',
  'review.specialist',
  'plan.specialist',
  'backlog.handed_over',
  'backlog.taken_in',
  /* a manager (or the operator) changed the model an agent works with */
  'models.assigned',
  'bench.finished',
  'impl.tool',
  'survey.started',
  'survey.finished',
  'research.finished',
  /* a question left to who looks online, and its answer */
  'research.asked',
  'research.done',
  'search.unreadable',
  'workbench.check',
  'workbench.healing',
  'workbench.healed',
  'reliability.applied',
  /* the loop itself: starting, stopping, and the reasons it stands still */
  'control.loop',
  'control.tick',
  'config.changed',
]);

/** Something is moving: a word of the model arrived. Heard only inside the server, by who has to tell slow work from work that hangs. */
export const pulse = () => bus.emit('pulse');

export function emit(type, payload = {}) {
  // The name comes last: a listener that passes on what it received must not send that event a second time.
  const event = { ts: Date.now(), ...payload, type };
  if (DURABLE.has(type)) {
    try {
      event.id = recordEvent(type, payload.runId ?? null, payload.agentId ?? null, payload);
    } catch {
      /* never let logging break a run */
    }
  }
  bus.emit('event', event);
  bus.emit(type, event);
  return event;
}

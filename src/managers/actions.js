/**
 * WHAT THE BUTTON OF AN ADVICE DOES.
 *
 * The list is closed, and the button sends only the number of the advice: what to do is read from the record, where the
 * manager wrote it. A page cannot ask for anything else, and whoever presses needs the same right as on the page where
 * the thing is normally done.
 *
 *   needs   the capability it takes.
 *   about   what it decides on, for who comes first when two managers want different things (see policy.js).
 *   alone   a manager that may act does it by itself. What takes something away from a person never is.
 *
 * What it uses is loaded when it runs: the managers are part of what these files load.
 */
import { mayGoAlone, rightsFor } from '../reliability/signalRights.js';

const need = (ok, message) => { if (!ok) throw Object.assign(new Error(message), { status: 409 }); };
const theLoop = async () => (await import('../core/controller.js')).controller;
const agents = async (id) => {
  const db = await import('../db.js');
  const agent = db.getAgent(id);
  need(agent, `there is no agent called "${id}" any more`);
  return { ...db, agent };
};
const agentOf = ({ agent }) => `agent:${agent}`;
const whatever = ({ about }) => about ?? null;

const ACTIONS = {
  open: { needs: null, run: () => 'Opened the page.' },
  run_agent: {
    needs: 'agents.run', alone: true,
    async run({ agent, instruction }) {
      need((await agents(agent)).agent.enabled, `${agent} is switched off`);
      (await theLoop()).runAgent(agent, instruction ?? null);
      return `Sent ${agent} to work.`;
    },
  },
  set_parallel: {
    needs: 'scope.write', about: () => 'parallel', alone: true,
    async run({ value }) { (await theLoop()).setParallelism(value); return `Up to ${value} task(s) at the same time from now on.`; },
  },
  set_batch: {
    needs: 'scope.write', about: () => 'batch', alone: true,
    async run({ improvements, features }) { (await theLoop()).setBatch({ improvements, features }); return 'Changed how many things each run tries to do.'; },
  },
  agent_off: {
    needs: 'agents.write', about: agentOf,
    async run({ agent }, { by }) { (await agents(agent)).updateAgent(agent, { enabled: false }, { by }); return `Switched ${agent} off.`; },
  },
  agent_objective: {
    needs: 'agents.write', about: agentOf, alone: true,
    async run({ agent, added }, { by }) {
      const { updateAgent } = await agents(agent);
      const { objectiveFor } = await import('./measures.js');
      const now = objectiveFor(agent);
      need(now?.added === added, 'what this agent does well has changed in the meantime: look at the new advice');
      updateAgent(agent, { objective: now.objective }, { by, note: 'Suggested by Insights from how its proposals went' });
      return `Gave ${agent} a new objective. The one before is in its history.`;
    },
  },
  apply_signal: {
    needs: ({ signal }) => rightsFor(signal), about: whatever, alone: ({ signal }) => mayGoAlone(signal),
    async run({ signal }, { by }) {
      const { applySignal } = await import('../reliability/reliabilityManager.js');
      need(!(await applySignal(signal, { by })).alreadyDone, 'this correction has already been dealt with');
      return 'Applied the correction. It is on trial until there is enough work to judge it.';
    },
  },
  undo_signal: {
    needs: ({ signal }) => rightsFor(signal, { undo: true }), about: whatever,
    async run({ signal }, { by }) {
      const { undoSignal } = await import('../reliability/reliabilityManager.js');
      await undoSignal(signal, { by });
      return 'Put back what the correction had changed.';
    },
  },
  check_compliance: {
    needs: 'loop.run', alone: true,
    async run() {
      const { startComplianceCheck } = await import('../bestpractices/complianceManager.js');
      return startComplianceCheck() ? 'Started a check of the good practices.' : 'A check of the good practices is already running.';
    },
  },
  scan_dependencies: {
    needs: 'loop.run', alone: true,
    async run() {
      const { startDependencyScan } = await import('../deploy/depScan.js');
      return startDependencyScan() ? 'Started a check of the libraries.' : 'A check of the libraries is already running.';
    },
  },
  join_lessons: {
    needs: 'context.write',
    async run() {
      const { joinDoubled } = await import('./knowledge.js');
      const { joined } = joinDoubled();
      need(joined, 'no lesson is said twice any more');
      return `Put together ${joined} lesson(s) that said the same thing.`;
    },
  },
  queue_integration: {
    needs: 'backlog.write', alone: true,
    async run() {
      const { integrationBacklog } = await import('../services/inventory.js');
      const { db } = await import('../db.js');
      const { addFeature } = await import('../db_iteration.js');
      const fresh = integrationBacklog(3).filter((s) => !db.prepare('SELECT 1 FROM features WHERE title = ?').get(s.title));
      for (const seed of fresh) addFeature({ ...seed, source: 'services-manager' });
      const n = fresh.length;
      return n ? `Queued ${n} integration fix(es) in the backlog.` : 'Those fixes were already in the backlog.';
    },
  },
  try_services: {
    needs: 'services.run', alone: true,
    async run() {
      const { tryContracts } = await import('../services/contracts.js');
      const r = await tryContracts();
      need(r.tried, r.reason);
      return `Tried ${r.tried} call(s) between the services: ${r.broken} without a good answer.`;
    },
  },
};

export const isAction = (a) => !!a && Object.hasOwn(ACTIONS, a.do);
/** What is asked of who follows it: `{ capability, admin }`, or null when anybody may. */
export function rightsOf(a) {
  const { needs } = ACTIONS[a.do];
  return typeof needs === 'function' ? needs(a) : needs && { capability: needs };
}
export const aboutOf = (a) => (isAction(a) ? ACTIONS[a.do].about?.(a) ?? null : null);
export function doneAlone(a) {
  const alone = isAction(a) && ACTIONS[a.do].alone;
  return typeof alone === 'function' ? alone(a) : !!alone;
}

/** @returns {Promise<string>} what was done, in one sentence */
export async function doAction(action, { by = 'operator' } = {}) {
  need(isAction(action), 'this advice has nothing that can be done for you');
  return ACTIONS[action.do].run(action, { by });
}

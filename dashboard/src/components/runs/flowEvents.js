import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { PHASES, phaseLabel } from './phases.js';
import { runStatus, startedBy } from './states.js';
import { nFiles, nProposals } from './words.js';

/**
 * How long each step of one run took, worked out from the events. The log keeps only the recent ones: a
 * step whose start is gone has no duration, because "0s" would be read as a fact.
 */
export function phaseTimings(events, runId) {
  if (runId == null) return [];
  const open = new Map();
  const done = new Map();
  for (const e of events) {
    if (e.type !== 'iteration.phase' || e.iterationId !== runId) continue;
    if (e.status === 'running') {
      open.set(e.phase, e.ts);
      continue;
    }
    done.set(e.phase, { ms: open.has(e.phase) ? e.ts - open.get(e.phase) : null, status: e.status, summary: e.summary, score: e.score });
    open.delete(e.phase);
  }
  return PHASES.map((p) => ({
    phase: p,
    ...(done.get(p) || (open.has(p) ? { ms: null, status: 'running' } : {})),
    live: open.has(p),
    startedAt: open.get(p) ?? null,
  })).filter((p) => p.status);
}

/**
 * The stored history and what arrived on the socket since, as one list. A stored event has the same id in
 * both; the others are told apart by what makes them unique, or the same tool call would show up twice.
 */
export function mergeFlowEvents(stored, live) {
  const seen = new Set();
  const out = [];
  for (const e of [...(stored || []), ...(live || [])]) {
    if (!e) continue;
    const key = e.id != null ? `id:${e.id}` : `${e.type}|${e.ts}|${e.iterationId ?? ''}|${e.tool ?? ''}|${e.path ?? ''}|${e.index ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out.sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

const facts = (...parts) => parts.filter(Boolean).join(' · ');
const nSteps = (n) => (n === 1 ? tr('1 step') : tr('{n} steps', { n }));

/** One event as one line of the timeline, or null when it says nothing a person needs. */
export function stage(e) {
  const id = e.iterationId;
  const agent = e.agentName || e.agentId;
  switch (e.type) {
    // The run.
    case 'iteration.started': return { icon: 'refresh', tint: 'sky', text: tr('Run #{id} started', { id }), sub: startedBy(e.trigger) };
    case 'iteration.phase':
      // The step table above already shows a step in progress. A result is said here, and a failure always.
      if (e.status === 'error') return { icon: 'x', tint: 'rose', text: tr('{step}: failed', { step: phaseLabel(e.phase) }), sub: e.summary };
      if (e.status === 'ok' && (e.summary || e.score != null)) {
        return {
          icon: 'check', tint: 'slate', sub: e.summary,
          text: e.score != null ? tr('{step}: done, score {n}', { step: phaseLabel(e.phase), n: e.score }) : tr('{step}: done', { step: phaseLabel(e.phase) }),
        };
      }
      return null;
    case 'iteration.finished': {
      const kept = e.status === 'committed';
      return { icon: kept ? 'check' : 'x', tint: kept ? 'emerald' : 'amber', text: tr('Run #{id}: {status}', { id, status: runStatus(e.status) }), sub: e.total != null ? tr('score {n}', { n: e.total }) : '' };
    }

    // The work itself. `implement` is the longest step, and its events are the only sign that it moves.
    case 'impl.task_started': return { icon: 'play', tint: 'violet', text: facts(tr('Task {n} of {m}', { n: e.index, m: e.total }), e.agent), sub: e.title };
    case 'impl.task_finished':
      return {
        icon: e.ok ? 'check' : 'x', tint: e.ok ? 'emerald' : 'rose', sub: e.reason || e.title,
        text: facts(e.index ? (e.ok ? tr('Task {n} landed', { n: e.index }) : tr('Task {n} did not land', { n: e.index })) : tr('A task was refused'), e.files > 0 && nFiles(e.files)),
      };
    case 'impl.repair_started': return { icon: 'restart', tint: 'amber', text: tr('{agent} is correcting its own work', { agent: e.agent }), sub: e.title };
    case 'impl.repair_finished': return { icon: e.files ? 'check' : 'x', tint: e.files ? 'emerald' : 'slate', text: e.files ? tr('{agent} corrected its work', { agent: e.agent }) : tr('{agent} changed nothing', { agent: e.agent }), sub: e.title };
    case 'impl.left_out': return { icon: 'x', tint: 'rose', text: tr('A task was left out, so that the others could go on'), sub: facts(e.title, say(e.reason), e.tests) };
    case 'impl.tool': return { icon: 'edit', tint: 'sky', text: e.tool, sub: e.path || e.taskTitle, fold: `tool:${e.taskTitle}` };

    case 'impl.asked': return { icon: 'chat', tint: 'sky', text: tr('{from} asks {to}', { from: e.from, to: e.to }), sub: e.question };
    case 'impl.answered': return { icon: 'chat', tint: 'emerald', text: tr('{to} answers {from}', { from: e.from, to: e.to }), sub: e.answer };
    case 'review.specialist': return { icon: 'search', tint: e.error ? 'amber' : e.points ? 'rose' : 'emerald', text: e.error ? tr('{name} could not read the change', { name: e.agentName }) : e.points ? tr('{name} read the change: things wrong {n}', { name: e.agentName, n: e.points }) : tr('{name} read the change and saw nothing wrong', { name: e.agentName }), sub: e.error ? say(e.error) : e.worst };
    case 'plan.specialist': return { icon: 'search', tint: e.error ? 'amber' : e.points ? 'sky' : 'emerald', text: e.error ? tr('{name} could not read the plan', { name: e.agentName }) : e.points ? tr('{name} read the plan: remarks {n}', { name: e.agentName, n: e.points }) : tr('{name} read the plan and had nothing to add', { name: e.agentName }), sub: e.error ? say(e.error) : e.worst };
    case 'backlog.handed_over': return { icon: 'list', tint: 'sky', text: tr('{from} leaves work for {to}', { from: e.from, to: e.to }), sub: e.title };
    case 'research.asked': return { icon: 'chat', tint: 'sky', text: tr('{from} leaves a question for who looks online', { from: e.by }), sub: e.question };
    case 'research.done': return { icon: e.state === 'done' ? 'check' : 'x', tint: e.state === 'done' ? 'emerald' : 'amber', text: e.state === 'done' ? tr('{name} found the answer online', { name: e.agentName }) : tr('Nobody found the answer online'), sub: e.question };
    case 'search.unreadable': return { icon: 'alert', tint: 'amber', text: tr('{engine} could not be read', { engine: e.engine }), sub: say(e.why) };

    case 'survey.started': return { icon: 'target', tint: 'sky', text: tr('Reading the code to find what to improve') };
    case 'survey.finished': return { icon: 'target', tint: 'emerald', text: tr('Survey finished: {n} added to the backlog', { n: e.added ?? 0 }), sub: e.rejected ? tr('{n} discarded', { n: e.rejected }) : '' };
    case 'research.finished': return { icon: 'search', tint: 'sky', text: facts(tr('Research finished'), nProposals(e.proposals ?? 0)), sub: e.blind ? tr('No search engine could be read, so nothing from the web is in here') : facts((e.topics || []).join(', '), e.news > 0 && (e.news === 1 ? tr('news from 1 library') : tr('news from {n} libraries', { n: e.news }))) };
    case 'workbench.check': return { icon: e.ok ? 'check' : 'x', tint: e.ok ? 'emerald' : 'rose', text: tr('Boot check: {name}', { name: e.name }), sub: e.reason || e.detail || (e.ok ? tr('it answers') : tr('it does not answer')) };
    case 'workbench.healing': return { icon: 'health', tint: 'amber', text: tr('Repairing the test environment'), sub: e.reason };
    case 'workbench.healed': return { icon: 'health', tint: 'emerald', text: tr('Test environment repaired'), sub: e.detail };

    // The agents that only propose.
    case 'orchestrator.tick': return e.skipped ? null : { icon: 'compass', tint: 'sky', text: tr('Next to work: {agent}', { agent }), sub: e.ranking?.join(' ') };
    case 'agent.started': return { icon: 'play', tint: 'emerald', text: tr('{agent} started', { agent }), sub: e.resumed ? tr('It takes up its work again after step {n}', { n: e.resumed }) : e.instruction || startedBy(e.trigger) };
    case 'agent.plan': return { icon: 'plan', tint: 'violet', text: tr('{agent} made a plan', { agent }), sub: e.title };
    case 'agent.proposal_drafted': return { icon: 'edit', tint: 'sky', text: tr('{agent} is writing a proposal', { agent }), sub: e.path };
    case 'agent.critique': return { icon: 'scale', tint: 'amber', text: tr('{agent} is looking for mistakes in its own draft', { agent }) };
    case 'agent.error': return { icon: 'alert', tint: 'rose', text: tr('{agent} stopped with an error', { agent }), sub: e.error };
    case 'agent.tool_call': return { icon: 'edit', tint: 'sky', text: e.tool, sub: e.args?.path || e.args?.title || e.args?.query, fold: `agent-tool:${e.agentId}:${e.tool}` };
    case 'agent.finished': return { icon: 'stop', tint: e.status === 'error' ? 'rose' : 'slate', text: tr('{agent} finished', { agent }), sub: facts(e.proposals != null && nProposals(e.proposals), e.steps != null && nSteps(e.steps)) };
    case 'verify.started': return e.inline ? { icon: 'sliders', tint: 'slate', text: tr('{agent} is checking its own work', { agent }), sub: (e.paths || []).join(', ') } : null;
    case 'verify.finished':
      if (!e.inline) return null;
      return { icon: e.ok ? 'check' : 'x', tint: e.ok ? 'emerald' : 'rose', text: e.ok ? tr('{agent} checked its work: it passes', { agent }) : tr('{agent} checked its work: it does not pass', { agent }), sub: e.failed };
    case 'proposal.created': return { icon: 'proposal', tint: 'sky', text: tr('New proposal #{id}', { id: e.proposalId }), sub: e.title };
    case 'proposal.applied': return { icon: 'up', tint: 'emerald', text: tr('Proposal #{id} landed', { id: e.proposalId }), sub: e.ref };
    case 'proposal.rejected': return { icon: 'x', tint: 'amber', text: tr('Proposal #{id} rejected', { id: e.proposalId }), sub: e.note || e.title };
    case 'manager.message': return e.kind === 'decision' ? { icon: 'compass', tint: 'sky', text: `${e.from}: ${e.title || e.kind}` } : null;
    case 'reliability.applied': return { icon: 'health', tint: 'emerald', text: tr('A reliability fix was applied'), sub: e.title };

    // The loop standing still. "Nothing happens" and "something keeps it from happening" look the same.
    case 'control.tick':
      if (e.skipped === 'not_leader') return { icon: 'pause', tint: 'amber', text: tr('Standing by'), sub: tr('Another process is running the loop ({who})', { who: e.leader || '?' }) };
      if (e.skipped === 'daily_cap') return { icon: 'pause', tint: 'slate', text: tr('The daily limit is reached'), sub: tr('{today} of {max} runs today', { today: e.todayCount, max: e.maxPerDay }) };
      if (e.skipped === 'budget') return { icon: 'pause', tint: 'amber', text: tr('The limit on spending is reached') };
      if (e.skipped === 'model') return { icon: 'pause', tint: 'amber', text: tr('The company has not approved the model in use') };
      if (e.salvaging) return { icon: 'restart', tint: 'sky', text: tr('Picking up run #{id} again', { id: e.salvaging }), sub: facts(tr('attempt {n}', { n: e.attempt }), tr('Work already done, kept for the restart: {files}', { files: nFiles(e.filesChanged) })) };
      return null;
    case 'control.stuck': return { icon: 'alert', tint: 'rose', text: tr('A run does not end'), sub: e.restarting ? tr('ISL starts again by itself') : '' };
    case 'control.loop': return e.running ? { icon: 'play', tint: 'emerald', text: tr('The loop started') } : { icon: 'stop', tint: 'slate', text: tr('The loop stopped') };
    default: return null;
  }
}

/**
 * Folds neighbours of the same kind into one line with a count. A task makes dozens of file operations:
 * one line each pushes everything else away, and none at all looks like a stalled page. The input is
 * oldest first; the group carries the time of its last member.
 */
export function fold(steps) {
  const out = [];
  for (const step of steps) {
    const last = out.at(-1);
    if (step.s.fold && last?.s.fold === step.s.fold) out[out.length - 1] = { e: step.e, s: { ...last.s, sub: step.s.sub || last.s.sub }, count: last.count + 1 };
    else out.push({ ...step, count: 1 });
  }
  return out;
}

export const timeline = (events, max = 300) => fold(events.map((e) => ({ e, s: stage(e) })).filter((x) => x.s)).slice(-max).reverse();

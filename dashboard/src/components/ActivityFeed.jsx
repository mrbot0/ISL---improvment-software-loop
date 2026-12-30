import { useState } from 'react';
import { Ago } from './ui.jsx';
import Icon from './Icon.jsx';
import { Panel } from './metrics/parts.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const ok = 'text-good', bad = 'text-bad', wait = 'text-warn', plain = 'text-slate-500', news = 'text-info';

/** How a run ended, as a sentence. */
function ended(e) {
  const id = e.iterationId;
  switch (e.status) {
    case 'committed':
    case 'promoted': return ['check', ok, e.total == null ? tr('Run #{id} kept its changes', { id }) : tr('Run #{id} kept its changes, with a score of {score}', { id, score: e.total })];
    case 'rolled_back': return ['undo', wait, tr('The changes of run #{id} were undone', { id })];
    case 'empty': return ['circle', plain, tr('Run #{id} found nothing to change', { id })];
    case 'interrupted': return ['stop', plain, tr('Run #{id} was interrupted', { id })];
    default: return ['x', bad, tr('Run #{id} ended with an error', { id }), e.error];
  }
}

/** The loop says why it stands still. The checks that find nothing to say are left out. */
function tick(e) {
  if (e.skipped === 'daily_cap') return ['clock', wait, tr('The runs allowed for today are finished')];
  if (e.skipped === 'budget') return ['clock', wait, tr('The limit on spending is reached')];
  if (e.skipped === 'model') return ['clock', wait, tr('The company has not approved the model in use')];
  if (e.salvaging) return ['restart', news, tr('Run #{id} starts again from where it stopped', { id: e.salvaging })];
  return null;
}

/**
 * The events worth telling, and how. `[icon, colour, sentence, detail]`, or nothing.
 *
 * What a person wants here is what happened to the work. The single steps of an agent, which are most of
 * the events, are on the live page: listing them here buried the end of a run under its tool calls.
 */
const TELL = {
  'iteration.started': (e) => ['play', news, tr('Run #{id} started', { id: e.iterationId })],
  'iteration.finished': ended,
  'impl.task_finished': (e) => (e.ok ? ['check', plain, tr('Task done: {title}', { title: e.title })] : ['x', wait, tr('Task not done: {title}', { title: e.title }), e.reason]),
  'impl.left_out': (e) => ['x', wait, tr('Left out, so that the others could go on: {title}', { title: e.title }), e.reason],
  'bench.finished': (e) => (e.error
    ? ['alert', wait, tr('The exercises for the models stopped'), say(e.error)]
    : ['chart', plain, e.stopped ? tr('The exercises for the models were stopped') : tr('The models finished the exercises'), (e.models || []).join(', ')]),
  'impl.duel': (e) => ['scale', plain, tr('Two models did "{title}": the one of {model} was kept', { title: e.title, model: e.kept }), say(e.why)],
  'control.stuck': () => ['alert', bad, tr('A run does not end')],
  'control.restart_all_done': (e) => ['restart', e.how?.committed?.length === e.count ? ok : plain, tr('Runs started again: {n}, of which landed: {m}', { n: e.count, m: e.how?.committed?.length ?? 0 })],
  'control.loop': (e) => (e.running ? ['play', ok, tr('The loop was started')] : ['stop', plain, tr('The loop was stopped')]),
  'control.tick': tick,
  'proposal.created': (e) => ['proposal', news, tr('New proposal: {title}', { title: e.title }), e.path],
  'proposal.approved': (e) => ['check', ok, tr('Proposal approved: {title}', { title: e.title ?? `#${e.proposalId}` })],
  'proposal.rejected': (e) => ['x', plain, tr('Proposal refused: {title}', { title: e.title ?? `#${e.proposalId}` }), e.note],
  'proposal.applied': (e) => ['up', ok, tr('Proposal applied: {title}', { title: e.title ?? `#${e.proposalId}` }), e.ref],
  'proposal.apply_failed': (e) => ['x', bad, tr('Proposal #{id} could not be applied', { id: e.proposalId }), e.error],
  'review.decided': (e) => (e.status === 'approved' ? ['check', ok, tr('A change was approved')]
    : e.status === 'pending' ? ['check', plain, tr('A change was approved, and waits for more people')]
      : ['x', plain, tr('A change was refused')]),
  'review.assigned': () => ['user', plain, tr('A change has a person who must decide on it')],
  'deploy.promoted': (e) => ['rocket', ok, e.count === 1 ? tr('1 commit released on {branch}', { branch: e.branch }) : tr('{n} commits released on {branch}', { n: e.count, branch: e.branch })],
  'deploy.change_request': (e) => ({
    asked: ['proposal', plain, tr('Change request {number} opened in ServiceNow', { number: e.number })], approved: ['check', ok, tr('Change request {number} approved', { number: e.number })],
    refused: ['x', bad, tr('Change request {number} was sent back or cancelled', { number: e.number })], closed: ['check', plain, tr('Change request {number} closed', { number: e.number })],
  })[e.state] ?? null,
  'agent.started': (e) => ['play', plain, tr('{name} started', { name: e.agentName ?? e.agentId }), e.instruction],
  'agent.finished': (e) => (e.status === 'error' ? ['x', bad, tr('{name} stopped with an error', { name: e.agentName ?? e.agentId }), e.summary] : ['check', plain, tr('{name} finished', { name: e.agentName ?? e.agentId }), e.summary]),
  'agent.error': (e) => (e.agentId ? ['x', bad, tr('{name} stopped with an error', { name: e.agentId }), e.error] : ['x', bad, tr('An agent stopped with an error'), e.error]),
  'survey.finished': (e) => (e.added > 0 ? ['search', news, e.added === 1 ? tr('1 task added to the backlog') : tr('{n} tasks added to the backlog', { n: e.added })] : null),
  'research.finished': (e) => (e.proposals > 0 ? ['bulb', news, e.proposals === 1 ? tr('1 new idea from the research') : tr('{n} new ideas from the research', { n: e.proposals })] : null),
  'research.asked': (e) => ['chat', plain, tr('{from} left a question for who looks online', { from: e.by }), e.question],
  'research.done': (e) => (e.state === 'done' ? ['check', ok, tr('{name} found the answer online', { name: e.agentName }), e.question] : e.state === 'stopped' ? null : ['search', wait, tr('Nobody found the answer online'), e.question]),
  'backlog.handed_over': (e) => ['list', news, tr('{from} left work for {to}', { from: e.from, to: e.to }), e.title],
  'search.unreadable': (e) => ['alert', wait, tr('{engine} could not be read', { engine: e.engine }), e.why],
  'models.assigned': (e) => ['model', plain, e.model ? tr('{agent} now works with {model}', { agent: e.agent, model: e.model }) : tr('{agent} is back on the model set in Settings', { agent: e.agent }), e.reason],
  'context.pages': (e) => (e.read > 0 ? ['book', plain, e.read === 1 ? tr('1 page of the company was read') : tr('{n} pages of the company were read', { n: e.read })] : null),
  'context.built': () => ['book', plain, tr('The context of the project was rebuilt')],
  'config.changed': (e) => ['sliders', plain, e.what === 'rules' ? tr('A rule of the project was changed') : tr('A setting was changed'), typeof e.note === 'string' ? e.note : null],
};

/** What happened lately, newest first. */
export default function ActivityFeed({ events = [], short = 5 }) {
  const [all, setAll] = useState(false);
  const rows = [];
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i];
    const said = TELL[e.type]?.(e);
    if (said) rows.push({ key: e.id ?? `${e.type}-${e.ts}-${i}`, ts: e.ts, said });
  }
  const shown = all ? rows : rows.slice(0, short);

  return (
    <Panel title={tr('What happened lately')} level={2}>
      {!rows.length ? <p className="text-body text-slate-500">{tr('Nothing yet. Runs, tasks and decisions show up here as they happen.')}</p> : (
        <ul className={`space-y-2 ${all ? 'max-h-[60vh] overflow-y-auto' : ''}`}>
          {shown.map(({ key, ts, said: [icon, colour, sentence, detail] }) => (
            <li key={key} className="flex gap-3 text-body leading-relaxed">
              <span className={`mt-0.5 shrink-0 ${colour}`}><Icon name={icon} /></span>
              <div className="min-w-0 flex-1">
                <span className="break-words text-slate-300">{sentence}</span>
                {detail && <div className="truncate text-note text-slate-500" title={say(String(detail))}>{say(String(detail))}</div>}
              </div>
              <time className="shrink-0 text-note text-slate-500" dateTime={ts ? new Date(ts).toISOString() : undefined}><Ago ts={ts} /></time>
            </li>
          ))}
        </ul>
      )}
      {rows.length > short && <button type="button" className="btn-ghost mt-3" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? tr('Show less') : tr('Show all ({n})', { n: rows.length })}</button>}
    </Panel>
  );
}

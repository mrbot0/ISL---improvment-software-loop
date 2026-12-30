import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { AgentState } from '../AgentCard.jsx';
import AlsoHere from '../AlsoHere.jsx';
import { HistoryList } from '../ChangeHistory.jsx';
import { Thread } from '../Comments.jsx';
import CopyLink from '../CopyLink.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Ago, filled } from '../ui.jsx';
import AgentSkills from './AgentSkills.jsx';
import ModelChoice from './ModelChoice.jsx';
import { decidedBy, whyModel } from './modelWords.js';
import Conversation from '../runs/Conversation.jsx';
import Instructions from './Instructions.jsx';
import Overlay from './Overlay.jsx';
import ScopeEditor from './ScopeEditor.jsx';
import Sureness from './Sureness.jsx';
import Switch from './Switch.jsx';
import WhatItReads from './WhatItReads.jsx';
import { TRADES, fromPlugin, metaOf, tradeOf } from './trades.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const RUN_STATUS = { running: 'in progress', done: 'finished', error: 'failed' };

/** Everything about one agent, and everything that can be done to it, next to the list it came from. */
export default function AgentPanel({ steps, agent, isRunning, isQueued, thought, runs, stats, onClose, onRun, onUpdate, onDuplicate, onRemove, onRemoveAll, toast }) {
  const assignments = useResource('model-assignments', api.modelAssignments, { interval: SAFETY_NET_MS });
  const decisions = useResource('decisions', () => api.decisions(), { interval: SAFETY_NET_MS });
  const row = assignments.data?.agents.find((a) => a.agent === agent.id);
  const [reading, setReading] = useState(null); // the run whose conversation is open
  const meta = metaOf(agent);
  const trade = tradeOf(agent);
  const from = fromPlugin(agent);

  return (
    <Overlay side wide={!!reading} label={agent.name} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <span className={`mt-0.5 ${meta.tint}`}><Icon name={meta.icon} size="big" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lead font-semibold text-white">{agent.name}</h2>
          {row && <p className="text-body text-slate-500">{tr('Looked after by {manager}', { manager: row.manager })}</p>}
          <AlsoHere about={`agent:${agent.id}`} />
        </div>
        <button type="button" className="btn-ghost h-7 shrink-0 px-1.5" onClick={onDuplicate} aria-label={tr('Duplicate')} title={tr('Duplicate: a new agent that starts from this one')}><Icon name="copy" /></button>
        <CopyLink to={`fleet?agent=${encodeURIComponent(agent.id)}`} />
        {steps}
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>

      {reading ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <button type="button" className="btn-ghost" onClick={() => setReading(null)}><Icon name="chevron-right" className="rotate-180" /> {tr('Back to the agent')}</button>
          <Conversation run={reading} />
        </div>
      ) : (
      <div className="min-h-0 flex-1 divide-y divide-ink-800 overflow-y-auto">
        <section className="space-y-3 px-5 py-4">
          <p className="text-body leading-relaxed text-slate-300">{say(agent.description)}</p>
          {trade !== 'writes' && <p className="text-body leading-relaxed text-slate-400"><span className="text-cat-1">{tr(TRADES[trade].one)}.</span> {tr(TRADES[trade].says)}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary" onClick={() => onRun()} disabled={isRunning || isQueued || !agent.enabled}><Icon name="play" /> {tr('Run now')}</button>
            <span className="flex items-center gap-2 text-body text-slate-400">
              <Switch checked={agent.enabled} onChange={(enabled) => onUpdate({ enabled })} label={tr('Takes part in the work')} />
              {agent.enabled ? tr('Takes part in the work') : tr('Does not take part in the work')}
            </span>
            {(isRunning || isQueued) && <AgentState agent={agent} isRunning={isRunning} isQueued={isQueued} />}
          </div>
          <OneOff agent={agent} disabled={isRunning || isQueued || !agent.enabled} onRun={onRun} />
        </section>

        <Part title={tr('Model')}>
          <Resource {...assignments} rows={2}>
            {(d) => (row ? <ModelPart row={row} models={d.models} trade={trade} toast={toast} /> : <Quiet>{tr('This agent always uses the model set in Settings.')}</Quiet>)}
          </Resource>
        </Part>

        {trade === 'writes' && (
          <Part title={tr('How its changes went')}>
            <Resource {...decisions} rows={2}>
              {(d) => <Results agent={agent.id} network={d} stats={stats} />}
            </Resource>
            <Sureness agentId={agent.id} />
          </Part>
        )}
        {trade === 'reviews' && (
          <Part title={tr('Changes it read')}>
            <Quiet>{agent.custom.called ? filled(tr('It was called on {times} changes and found {points} things wrong. The last time: {when}.'), { ...agent.custom.called, when: <Ago ts={agent.custom.called.at} /> }) : tr('No change was about what it knows yet.')}</Quiet>
          </Part>
        )}

        {trade === 'advises' && (
          <Part title={tr('Plans it read')}>
            <Quiet>{agent.custom.called ? filled(tr('It was called on {times} plans and made {points} remarks. The last time: {when}.'), { ...agent.custom.called, when: <Ago ts={agent.custom.called.at} /> }) : tr('No plan was about what it knows yet.')}</Quiet>
          </Part>
        )}

        {trade === 'researches' && (
          <Part title={tr('Questions it answered')}>
            <Quiet>{agent.custom.called ? filled(tr('It looked for the answer to {times} questions and brought back {points} things, each with its page. The last time: {when}.'), { ...agent.custom.called, when: <Ago ts={agent.custom.called.at} /> }) : tr('Nobody has asked it anything yet.')}</Quiet>
          </Part>
        )}

        <Part title={tr('Last runs')}>
          {isRunning && thought && <p className="border-l-2 border-good pl-2 text-body italic leading-relaxed text-slate-400">{thought}</p>}
          {!runs.length && <Quiet>{tr('No recent run of its own. Its work inside the improvement cycle is counted above.')}</Quiet>}
          <ul className="space-y-3">{runs.slice(0, 6).map((r) => <RunLine key={r.id} run={r} onRead={() => setReading(r.id)} />)}</ul>
        </Part>

        <Part title={tr('Skills it can open')}>
          <AgentSkills agent={agent} toast={toast} />
        </Part>

        <Part title={trade === 'writes' ? tr('Objective and files') : tr('Objective')}>
          <ScopeEditor agent={agent} onSave={(patch) => onUpdate(patch, tr('Saved'))} />
        </Part>

        <Part title={tr('Instructions')}>
          <Instructions agent={agent} onUpdate={onUpdate} toast={toast} />
          <WhatItReads agent={agent} />
        </Part>

        <Part title={tr('What was changed')}><HistoryList about={`agent:${agent.id}`} /></Part>
        <Part title={tr('Comments')}><Thread about={`agent:${agent.id}`} /></Part>
        {onRemove && (
          <Part title={agent.custom?.plugin ? tr('Where it comes from') : tr('This agent was added here')}>
            {agent.custom?.plugin?.ours && <Quiet>{tr('It was written for ISL, and comes with it.')}</Quiet>}
            {from && <Quiet>{from.version ? tr('It comes from {name}, version {n}.', { name: from.title, n: from.version }) : tr('It comes from {name}.', { name: from.title })}</Quiet>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost text-bad" onClick={onRemove}><Icon name="trash" /> {tr('Delete it')}</button>
              {from && onRemoveAll && <button type="button" className="btn-ghost text-bad" onClick={() => onRemoveAll(from)}><Icon name="trash" /> {tr('Delete all the agents of {name}', { name: from.title })}</button>}
            </div>
          </Part>
        )}
      </div>
      )}
    </Overlay>
  );
}

function OneOff({ agent, disabled, onRun }) {
  const [text, setText] = useState('');
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onRun(text.trim())) setText('');
      }}
    >
      <label className="block">
        <span className="mb-1 block text-body text-slate-400">{tr('Ask it for one thing, just this once')}</span>
        <span className="flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('For example: look only at the sign-in form')} className="input py-1.5 text-body" />
          <button type="submit" className="btn-ghost shrink-0" disabled={disabled || !text.trim()} aria-label={tr('Run {name} with this request', { name: agent.name })}>{tr('Send')}</button>
        </span>
      </label>
    </form>
  );
}

function ModelPart({ row, models, trade, toast }) {
  return (
    <>
      <p className="text-body leading-relaxed text-slate-400">
        <span className="break-all font-mono text-slate-200">{row.model}</span> · <span className="text-slate-300">{decidedBy(row)}</span> · {whyModel(row)}
      </p>
      {row.unavailable && <p className="text-body text-warn">{tr('None of the models it may use is installed now: the work it gets fails.')}</p>}
      {row.pinUnavailable && <p className="text-body text-warn">{tr('{pinned} is not installed any more: using {model}', { pinned: row.pinned, model: row.model })}</p>}
      <ModelChoice rows={[row]} models={models} trades={[trade]} toast={toast} />
      {row.record.some((r) => r.decided) && (
        <ul className="space-y-2" aria-label={tr('Results by model')}>
          {row.record.filter((r) => r.decided).map((r) => <Bar key={r.model} label={r.model} mono landed={r.landed} total={r.decided} />)}
        </ul>
      )}
    </>
  );
}

function Results({ agent, network, stats }) {
  const all = network.agents.find((a) => a.agent === agent);
  const areas = network.cells.filter((c) => c.agent === agent && c.attempts).sort((a, b) => b.attempts - a.attempts);
  return (
    <>
      {all?.attempts ? (
        <ul className="space-y-2">
          <Bar label={tr('Everywhere')} landed={all.landed} total={all.attempts} />
          {areas.map((c) => <Bar key={c.area} label={c.area} landed={c.landed} total={c.attempts} />)}
        </ul>
      ) : <Quiet>{tr('It has not worked on any change yet.')}</Quiet>}
      {stats?.proposals > 0 && (
        <p className="text-body text-slate-500">{tr('Proposals written on its own: {n}. Applied {applied}, rejected {rejected}, to review {pending}.', { n: stats.proposals, applied: stats.applied, rejected: stats.rejected, pending: stats.pending })}</p>
      )}
    </>
  );
}

function Bar({ label, landed, total, mono }) {
  const rate = landed / total;
  // Under three attempts the share says nothing, so it gets no colour.
  const tone = total < 3 ? 'bg-slate-600' : rate >= 0.6 ? 'bg-good' : rate >= 0.35 ? 'bg-warn' : 'bg-bad';
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_5rem_7.5rem] items-center gap-3 text-body">
      <span className={`truncate text-slate-300 ${mono ? 'font-mono text-note' : ''}`}>{label}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-ink-800" aria-hidden="true"><span className={`block h-full ${tone}`} style={{ width: `${Math.round(rate * 100)}%` }} /></span>
      <span className="text-right tabular-nums text-slate-400">{tr('{n} of {m} landed', { n: landed, m: total })}</span>
    </li>
  );
}

const RunLine = ({ run, onRead }) => (
  <li className="text-body leading-relaxed">
    <span className="flex flex-wrap items-baseline gap-x-2 text-slate-500">
      <span className={run.status === 'error' ? 'text-bad' : 'text-slate-300'}>{tr(RUN_STATUS[run.status] || run.status)}</span>
      <span><Ago ts={run.startedAt} /></span>
      <button type="button" className="text-info underline-offset-2 hover:underline" onClick={onRead} aria-label={tr('Read how run {id} went', { id: run.id })}>{tr('Read how it went')}</button>
    </span>
    {(run.error || run.summary) && <span className="line-clamp-3 break-words text-slate-400">{say(run.error || run.summary)}</span>}
  </li>
);

const Quiet = ({ children }) => <p className="text-body leading-relaxed text-slate-500">{children}</p>;
const Part = ({ title, children }) => (
  <section className="space-y-3 px-5 py-4">
    <h3 className="text-body font-medium text-slate-200">{title}</h3>
    {children}
  </section>
);

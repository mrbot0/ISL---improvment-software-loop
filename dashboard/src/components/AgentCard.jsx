import { Spinner, ago } from './ui.jsx';
import Icon from './Icon.jsx';
import Switch from './fleet/Switch.jsx';
import { TRADES, fromPlugin, metaOf, tradeOf } from './fleet/trades.js';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

/**
 * One agent at a glance: what it is for, whether it is working, the model it has and how its changes went.
 * The whole card opens its details; the switch and the button sit above that.
 */
export default function AgentCard({ agent, isRunning, isQueued, liveThought, model, record, toReview = 0, lastRun, onOpen, onRun, onToggle }) {
  const meta = metaOf(agent);
  const trade = tradeOf(agent);
  const from = fromPlugin(agent);
  const called = agent.custom?.called?.times;

  return (
    <article className={`card relative flex flex-col p-4 ${isRunning ? 'border-emerald-700/60' : ''}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-ink-800 ${meta.tint} ${isRunning ? 'animate-pulseRing' : ''}`}><Icon name={meta.icon} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[13px] font-medium text-slate-200">
            <button type="button" aria-haspopup="dialog" onClick={onOpen} className="text-left after:absolute after:inset-0 after:rounded-xl hover:text-white">{agent.name}</button>
          </h3>
          <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-slate-500">{say(agent.description)}</p>
          {(trade !== 'writes' || from) && (
            <p className="mt-1 text-[11px] text-slate-500">
              {trade !== 'writes' && <span className="text-indigo-300">{tr(TRADES[trade].one)}</span>}{trade !== 'writes' && from && ' · '}{from?.title}
            </p>
          )}
        </div>
        <span className="relative z-10 flex"><Switch checked={agent.enabled} onChange={onToggle} label={agent.enabled ? tr('Turn off {name}', { name: agent.name }) : tr('Turn on {name}', { name: agent.name })} /></span>
      </div>

      {isRunning && liveThought && <p className="mt-3 line-clamp-2 border-l-2 border-emerald-700/60 pl-2 text-[11px] italic leading-relaxed text-slate-400">{liveThought}</p>}

      <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px]">
        <Fact label={tr('Model')} value={model} mono />
        <Fact label={tr('Changes')} value={record?.attempts ? tr('{n} of {m} landed', { n: record.landed, m: record.attempts }) : null} />
        <Fact label={trade === 'advises' ? tr('Plans read') : trade === 'researches' ? tr('Questions answered') : trade === 'merges' ? tr('Pull requests moved') : tr('Changes read')} value={called || null} />
        <Fact label={tr('Last run')} value={lastRun ? ago(lastRun.startedAt) : null} />
      </dl>

      <div className="mt-auto flex flex-wrap items-center gap-2 whitespace-nowrap pt-3">
        <button type="button" className="btn-ghost relative z-10" onClick={onRun} disabled={isRunning || isQueued || !agent.enabled} aria-label={tr('Run {name} now', { name: agent.name })}>
          <Icon name="play" /> {tr('Run now')}
        </button>
        <AgentState agent={agent} isRunning={isRunning} isQueued={isQueued} />
        {toReview > 0 && <span className="ml-auto text-[11px] text-amber-300">{toReview === 1 ? tr('1 proposal to review') : tr('{n} proposals to review', { n: toReview })}</span>}
      </div>
    </article>
  );
}

export function AgentState({ agent, isRunning, isQueued }) {
  if (isRunning) return <span className="flex items-center gap-1.5 text-[11px] text-emerald-300"><Spinner /> {tr('working now')}</span>;
  if (isQueued) return <span className="text-[11px] text-sky-300">{tr('in the queue')}</span>;
  if (!agent.enabled) return <span className="text-[11px] text-slate-500">{tr('switched off')}</span>;
  return null;
}

const Fact = ({ label, value, mono }) => (value == null ? null : (
  <div className="flex min-w-0 gap-1.5">
    <dt className="text-slate-500">{label}</dt>
    <dd className={`truncate text-slate-300 ${mono ? 'font-mono' : 'tabular-nums'}`}>{value}</dd>
  </div>
));

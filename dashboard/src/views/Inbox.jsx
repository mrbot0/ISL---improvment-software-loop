import { useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import { dueWords } from '../components/runs/dueWords.js';
import { PageHeader, ago } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const KINDS = {
  model: { icon: 'model', label: 'Models' },
  release: { icon: 'rocket', label: 'Release' },
  budget: { icon: 'cost', label: 'Budget' },
  review: { icon: 'square-check', label: 'Review' },
  question: { icon: 'chat', label: 'Question' },
  manager: { icon: 'managers', label: 'Manager' },
  run: { icon: 'runs', label: 'Failed run' },
  anomaly: { icon: 'alert', label: 'Anomaly' },
  unreleased: { icon: 'up', label: 'Not released' },
};

const LEVELS = {
  urgent: { label: 'urgent', pill: 'bg-rose-500/15 text-rose-300' },
  soon: { label: 'soon', pill: 'bg-amber-500/15 text-amber-300' },
  whenever: { label: 'when you can', pill: 'bg-slate-500/15 text-slate-300' },
};

/**
 * What is waiting for a person, wherever in ISL it is waiting.
 *
 * A question can be answered here, because answering is one line of text. Everything else opens the page
 * where the decision has its evidence next to it: approving a change from a list, without its diff, would
 * be a rubber stamp.
 */
export default function Inbox({ toast, user, onNavigate }) {
  const res = useResource('inbox', api.inbox, { interval: SAFETY_NET_MS });
  const [kind, setKind] = useFilter('kind', 'all');
  const items = res.data?.items || [];
  const present = Object.keys(KINDS).filter((k) => items.some((i) => i.kind === k));
  // The chosen kind can empty while it is on screen; falling back beats showing an empty list.
  const chosen = present.includes(kind) ? kind : 'all';
  const shown = chosen === 'all' ? items : items.filter((i) => i.kind === chosen);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <PageHeader title={tr('Needs you')} subtitle={tr('Everything that needs a person, in one place. Sorted by urgency.')} />

      {res.data?.unavailable?.length > 0 && (
        <p role="alert" className="rounded-lg border border-amber-900/50 bg-amber-950/30 px-3 py-2 text-[12px] text-amber-300">
          {tr('This list is incomplete. Could not read: {what}.', { what: res.data.unavailable.join(', ') })}
        </p>
      )}

      {present.length > 1 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr('Filter')}>
          {['all', ...present].map((k) => (
            <button key={k} type="button" aria-pressed={chosen === k} onClick={() => setKind(k)} className={`rounded-lg px-2.5 py-1 text-[12px] transition-colors ${chosen === k ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'}`}>
              {k === 'all' ? tr('All') : tr(KINDS[k].label)} <span className="tabular-nums text-slate-500">{k === 'all' ? items.length : items.filter((i) => i.kind === k).length}</span>
            </button>
          ))}
        </div>
      )}

      <Resource
        {...res}
        isEmpty={(d) => !d?.items?.length}
        emptyIcon="check"
        emptyTitle={tr('Nothing is waiting for you')}
        emptyHint={tr('The fleet can go on by itself. New requests show up here as they arrive.')}
        rows={4}
      >
        {() => (
          <ul className="card divide-y divide-ink-800">
            {shown.map((item) => <Entry key={item.id} item={item} user={user} toast={toast} onNavigate={onNavigate} onAnswered={res.refetch} />)}
          </ul>
        )}
      </Resource>
    </div>
  );
}

function Entry({ item, user, toast, onNavigate, onAnswered }) {
  const kind = KINDS[item.kind] || { icon: 'info', label: item.kind };
  const level = LEVELS[item.level];
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const title = item.key ? tr(item.key, item.vars) : say(item.title);

  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.answerQuestion(item.id.split(':')[1], answer.trim());
      toast?.(tr('Answer saved: the fleet reads it from the next run'), { type: 'success' });
      onAnswered();
    } catch (err) {
      toast?.(err.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-wrap items-start gap-3 px-4 py-3 sm:flex-nowrap">
      <span className="mt-0.5 text-slate-500"><Icon name={kind.icon} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          <span className={`pill ${level.pill}`}>{tr(level.label)}</span>
          <span>{tr(kind.label)}</span>
          {item.at && <span>{ago(item.at)}</span>}
          {item.forUser && <span className={item.forUser === user?.id ? 'text-sky-300' : ''}>{item.forUser === user?.id ? tr('for you') : tr('for {name}', { name: item.forName })}{item.dueAt && `, ${dueWords(item.dueAt)}`}</span>}
        </div>
        <h3 className="mt-1 break-words text-[13px] font-medium text-slate-200">{title}</h3>
        {item.detail && <p className="mt-0.5 break-words text-[12px] leading-relaxed text-slate-400">{say(item.detail)}</p>}
        {item.kind === 'question' && (
          <form onSubmit={send} className="mt-2 flex gap-2">
            <input className="input flex-1" aria-label={`${tr('Your answer')}: ${title}`} placeholder={tr('Your answer')} value={answer} onChange={(e) => setAnswer(e.target.value)} />
            <button type="submit" className="btn-primary" disabled={busy || !answer.trim()}>{tr('Save')}</button>
          </form>
        )}
      </div>
      <button type="button" className="btn-ghost shrink-0" onClick={() => onNavigate(item.to)} aria-label={`${tr('Open')}: ${title}`}>{tr('Open')} <Icon name="chevron-right" /></button>
    </li>
  );
}

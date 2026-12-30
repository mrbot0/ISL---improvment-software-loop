import { useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { copyLink } from '../components/CopyLink.jsx';
import Icon from '../components/Icon.jsx';
import More from '../components/More.jsx';
import AnswerAccess, { pageName } from '../components/inbox/AnswerAccess.jsx';
import GiveItem from '../components/inbox/GiveItem.jsx';
import PutOff from '../components/inbox/PutOff.jsx';
import { placeOf } from '../components/inbox/place.js';
import { daysToMonday, morningIn } from '../components/inbox/when.js';
import { Resource } from '../components/Resource.jsx';
import { dueWords } from '../components/runs/dueWords.js';
import { Ago, PageHeader, Pill } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';
import { longDay } from '../dates.js';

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
  access: { icon: 'lock', label: 'Access' },
};

const LEVELS = {
  urgent: { label: 'urgent', tone: 'bad' },
  soon: { label: 'soon', tone: 'warn' },
  whenever: { label: 'when you can', tone: 'quiet' },
};

/**
 * What is waiting for a person, wherever in ISL it is waiting.
 *
 * A question can be answered here, because answering is one line of text. Everything else opens the page
 * where the decision has its evidence next to it: approving a change from a list, without its diff, would
 * be a rubber stamp. Each thing can be given to somebody, and put off: that is only for who puts it off, and
 * it comes back by itself.
 */
export default function Inbox({ toast, user, onNavigate }) {
  const res = useResource('inbox', api.inbox, { interval: SAFETY_NET_MS });
  const [kind, setKind] = useFilter('kind', 'all');
  const [mine, setMine] = useFilter('mine', false);
  const all = res.data?.items || [];
  const items = all.filter((i) => !i.later);
  const later = all.filter((i) => i.later).sort((a, b) => a.later - b.later);
  const forMe = items.filter((i) => i.forUser && i.forUser === user?.id);
  const onlyMine = mine && forMe.length > 0; // with none left the choice would show an empty page, and no way out of it
  const among = onlyMine ? forMe : items;
  const present = Object.keys(KINDS).filter((k) => among.some((i) => i.kind === k));
  // The chosen kind can empty while it is on screen; falling back beats showing an empty list.
  const chosen = present.includes(kind) ? kind : 'all';
  const shown = chosen === 'all' ? among : among.filter((i) => i.kind === chosen);
  const entry = (item) => <Entry key={item.id} item={item} user={user} toast={toast} onNavigate={onNavigate} onAnswered={res.refetch} />;

  return (
    <div className="page">
      <PageHeader title={tr('Needs you')} subtitle={tr('Everything that needs a person, in one place. Sorted by urgency.')} />

      {res.data?.unavailable?.length > 0 && (
        <p role="alert" className="rounded-lg border border-warn bg-warn-soft px-3 py-2 text-body text-warn">
          {tr('This list is incomplete. Could not read: {what}.', { what: res.data.unavailable.join(', ') })}
        </p>
      )}

      {(present.length > 1 || forMe.length > 0) && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={tr('Filter')}>
          {['all', ...present].map((k) => (
            <button key={k} type="button" aria-pressed={chosen === k} onClick={() => setKind(k)} className={`rounded-lg px-2.5 py-1 text-body transition-colors ${chosen === k ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'}`}>
              {k === 'all' ? tr('All') : tr(KINDS[k].label)} <span className="tabular-nums text-slate-500">{k === 'all' ? among.length : among.filter((i) => i.kind === k).length}</span>
            </button>
          ))}
          {forMe.length > 0 && (
            <button type="button" aria-pressed={onlyMine} onClick={() => setMine(!onlyMine)} className={`rounded-lg px-2.5 py-1 text-body transition-colors sm:ml-auto ${onlyMine ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-800/60 hover:text-white'}`}>
              <Icon name="user" /> {tr('Only what is yours')} <span className="tabular-nums text-slate-500">{forMe.length}</span>
            </button>
          )}
        </div>
      )}

      <Resource
        {...res} shape="page"
        isEmpty={() => !items.length}
        emptyIcon="check"
        emptyTitle={later.length ? tr('Nothing else is waiting for you') : tr('Nothing is waiting for you')}
        emptyHint={tr('The fleet can go on by itself. New requests show up here as they arrive.')}
        rows={4}
      >
        {() => (
          <ul className="card divide-y divide-ink-800">
            {shown.map(entry)}
          </ul>
        )}
      </Resource>
      {later.length > 0 && (
        <details className="card">
          <summary className="cursor-pointer px-4 py-3 text-body text-slate-400">{later.length === 1 ? tr('1 thing you put off') : tr('{n} things you put off', { n: later.length })}</summary>
          <ul className="divide-y divide-ink-800 border-t border-ink-800">{later.map(entry)}</ul>
        </details>
      )}
    </div>
  );
}

function Entry({ item, user, toast, onNavigate, onAnswered }) {
  const kind = KINDS[item.kind] || { icon: 'info', label: item.kind };
  const level = LEVELS[item.level];
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [doing, setDoing] = useState(null); // 'give' | 'later' | 'answer'
  const title = item.key ? tr(item.key, item.vars) : say(item.title);
  const asks = item.kind === 'access';
  const place = placeOf(item);

  const putOff = async (until) => {
    try {
      await api.putOff(item.id, until);
      const back = () => api.putOff(item.id, null).then(onAnswered);
      toast?.(until ? tr('It comes back on {day}', { day: longDay(until) }) : tr('It is back in the list'), { type: 'success', undo: until ? back : null });
      onAnswered();
    } catch (err) {
      toast?.(err.message, { type: 'error' });
    }
  };
  const monday = daysToMonday();
  const actions = [
    ...(item.later ? [{ label: tr('Bring it back now'), icon: 'undo', onClick: () => putOff(null) }] : [
      { label: tr('Put it off until tomorrow'), icon: 'clock', onClick: () => putOff(morningIn(1)) },
      monday > 1 && { label: tr('Until Monday'), icon: 'clock', onClick: () => putOff(morningIn(monday)) },
    ]),
    { label: tr('Until another day…'), icon: 'calendar', onClick: () => setDoing('later') },
    item.mayGive && { label: item.forUser ? tr('Give it to somebody else') : tr('Give it to somebody'), icon: 'users', onClick: () => setDoing('give') },
    !asks && { label: tr('Copy the link'), icon: 'link', onClick: () => copyLink(place, toast) },
  ];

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
        <div className="flex flex-wrap items-center gap-2 text-note text-slate-500">
          <Pill tone={level.tone}>{tr(level.label)}</Pill>
          <span>{tr(kind.label)}</span>
          {item.at && <span><Ago ts={item.at} /></span>}
          {item.forUser && <span className={item.forUser === user?.id ? 'text-info' : ''}>{item.forUser === user?.id ? tr('for you') : tr('for {name}', { name: item.forName })}{item.dueAt && `, ${dueWords(item.dueAt)}`}</span>}
          {item.givenBy && <span>{tr('given by {name}', { name: item.givenBy })}</span>}
          {item.later && <span>{tr('comes back on {day}', { day: longDay(item.later) })}</span>}
        </div>
        <h3 className="mt-1 break-words text-lead font-medium text-slate-200">{title}</h3>
        {asks && <p className="mt-0.5 text-body text-slate-300">{tr('The page: {page}', { page: pageName(item.request.page) })}</p>}
        {item.note && <p className="mt-0.5 break-words border-l-2 border-info pl-2 text-body text-slate-300">{item.note}</p>}
        {item.detail && <p className="mt-0.5 break-words text-body leading-relaxed text-slate-400">{asks ? item.detail : say(item.detail)}</p>}
        {item.kind === 'question' && (
          <form onSubmit={send} className="mt-2 flex gap-2">
            <input className="input flex-1" aria-label={`${tr('Your answer')}: ${title}`} placeholder={tr('Your answer')} value={answer} onChange={(e) => setAnswer(e.target.value)} />
            <button type="submit" className="btn-primary" disabled={busy || !answer.trim()}>{tr('Save')}</button>
          </form>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {asks
          ? <button type="button" className="btn-ghost" onClick={() => setDoing('answer')} aria-label={`${tr('Answer it')}: ${title}`}>{tr('Answer it')}</button>
          : <button type="button" className="btn-ghost" onClick={() => onNavigate(place)} aria-label={`${tr('Open')}: ${title}`}>{tr('Open')} <Icon name="chevron-right" /></button>}
        <More of={title} actions={actions} />
      </div>
      {doing === 'give' && <GiveItem item={item} title={title} user={user} toast={toast} onClose={() => setDoing(null)} />}
      {doing === 'later' && <PutOff title={title} onPut={putOff} onClose={() => setDoing(null)} />}
      {doing === 'answer' && <AnswerAccess request={item.request} why={item.detail} toast={toast} onNavigate={onNavigate} onClose={() => setDoing(null)} />}
    </li>
  );
}

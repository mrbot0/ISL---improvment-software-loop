import { useEffect, useRef } from 'react';
import { pageOf } from '../pages.js';
import { Ago, Empty, PageHeader, Pill } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Chips from '../components/runs/Chips.jsx';
import PushChoice from '../components/runs/PushChoice.jsx';
import NoticeChoice, { grouped, useQuiet } from '../components/runs/NoticeChoice.jsx';
import { KIND, targetOf } from '../components/runs/noticeTarget.js';
import { t as tr } from '../i18n.js';
import { useFilter } from '../filters.js';
import { Ticked, useTicks } from '../components/table/Ticked.jsx';
import { useToast } from '../components/Toast.jsx';
import { say } from '../serverText.js';
import { dayAndHour } from '../dates.js';
import Pick from '../components/Pick.jsx';

export { targetOf };

const SEVERITY = {
  critical: { label: 'Critical', dot: 'bg-bad', text: 'text-bad' },
  error: { label: 'Errors', dot: 'bg-bad', text: 'text-bad' },
  warn: { label: 'Warnings', dot: 'bg-warn', text: 'text-warn' },
  info: { label: 'Information', dot: 'bg-info', text: 'text-slate-200' },
};
// One place in the server writes "warning" instead of "warn".
const severityOf = (n) => (n.severity === 'warning' ? 'warn' : SEVERITY[n.severity] ? n.severity : 'info');

const nameOf = (tab) => pageOf(tab).tabs.find((t) => t.id === tab).label;
const goTo = (target) => {
  const [tab, id] = target.split('?')[0].split('/');
  if (tab !== 'iterations') return tr('Go to: {page}', { page: tr(nameOf(tab)) });
  return id ? tr('Open run #{id}', { id }) : tr('Go to: {page}', { page: tr('Runs') });
};

/** What happened while nobody was looking. A toast is gone in seconds; this stays. */
export default function Notifications({ notifications, actions, onNavigate }) {
  const list = notifications?.list || [];
  const unread = notifications?.unread || 0;
  const [severity, setSeverity] = useFilter('severity', 'all');
  const [kind, setKind] = useFilter('about', 'all');
  const [onlyUnread, setOnlyUnread] = useFilter('unread', false);

  // Being here is reading them, so the badge goes out at once. What was new keeps its mark until you
  // leave: it is the one thing a person comes to see.
  const fresh = useRef(new Set());
  for (const n of list) if (!n.read) fresh.current.add(n.id);
  const isNew = (n) => (n.ids || [n.id]).some((id) => fresh.current.has(id));
  useEffect(() => {
    if (unread > 0) Promise.resolve(actions?.readNotifications?.()).catch(() => { /* the badge stays on, and that says it */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);

  const count = (id) => list.filter((n) => severityOf(n) === id).length;
  const kinds = [...new Set(list.map((n) => n.kind))].sort();
  const [quiet] = useQuiet();
  const shown = grouped(list.filter((n) => (severity === 'all' || severityOf(n) === severity) && (kind === 'all' || n.kind === kind) && (!onlyUnread || isNew(n))));

  const toast = useToast();
  const ticks = useTicks();
  const chosen = shown.filter(ticks.has);
  const idsOf = (some) => some.flatMap((n) => n.ids || [n.id]);
  const mark = async (some, how, done, undo) => {
    const ids = idsOf(some);
    try {
      await actions.markNotifications(ids, how);
      if (how === null) for (const id of ids) fresh.current.delete(id);
      if (done) toast?.(done, { type: 'success', ...(undo && { undo: () => mark(some, null) }) });
      return true;
    } catch (e) { toast?.(say(e.message), { type: 'error' }); return false; }
  };
  const isKept = (n) => idsOf([n]).some((id) => list.find((x) => x.id === id)?.kept);
  const many = [
    { label: tr('Take away'), icon: 'x', run: (some) => mark(some, 'away', some.length === 1 ? tr('Taken away from your list') : tr('{n} taken away from your list', { n: some.length }), true) },
    { label: tr('Keep as unread'), icon: 'bell', when: (n) => !isKept(n), run: (some) => mark(some, 'unread', tr('They stay unread until you say otherwise')) },
    { label: tr('Mark as read'), icon: 'check', when: (n) => isKept(n) || isNew(n), run: (some) => mark(some, null) },
  ];

  return (
    <div className="page">
      <PageHeader title={tr('Notifications')} subtitle={tr('what happened while you were away')} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Chips
          label={tr('Severity')}
          value={severity}
          onChange={setSeverity}
          options={[{ id: 'all', label: tr('All') }, ...Object.entries(SEVERITY).filter(([id]) => count(id) > 0).map(([id, s]) => ({ id, label: tr(s.label), count: count(id) }))]}
        />
        <div className="ml-auto flex items-center gap-3">
          {kinds.length > 1 && (
            <Pick value={kind} onChange={setKind} aria-label={tr('About')} className="input w-auto" options={[{ value: 'all', label: tr('About anything') }, ...kinds.map((k) => ({ value: k, label: KIND[k] ? tr(KIND[k].label) : k }))]} />
          )}
          <label className="flex cursor-pointer items-center gap-2 text-body text-slate-400">
            <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} className="accent-pick" /> {tr('Only unread')}
          </label>
        </div>
      </div>

      <NoticeChoice />
      <PushChoice />

      <div className="card">
        {shown.length > 0 && actions?.markNotifications && (
          <div className="flex items-start gap-3 border-b border-ink-800 px-4 py-2 text-note text-slate-500">
            <input type="checkbox" className="accent-pick mt-1" aria-label={tr('Select all the notifications')} checked={chosen.length === shown.length} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < shown.length; }} onChange={(e) => ticks.tick(shown, e.target.checked)} />
            {chosen.length > 0 ? <Ticked chosen={chosen} actions={many} onClear={ticks.clear} /> : <span className="mt-0.5">{shown.length === 1 ? tr('1 notification') : tr('{n} notifications', { n: shown.length })}</span>}
          </div>
        )}
        {!shown.length ? (
          <Empty
            icon="bell"
            title={list.length ? tr('Nothing matches these filters') : tr('Nothing yet')}
            hint={list.length ? tr('Change the filters to see the others.') : tr('Landed changes, blocked changes and security warnings will show up here.')}
          />
        ) : (
          <ul className="divide-y divide-ink-800/60">
            {shown.map((n) => {
              const s = SEVERITY[severityOf(n)];
              const target = targetOf(n);
              return (
                <li key={n.id} className={`flex items-start gap-3 px-4 py-3 ${isNew(n) ? 'bg-ink-800/30' : ''}`}>
                  {actions?.markNotifications && <input type="checkbox" className="accent-pick mt-1 shrink-0" aria-label={tr('Select: {title}', { title: say(n.title) })} checked={ticks.has(n)} onChange={(e) => ticks.tick([n], e.target.checked)} />}
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${s.dot}`} role="img" aria-label={tr(s.label)} title={tr(s.label)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-slate-500"><Icon name={KIND[n.kind]?.icon || 'dot'} /></span>
                      <span className={`min-w-0 flex-1 basis-48 break-words text-lead font-medium ${s.text}`}>{say(n.title)}</span>
                      {n.count > 1 && <Pill tone="quiet" title={tr('The first one: {when}', { when: dayAndHour(n.first) })}>×{n.count}<span className="sr-only"> {tr('{n} equal notifications', { n: n.count })}</span></Pill>}
                      {quiet.kinds?.includes(n.kind) && <Pill tone="quiet">{tr('left out')}</Pill>}
                      {isNew(n) && <Pill tone="info">{tr('unread')}</Pill>}
                      <span className="shrink-0 text-note text-slate-500"><Ago ts={n.ts} /></span>
                    </div>
                    {n.body && <p className="mt-0.5 break-words text-body text-slate-400">{say(n.body)}</p>}
                    {target && onNavigate && (
                      <button type="button" onClick={() => onNavigate(target)} className="mt-1 text-body text-info hover:underline">{goTo(target)}</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

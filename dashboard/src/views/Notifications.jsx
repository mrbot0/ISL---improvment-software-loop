import { useEffect, useRef, useState } from 'react';
import { MERGED_ROUTES } from '../merged.js';
import { pageOf } from '../pages.js';
import { Empty, PageHeader, ago } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Chips from '../components/runs/Chips.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const SEVERITY = {
  critical: { label: 'Critical', dot: 'bg-rose-500', text: 'text-rose-200' },
  error: { label: 'Errors', dot: 'bg-rose-400', text: 'text-rose-300' },
  warn: { label: 'Warnings', dot: 'bg-amber-400', text: 'text-amber-300' },
  info: { label: 'Information', dot: 'bg-sky-400', text: 'text-slate-200' },
};
// One place in the server writes "warning" instead of "warn".
const severityOf = (n) => (n.severity === 'warning' ? 'warn' : SEVERITY[n.severity] ? n.severity : 'info');

const KIND = {
  iteration: { label: 'Runs', icon: 'runs', view: 'iterations' },
  regression: { label: 'Regressions', icon: 'alert', view: 'reliability' },
  rollback: { label: 'Undone changes', icon: 'undo', view: 'reliability' },
  promotion: { label: 'Release', icon: 'up', view: 'deploy' },
  system: { label: 'System', icon: 'sliders', view: 'runs' },
  governance: { label: 'Policy', icon: 'scale', view: 'governance' },
  security: { label: 'Security', icon: 'lock', view: 'security' },
  compliance: { label: 'Best practices', icon: 'clipboard', view: 'compliance' },
  context: { label: 'Context', icon: 'book', view: 'context' },
  deploy: { label: 'Cloud', icon: 'cloud', view: 'cloud' },
};
const SUBJECT = { iteration: 'iterations' };

/**
 * The tab where something can be done about it. The server writes a tab ("review", "#context") or a
 * subject with its number ("iteration:206"); without a link the kind decides.
 */
export function targetOf(n) {
  const [link, number] = String(n.link || '').trim().replace(/^#\/?/, '').split(':');
  const id = SUBJECT[link] || link;
  if (MERGED_ROUTES[id]) return id === 'iterations' && /^\d+$/.test(number || '') ? `${id}/${number}` : id;
  return KIND[n.kind]?.view || null;
}

const nameOf = (tab) => pageOf(tab).tabs.find((t) => t.id === tab).label;
const goTo = (target) => {
  const [tab, id] = target.split('/');
  if (tab !== 'iterations') return tr('Go to: {page}', { page: tr(nameOf(tab)) });
  return id ? tr('Open run #{id}', { id }) : tr('Go to: {page}', { page: tr('Runs') });
};

/** What happened while nobody was looking. A toast is gone in seconds; this stays. */
export default function Notifications({ notifications, actions, onNavigate }) {
  const list = notifications?.list || [];
  const unread = notifications?.unread || 0;
  const [severity, setSeverity] = useState('all');
  const [kind, setKind] = useState('all');
  const [onlyUnread, setOnlyUnread] = useState(false);

  // Being here is reading them, so the badge goes out at once. What was new keeps its mark until you
  // leave: it is the one thing a person comes to see.
  const fresh = useRef(new Set());
  for (const n of list) if (!n.read) fresh.current.add(n.id);
  const isNew = (n) => fresh.current.has(n.id);
  useEffect(() => {
    if (unread > 0) Promise.resolve(actions?.readNotifications?.()).catch(() => { /* the badge stays on, and that says it */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);

  const count = (id) => list.filter((n) => severityOf(n) === id).length;
  const kinds = [...new Set(list.map((n) => n.kind))].sort();
  const shown = list.filter((n) => (severity === 'all' || severityOf(n) === severity) && (kind === 'all' || n.kind === kind) && (!onlyUnread || isNew(n)));

  return (
    <div className="mx-auto max-w-3xl space-y-4">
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
            <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={tr('About')} className="input w-auto">
              <option value="all">{tr('About anything')}</option>
              {kinds.map((k) => <option key={k} value={k}>{KIND[k] ? tr(KIND[k].label) : k}</option>)}
            </select>
          )}
          <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-slate-400">
            <input type="checkbox" checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} className="accent-brand" /> {tr('Only unread')}
          </label>
        </div>
      </div>

      <div className="card">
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
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${s.dot}`} role="img" aria-label={tr(s.label)} title={tr(s.label)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-slate-500"><Icon name={KIND[n.kind]?.icon || 'dot'} /></span>
                      <span className={`min-w-0 flex-1 basis-48 break-words text-[13px] font-medium ${s.text}`}>{say(n.title)}</span>
                      {isNew(n) && <span className="pill bg-sky-500/15 text-sky-300">{tr('unread')}</span>}
                      <span className="shrink-0 text-[11px] text-slate-500">{ago(n.ts)}</span>
                    </div>
                    {n.body && <p className="mt-0.5 break-words text-[12px] text-slate-400">{say(n.body)}</p>}
                    {target && onNavigate && (
                      <button type="button" onClick={() => onNavigate(target)} className="mt-1 text-[12px] text-sky-300 hover:underline">{goTo(target)}</button>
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

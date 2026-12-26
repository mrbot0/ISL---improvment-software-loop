import { useState } from 'react';
import Icon from '../Icon.jsx';
import { Empty } from '../ui.jsx';
import { t as tr } from '../../i18n.js';

const STATUS = { pending: 'To do', in_progress: 'In progress', deferred: 'Set aside', split: 'In stages', done: 'Done' };
const SOURCE = {
  operator: 'added by a person', survey: 'found by reading the code', research: 'idea found online', coverage: 'tests are missing here',
  structural: 'the code here is hard to change', a11y: 'found by the accessibility check', 'services-manager': 'found by the Services manager', agent: 'left by another agent',
};
const PAGE = 20;

/** What is waiting, what is being done, what was put aside. In the order the agents take it. */
export default function BacklogEntries({ features, onUpdate, onDelete }) {
  const [status, setStatus] = useState('pending');
  const [all, setAll] = useState(false);
  const count = (s) => features.counts?.[s] ?? 0;
  const list = features.all.filter((f) => f.status === status);
  const byId = new Map(features.all.map((f) => [f.id, f]));
  // A stage waits for the ones before it, also when one of them was put aside: say which, or it looks forgotten.
  const waitsFor = (f) => (f.parentId && f.status === 'pending' ? features.all.find((o) => o.parentId === f.parentId && o.stage < f.stage && o.status !== 'done') : null);
  const shown = all ? list : list.slice(0, PAGE);

  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-ink-800 px-4 py-3" role="group" aria-label={tr('Filter')}>
        {Object.keys(STATUS).filter((s) => s !== 'split' || count(s) > 0 || status === s).map((s) => (
          <button key={s} type="button" aria-pressed={status === s} onClick={() => { setStatus(s); setAll(false); }} className={`rounded-lg px-2.5 py-1 text-[12px] transition-colors ${status === s ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'}`}>
            {tr(STATUS[s])} <span className="tabular-nums text-slate-500">{count(s)}</span>
          </button>
        ))}
      </div>
      {!list.length ? (
        status === 'pending'
          ? <Empty icon="list" title={tr('Nothing to do yet')} hint={tr('Add an entry, or let ISL look for work in the code. The agents also fill this list by themselves while they work.')} />
          : <Empty>{tr('Nothing here.')}</Empty>
      ) : (
        <ul className="divide-y divide-ink-800">
          {shown.map((f) => <Entry key={f.id} entry={f} whole={byId.get(f.parentId)} waits={waitsFor(f)} onUpdate={onUpdate} onDelete={onDelete} />)}
        </ul>
      )}
      {(list.length > shown.length || count(status) > list.length) && (
        <div className="flex flex-wrap items-center gap-3 border-t border-ink-800 px-4 py-2.5 text-[12px] text-slate-500">
          {list.length > shown.length && <button type="button" className="btn-ghost" onClick={() => setAll(true)}>{tr('Show {n} more', { n: list.length - shown.length })}</button>}
          {list.length === shown.length && tr('These are the first {n} of {m}.', { n: list.length, m: count(status) })}
        </div>
      )}
    </section>
  );
}

function Entry({ entry: f, whole, waits, onUpdate, onDelete }) {
  const [busy, setBusy] = useState(false);
  const change = async (fn) => {
    setBusy(true);
    await fn();
    setBusy(false);
  };
  const aside = f.status === 'deferred';
  const open = f.status === 'pending' || aside;
  const step = (by) => change(() => onUpdate(f.id, { priority: Math.min(100, Math.max(1, f.priority + by)) }));

  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-72">
        <h4 className="break-words text-[13px] font-medium text-slate-200">{f.title}</h4>
        {f.description && <p className="mt-0.5 line-clamp-2 break-words text-[12px] leading-relaxed text-slate-400">{f.description}</p>}
        <p className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-500">
          {f.area && <span>{f.area}</span>}
          {f.stage && <span>{whole ? tr('stage {n} of "{title}"', { n: f.stage, title: whole.title }) : tr('stage {n}', { n: f.stage })}</span>}
          {waits && <span className="text-amber-300">{waits.status === 'deferred' ? tr('waits for stage {n}, which was put aside', { n: waits.stage }) : tr('waits for stage {n}', { n: waits.stage })}</span>}
          {f.askedBy ? <span>{tr('left by {from} for {to}', { from: f.askedBy, to: f.agent })}</span> : f.source && <span>{SOURCE[f.source] ? tr(SOURCE[f.source]) : f.source}</span>}
          {f.failures > 0 && <span className="text-amber-300">{f.failures === 1 ? tr('1 failed attempt') : tr('{n} failed attempts', { n: f.failures })}{f.lastReason ? `: ${f.lastReason}` : ''}</span>}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {open && (
          <span role="group" aria-label={tr('Priority of {title}', { title: f.title })} className="flex items-center rounded-lg border border-ink-700">
            <button type="button" className="px-2 py-1 text-slate-400 hover:text-white disabled:opacity-40" disabled={busy || f.priority <= 1} onClick={() => step(-10)} aria-label={tr('Lower the priority')} title={tr('Lower the priority')}><Icon name="minus" /></button>
            <span className="w-8 text-center text-[12px] tabular-nums text-slate-200">{f.priority}</span>
            <button type="button" className="px-2 py-1 text-slate-400 hover:text-white disabled:opacity-40" disabled={busy || f.priority >= 100} onClick={() => step(10)} aria-label={tr('Raise the priority')} title={tr('Raise the priority')}><Icon name="plus" /></button>
          </span>
        )}
        {open && (
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => change(() => onUpdate(f.id, { status: aside ? 'pending' : 'deferred' }))} aria-label={aside ? tr('Put back in the list: {title}', { title: f.title }) : tr('Put aside: {title}', { title: f.title })}>
            {aside ? tr('Put back in the list') : tr('Put aside')}
          </button>
        )}
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => change(() => onDelete(f))} aria-label={tr('Delete: {title}', { title: f.title })} title={tr('Delete')}><Icon name="trash" /></button>
      </div>
    </li>
  );
}

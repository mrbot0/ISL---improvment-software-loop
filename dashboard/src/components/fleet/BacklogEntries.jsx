import { useEffect, useRef, useState } from 'react';
import { useOpened } from '../../opened.js';
import AlsoHere from '../AlsoHere.jsx';
import { Thread } from '../Comments.jsx';
import CopyLink from '../CopyLink.jsx';
import Icon from '../Icon.jsx';
import { useCommentCounts } from '../Said.jsx';
import { Empty } from '../ui.jsx';
import { useFilter } from '../../filters.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import BacklogBoard, { CAN_GO } from './BacklogBoard.jsx';
import BacklogChange from './BacklogChange.jsx';
import { STATUS } from './backlogWords.js';

const SOURCE = {
  operator: 'added by a person', survey: 'found by reading the code', research: 'idea found online', coverage: 'tests are missing here',
  structural: 'the code here is hard to change', a11y: 'found by the accessibility check', 'services-manager': 'found by the Services manager', agent: 'left by another agent',
  issue: 'reported from outside', error: 'an error of production', remark: 'asked by a reviewer', online: 'found online',
};
const PAGE = 20;

/** What is waiting, what is being done, what was put aside. In the order the agents take it, or in columns. */
export default function BacklogEntries({ features, areas = [], onUpdate, onUpdateMany, onDelete }) {
  const [status, setStatus] = useFilter('status', 'pending');
  const [area, setArea] = useFilter('area');
  const [query, setQuery] = useFilter('find');
  const [board, setBoard] = useFilter('columns', false);
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState(() => new Set());
  const count = (s) => features.counts?.[s] ?? 0;
  const q = query.trim().toLowerCase();
  const found = features.all.filter((f) => (!area || f.area === area) && (!q || `#${f.id} ${f.title} ${f.description || ''}`.toLowerCase().includes(q)));
  const list = found.filter((f) => f.status === status);
  const narrowed = !!area || !!q;
  const byId = new Map(features.all.map((f) => [f.id, f]));
  // A stage waits for the ones before it, also when one of them was put aside: say which, or it looks forgotten.
  const waitsFor = (f) => (f.parentId && f.status === 'pending' ? features.all.find((o) => o.parentId === f.parentId && o.stage < f.stage && o.status !== 'done') : null);
  const shown = all ? list : list.slice(0, PAGE);
  // Only what is on this list: an entry an agent has taken in the meantime is not changed under its hands.
  const chosen = CAN_GO.includes(status) ? list.filter((f) => picked.has(f.id)) : [];
  const pick = (id) => setPicked((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  const none = () => setPicked(new Set());

  // `?entry=12`: one entry with what people wrote about it. Where the list was looking elsewhere, it goes there.
  const [opened, setOpened] = useOpened('entry');
  const wanted = opened && byId.get(Number(opened));
  const said = useCommentCounts('backlog');
  useEffect(() => {
    if (!wanted || (!board && shown.includes(wanted))) return;
    setBoard(false); setStatus(wanted.status); setArea(''); setQuery(''); setAll(true);
  }, [wanted?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-4 py-3">
        {!board && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={tr('Filter')}>
            {Object.keys(STATUS).filter((s) => s !== 'split' || count(s) > 0 || status === s).map((s) => (
              <button key={s} type="button" aria-pressed={status === s} onClick={() => { setStatus(s); setAll(false); none(); }} className={`rounded-lg px-2.5 py-1 text-body transition-colors ${status === s ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:text-slate-200'}`}>
                {tr(STATUS[s])} <span className="tabular-nums text-slate-500">{count(s)}</span>
              </button>
            ))}
          </div>
        )}
        <div className="flex-1" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={tr('Search the backlog')} placeholder={tr('Search the backlog')} className="input w-44 py-1 text-body" />
        {areas.length > 0 && (
          <select value={area} onChange={(e) => setArea(e.target.value)} aria-label={tr('Part of the project')} className="input w-auto max-w-[12rem] py-1 text-body">
            <option value="">{tr('Any part')}</option>
            {areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        )}
        <button type="button" className="btn-ghost" aria-pressed={board} onClick={() => setBoard(!board)}><Icon name={board ? 'list' : 'projects'} /> {board ? tr('As a list') : tr('In columns')}</button>
      </div>
      {!board && chosen.length > 0 && <BacklogChange key={status} count={chosen.length} areas={areas} onClose={none} onChange={(patch) => onUpdateMany(chosen.map((f) => f.id), patch)} />}
      {board ? <BacklogBoard features={narrowed ? {} : features} entries={found} onUpdate={onUpdate} /> : !list.length ? (
        narrowed ? <Empty icon="search">{tr('Nothing matches. Try other words, or another part of the project.')}</Empty> : status === 'pending'
          ? <Empty icon="list" title={tr('Nothing to do yet')} hint={tr('Add an entry, or let ISL look for work in the code. The agents also fill this list by themselves while they work.')} />
          : <Empty>{tr('Nothing here.')}</Empty>
      ) : (
        <ul className="divide-y divide-ink-800">
          {CAN_GO.includes(status) && list.length > 1 && (
            <li className="px-4 py-2">
              <label className="flex w-fit cursor-pointer items-center gap-2 text-body text-slate-500">
                <input type="checkbox" className="h-4 w-4 accent-info" checked={chosen.length === list.length} onChange={() => (chosen.length === list.length ? none() : setPicked(new Set(list.map((f) => f.id))))} />
                {tr('Choose all {n}', { n: list.length })}
              </label>
            </li>
          )}
          {shown.map((f) => <Entry key={f.id} entry={f} whole={byId.get(f.parentId)} waits={waitsFor(f)} onUpdate={onUpdate} onDelete={onDelete} picked={picked.has(f.id)} onPick={CAN_GO.includes(status) ? () => pick(f.id) : null} said={said[f.id]} open={wanted === f} onOpen={(on) => setOpened(on ? f.id : null)} />)}
        </ul>
      )}
      {!board && (list.length > shown.length || (!narrowed && count(status) > list.length)) && (
        <div className="flex flex-wrap items-center gap-3 border-t border-ink-800 px-4 py-2.5 text-body text-slate-500">
          {list.length > shown.length && <button type="button" className="btn-ghost" onClick={() => setAll(true)}>{tr('Show {n} more', { n: list.length - shown.length })}</button>}
          {list.length === shown.length && tr('These are the first {n} of {m}.', { n: list.length, m: count(status) })}
        </div>
      )}
    </section>
  );
}

function Entry({ entry: f, whole, waits, onUpdate, onDelete, picked, onPick, said, open: reading, onOpen }) {
  const row = useRef(null);
  useEffect(() => { if (reading) row.current?.scrollIntoView?.({ block: 'nearest' }); }, [reading]);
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
    <li ref={row} className={`flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 ${reading ? 'bg-ink-800/40' : ''}`}>
      {onPick && <input type="checkbox" className="mr-1 mt-0.5 h-4 w-4 shrink-0 accent-info" checked={picked} onChange={onPick} aria-label={tr('Choose {title}', { title: f.title })} />}
      <div className="min-w-0 flex-1 basis-52">
        <h4 className="break-words text-lead font-medium text-slate-200">{say(f.title)}</h4>
        {f.description && <p className="mt-0.5 line-clamp-2 break-words text-body leading-relaxed text-slate-400">{f.description}</p>}
        <p className="mt-1 flex flex-wrap gap-x-3 text-note text-slate-500">
          {f.area && <span>{f.area}</span>}
          {f.stage && <span>{whole ? tr('stage {n} of "{title}"', { n: f.stage, title: say(whole.title) }) : tr('stage {n}', { n: f.stage })}</span>}
          {waits && <span className="text-warn">{waits.status === 'deferred' ? tr('waits for stage {n}, which was put aside', { n: waits.stage }) : tr('waits for stage {n}', { n: waits.stage })}</span>}
          {f.askedBy ? <span>{tr('left by {from} for {to}', { from: f.askedBy, to: f.agent })}</span> : f.source && <span>{SOURCE[f.source] ? tr(SOURCE[f.source]) : f.source}</span>}
          {f.failures > 0 && <span className="text-warn">{f.failures === 1 ? tr('1 failed attempt') : tr('{n} failed attempts', { n: f.failures })}{f.lastReason ? `: ${f.lastReason}` : ''}</span>}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost" aria-expanded={reading} onClick={() => onOpen(!reading)} aria-label={said ? tr('Comments on {title}: {n}', { title: f.title, n: said }) : tr('Comments on {title}', { title: f.title })} title={tr('Comments')}><Icon name="chat" />{said > 0 && <span className="tabular-nums">{said}</span>}</button>
        {open && (
          <span role="group" aria-label={tr('Priority of {title}', { title: f.title })} className="flex items-center rounded-lg border border-ink-700">
            <button type="button" className="px-2 py-1 text-slate-400 hover:text-white disabled:opacity-40" disabled={busy || f.priority <= 1} onClick={() => step(-10)} aria-label={tr('Lower the priority')} title={tr('Lower the priority')}><Icon name="minus" /></button>
            <span className="w-8 text-center text-body tabular-nums text-slate-200">{f.priority}</span>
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
      {reading && (
        <div className="basis-full space-y-3 border-t border-ink-800 pt-3">
          <div className="flex items-center gap-3"><AlsoHere about={`backlog:${f.id}`} /><span className="ml-auto"><CopyLink to={`backlog?entry=${f.id}`} of={f.title} /></span></div>
          <Thread about={`backlog:${f.id}`} />
        </div>
      )}
    </li>
  );
}

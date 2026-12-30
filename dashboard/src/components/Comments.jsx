import { useId, useRef, useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { t as tr } from '../i18n.js';
import { useConfirm } from './ConfirmDialog.jsx';
import Icon from './Icon.jsx';
import { Resource } from './Resource.jsx';
import { useToast } from './Toast.jsx';
import { Ago, filled } from './ui.jsx';

const LONGEST = 4000;
const drafts = new Map(); // what was being written about each thing: going to the next one and back does not lose it

/** Folded under its number, and open when there is something to read. */
export default function Comments({ about }) {
  const { data } = useResource(`comments:${about}`, () => api.comments(about), { interval: SAFETY_NET_MS });
  const n = data?.list?.filter((c) => !c.removed).length ?? 0;
  const [chosen, setChosen] = useState(null);
  const open = chosen ?? n > 0;
  return (
    <section className="border-b border-ink-800 px-4 py-2.5" aria-label={tr('Comments')}>
      <button type="button" aria-expanded={open} onClick={() => setChosen(!open)} className="flex items-center gap-2 py-1 text-body font-medium text-slate-300 hover:text-white">
        <Icon name="chat" /> {tr('Comments')} {n > 0 && <span className="tabular-nums text-slate-500">{n}</span>} <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      {open && <div className="mt-2"><Thread about={about} /></div>}
    </section>
  );
}

/** What people wrote about one thing, and where to write. */
export function Thread({ about }) {
  const res = useResource(`comments:${about}`, () => api.comments(about), { interval: SAFETY_NET_MS });
  const toast = useToast();
  const [confirm, confirmUI] = useConfirm();
  const [changing, setChanging] = useState(null);
  const run = async (fn) => {
    try { await fn(); res.refetch(); return true; } catch (e) { toast(e.message, { type: 'error' }); return false; }
  };
  const remove = async (c) => {
    if (await confirm({ title: tr('Delete this comment?'), message: tr('Its words are deleted for good. The others see that there was a comment.'), confirmLabel: tr('Delete') })) await run(() => api.removeComment(c.id));
  };
  return (
    <Resource {...res} rows={2} isEmpty={(d) => !d}>
      {({ list, people }) => (
        <div className="max-w-3xl space-y-3">
          {!list.length && <p className="text-body text-slate-500">{tr('Nobody has written here yet. Only people read these comments, not the agents.')}</p>}
          <ul className="space-y-3">
            {list.map((c) => (
              <li key={c.id} className="text-body">
                <div className="flex flex-wrap items-center gap-x-2 text-note text-slate-500">
                  <span className="font-medium text-slate-300">{c.by.name}</span>
                  <span><Ago ts={c.at} /></span>
                  {c.changedAt && <span>{filled(tr('changed {when}'), { when: <Ago ts={c.changedAt} /> })}</span>}
                  {!c.removed && changing !== c.id && (
                    <span className="ml-auto flex gap-2">
                      {c.mine && <button type="button" className="btn-ghost h-7 px-1.5" aria-label={tr('Change this comment')} title={tr('Change this comment')} onClick={() => setChanging(c.id)}><Icon name="edit" /></button>}
                      {c.mayRemove && <button type="button" className="btn-ghost h-7 px-1.5" aria-label={tr('Delete the comment of {name}', { name: c.by.name })} title={tr('Delete')} onClick={() => remove(c)}><Icon name="trash" /></button>}
                    </span>
                  )}
                </div>
                {c.removed ? <p className="italic text-slate-500">{tr('Comment deleted')}</p>
                  : changing === c.id
                    ? <Write start={c.text} people={people} label={tr('Change this comment')} send={tr('Save')} onCancel={() => setChanging(null)} onSend={async (body) => { const done = await run(() => api.changeComment(c.id, body)); if (done) setChanging(null); return done; }} />
                    : <p className="whitespace-pre-wrap break-words leading-relaxed text-slate-300">{inParts(c.text, c.named)}</p>}
              </li>
            ))}
          </ul>
          <Write keep={about} people={people} label={tr('Write a comment')} send={tr('Send')} onSend={(body) => run(() => api.addComment({ about, ...body }))} />
          {confirmUI}
        </div>
      )}
    </Resource>
  );
}

const plain = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** What finds these names after an @, the longest first: "@Anna Rossi" is not a call to Ann. */
const calls = (names) => [...names].sort((a, b) => b.length - a.length).map((n) => plain(`@${n}`));
function calledIn(text, people) {
  const names = people.length ? new Set(text.match(new RegExp(calls(people.map((p) => p.name)).join('|'), 'g')) ?? []) : new Set();
  return people.filter((p) => names.has(`@${p.name}`)).map((p) => p.id);
}
/** The text with its addresses to press and the people it names. An address of ISL opens here, the others in a page of their own. */
export function inParts(text, named = []) {
  const found = new RegExp(`(${[...calls(named), 'https?://[^\\s<>"]+[^\\s<>".,;:!?)\\]]'].join('|')})`, 'g');
  return text.split(found).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith('@')) return <strong key={i} className="font-medium text-info">{part}</strong>;
    const here = part.startsWith(`${location.origin}/`);
    return <a key={i} href={part} className="break-all text-info underline" {...(here ? {} : { target: '_blank', rel: 'noreferrer noopener' })}>{part}</a>;
  });
}

/** A box where an @ offers the names of who can open the project. */
function Write({ start = '', keep, people, label, send, onSend, onCancel }) {
  const [text, setText] = useState(() => start || (keep && drafts.get(keep)) || '');
  const [asked, setAsked] = useState(null); // { from, word }: where the @ is, and what was typed after it
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const id = useId();
  const offered = asked ? people.filter((p) => p.name.toLowerCase().includes(asked.word.toLowerCase())).slice(0, 6) : [];

  const write = (value, caret) => {
    setText(value);
    if (keep) { if (value) drafts.set(keep, value); else drafts.delete(keep); }
    const m = /(?:^|\s)@([^\s@]{0,40})$/.exec(value.slice(0, caret));
    setAsked(m ? { from: caret - m[1].length - 1, word: m[1] } : null);
    setAt(0);
  };
  const pick = (p) => {
    const before = `${text.slice(0, asked.from)}@${p.name} `;
    write(before + text.slice(asked.from + 1 + asked.word.length), before.length);
    setAsked(null);
    requestAnimationFrame(() => { box.current?.focus(); box.current?.setSelectionRange(before.length, before.length); });
  };
  const go = async (e) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    const done = await onSend({ text: text.trim(), named: calledIn(text, people) });
    setBusy(false);
    if (done && !onCancel) write('', 0);
  };
  const key = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) return go(e);
    if (!offered.length) return undefined;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) { e.preventDefault(); setAt((n) => (n + step + offered.length) % offered.length); }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(offered[at]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAsked(null); } // only the list, and not the panel it is in
    return undefined;
  };

  return (
    <form onSubmit={go} data-not-lost={keep ? true : undefined} className="relative space-y-2">
      <textarea
        ref={box} rows={2} maxLength={LONGEST} className="input resize-y" value={text} aria-label={label} placeholder={tr('Write a comment. With @ you call somebody.')}
        aria-autocomplete="list" aria-controls={offered.length ? id : undefined} aria-activedescendant={offered.length ? `${id}-${at}` : undefined}
        onChange={(e) => write(e.target.value, e.target.selectionStart)} onKeyDown={key} onBlur={() => setAsked(null)}
      />
      {offered.length > 0 && (
        <ul id={id} role="listbox" aria-label={tr('People')} className="absolute left-0 top-full z-10 w-64 max-w-full rounded-lg border border-ink-700 bg-ink-900 p-1 text-body" style={{ boxShadow: 'var(--elev-2)' }}>
          {offered.map((p, i) => (
            // The press, not the click: by then the box has lost the focus and the list is gone.
            <li key={p.id} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); pick(p); }} className={`cursor-pointer truncate rounded px-2 py-1.5 ${i === at ? 'bg-ink-800 text-white' : 'text-slate-300'}`}>{p.name}</li>
          ))}
        </ul>
      )}
      {(text.trim() || onCancel) && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className="btn-ghost" disabled={busy || !text.trim()}>{send}</button>
          {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>}
          <span className="text-note text-slate-500">{tr('Ctrl+Enter sends it')}</span>
        </div>
      )}
    </form>
  );
}

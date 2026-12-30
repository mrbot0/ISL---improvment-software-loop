import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { changesIn, formOf, read } from '../formReading.js';
import { useResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import { useUnsaved } from '../unsaved.js';
import Icon from './Icon.jsx';
import { Ago } from './ui.jsx';
import { Note } from './rules/parts.jsx';
import Differences from './rules/Differences.jsx';

const FEW = 6;
const SHORT = 80;
const cut = (t) => (t.length > SHORT ? `${t.slice(0, SHORT).trimEnd()}…` : t);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * WHAT CHANGES WHEN ONE SAVES, beside the button that saves: what it was, and what it becomes.
 *
 * It goes in a form that changes something there is already, and does the rest by itself: it reads the form (`formReading.js`),
 * makes sure that leaving does not lose it (`unsaved.js`), and says when somebody else has changed the same thing meanwhile.
 * Nothing is shown while nothing has changed.
 *
 * @param {boolean} [dirty]  whether the form differs from what is saved; without it, that is seen in the form itself
 * @param {string} [about]   what the form changes, as in the history: `rules:checks`, `agent:security`
 * @param {string[]} [parts] which part of that: `['gates']`
 * @param {() => void} [onUndo]  puts the form back as it was
 */
export default function Edits({ dirty, about, parts, onUndo }) {
  const place = useRef(null);
  const was = useRef(null);
  const [list, setList] = useState([]);
  const changed = dirty ?? list.length > 0;
  useUnsaved(changed, place, { about, parts, saved: () => { if (dirty === undefined) { was.current = read(formOf(place.current)); setList([]); } } });

  // After every drawing: what the form says is on the page by then, whoever keeps it.
  useEffect(() => {
    const now = read(formOf(place.current));
    if (!was.current || dirty === false) was.current = now;
    const next = changesIn(was.current, now);
    setList((old) => (same(old, next) ? old : next));
  });

  return (
    <div ref={place} hidden={!changed} className="order-last min-w-0 basis-full space-y-2 text-note text-slate-400">
      {changed && list.length > 0 && (
        <ul className="space-y-1" aria-label={tr('What changes when you save')}>
          {list.slice(0, FEW).map((c) => <li key={c.key} className="break-words"><Change {...c} /></li>)}
          {list.length > FEW && <li className="text-slate-500">{tr('and {n} more', { n: list.length - FEW })}</li>}
        </ul>
      )}
      {changed && !list.length && <p>{tr('Changes not saved yet')}</p>}
      {changed && onUndo && <button type="button" className="underline hover:text-slate-200" onClick={onUndo}>{tr('Undo the edits')}</button>}
      {changed && about && <Meanwhile about={about} parts={parts} />}
    </div>
  );
}

/** One field: what it was, and what it becomes. */
function Change({ name, from, to, turned, secret, out, in: came }) {
  const title = name && <span className="text-slate-300">{name}: </span>;
  if (secret) return <>{title}{tr('a new one')}</>;
  if (turned) return <>{title}{turned === 'on' ? tr('turned on') : tr('turned off')}</>;
  if (out) {
    return (
      <>
        {title}
        {came.slice(0, 3).map((l) => <span key={`+${l}`} className="block text-good">+ {cut(l)}</span>)}
        {out.slice(0, 3).map((l) => <span key={`-${l}`} className="block text-bad">− {cut(l)}</span>)}
        {came.length + out.length > Math.min(3, came.length) + Math.min(3, out.length) && <span className="block">{tr('and {n} more', { n: came.length + out.length - Math.min(3, came.length) - Math.min(3, out.length) })}</span>}
      </>
    );
  }
  return <>{title}<span>{cut(from) || tr('nothing')}</span> <Icon name="right" label={tr('becomes')} /> <span className="text-slate-200">{cut(to) || tr('nothing')}</span></>;
}

/** While somebody writes, what somebody else has just done to the same thing: better now than when they save. */
function Meanwhile({ about, parts }) {
  const [since] = useState(Date.now);
  const { data } = useResource(`history:${about}:since:${since}`, () => api.historySince(about, Date.now() - since));
  const theirs = (data?.list ?? []).map((c) => ({ ...c, changes: parts ? c.changes.filter(({ what }) => parts.some((p) => what === p || what.startsWith(`${p}.`))) : c.changes })).filter((c) => c.changes.length);
  if (!theirs.length) return null;
  return <Note tone="warn" role="status"><p>{tr('Somebody else has changed this while you were writing.')}</p><TheirChanges list={theirs} /></Note>;
}

/** Who changed what meanwhile. */
export function TheirChanges({ list }) {
  return (
    <ul className="space-y-2 text-slate-300">
      {list.slice(0, 5).map((c) => (
        <li key={c.id}>
          <p className="text-note">{tr('Changed by {name}', { name: c.by })} · <Ago ts={c.at} /></p>
          <Differences changes={c.changes.slice(0, FEW)} />
        </li>
      ))}
    </ul>
  );
}

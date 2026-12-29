import { useEffect, useRef } from 'react';
import Icon from './Icon.jsx';
import { t as tr } from '../i18n.js';

// What is open is drawn again from the beginning for each one: the button that was pressed keeps the focus on the next.
let pressed = null;

/**
 * From what is open at the side of a list to the one before or after it, without closing. `ids` are in the order of the
 * list as it is seen, filters included. The two buttons answer to K and J too (`pageKeys.js`).
 */
export default function Steps({ ids, current, onGo }) {
  const again = useRef(pressed);
  const box = useRef(null);
  useEffect(() => { pressed = null; if (again.current) box.current?.querySelector(`[data-key="${again.current}"]:not(:disabled)`)?.focus(); }, []);
  const at = ids.indexOf(current);
  if (at < 0 || ids.length < 2) return null;
  const button = (to, letter, icon, label) => (
    <button
      type="button" className="btn-ghost h-7 px-1.5" data-key={letter} aria-keyshortcuts={letter} aria-label={label} title={label}
      disabled={to === undefined} data-autofocus={again.current === letter && to !== undefined ? '' : undefined} onClick={() => { pressed = letter; onGo(to); }}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <span ref={box} className="flex shrink-0 items-center gap-1" role="group" aria-label={tr('In this list')}>
      <span className="mr-1 text-note tabular-nums text-slate-500">{tr('{n} of {m}', { n: at + 1, m: ids.length })}</span>
      {button(ids[at - 1], 'k', 'chevron-up', tr('The one before'))}
      {button(ids[at + 1], 'j', 'chevron-down', tr('The next one'))}
    </span>
  );
}

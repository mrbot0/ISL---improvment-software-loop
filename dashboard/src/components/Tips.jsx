import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { stayBeside } from './beside.js';

const WAIT = 350; // of the pointer, before anything is said; the next one is said at once
const HOLD = 450; // of a finger
const ID = 'isl-tip';

/** Text that does not fit is said whole, also when nobody thought of it. */
const cut = (el) => el.matches?.('.truncate') && el.scrollWidth > el.clientWidth && !!written(el);
const written = (el) => (el.localName === 'input' ? el.value : el.textContent).trim();
/** What there is to say about the place where the pointer or the keyboard is: `[of what, the words]`. */
function about(from) {
  for (let el = from; el && el !== document.body; el = el.parentElement) {
    const title = el.getAttribute?.('title')?.trim();
    if (title && el.localName !== 'iframe') return [el, title];
    if (cut(el)) return [el, written(el)];
  }
  return null;
}

/**
 * WHAT A CONTROL DOES, AND WHY IT CANNOT NOW. The pages say it with a `title`, which the browser shows only to who has a mouse
 * and the patience of a second, in letters nobody can enlarge. Here it is shown to the pointer, to the keyboard as soon as one
 * is on it, and to a finger that stays on it. Once, for all the pages: they go on writing `title`, which is also what a screen
 * reader reads.
 */
export default function Tips() {
  const [on, setOn] = useState(null); // { el, text }
  const box = useRef(null);

  useEffect(() => {
    let timer = null;
    let last = 0; // when the one before went away
    let now = null; // { el, back }
    const hide = () => { clearTimeout(timer); if (!now) return; now.back(); now = null; last = Date.now(); setOn(null); };
    const show = (el, text) => {
      if (!el.isConnected) return;
      hide();
      now = { el, back: borrow(el, text) };
      // What is written there already, whole, would only be in the way a second time.
      if (written(el) !== text || cut(el)) setOn({ el, text });
    };

    const over = (e) => {
      if (e.pointerType === 'touch' || box.current?.contains(e.target)) return;
      if (now?.el.contains(e.target) && !about(e.target)) return; // still on it: its `title` is the one being shown
      const found = about(e.target);
      hide();
      if (found) timer = setTimeout(show, Date.now() - last < WAIT ? 0 : WAIT, ...found);
    };
    const into = (e) => {
      if (!e.target.matches?.(':focus-visible')) return;
      const found = about(e.target) ?? about([...e.target.querySelectorAll('.truncate')].find(cut));
      if (found) show(...found);
    };
    const down = (e) => { hide(); const found = e.pointerType === 'touch' && about(e.target); if (found) timer = setTimeout(show, HOLD, ...found); };
    const up = (e) => { if (e.pointerType === 'touch') clearTimeout(timer); };
    const key = (e) => { if (e.key === 'Escape') hide(); }; // the box it is in closes too: whoever presses it wants to be out, and not to press it twice
    const all = [['pointerover', over], ['pointerdown', down], ['pointerup', up], ['pointercancel', hide], ['focusin', into], ['focusout', hide], ['keydown', key], ['scroll', hide]];
    for (const [what, act] of all) document.addEventListener(what, act, true);
    window.addEventListener('hashchange', hide);
    return () => { hide(); for (const [what, act] of all) document.removeEventListener(what, act, true); window.removeEventListener('hashchange', hide); };
  }, []);

  useLayoutEffect(() => (on ? stayBeside(box.current, on.el, { middle: true }) : undefined), [on]);

  if (!on) return null;
  return (
    <div ref={box} id={ID} role="tooltip" popover="manual" className="fixed inset-auto z-[70] m-0 max-w-xs animate-fadeIn whitespace-pre-line break-words rounded-lg border border-ink-600 bg-ink-800 px-2.5 py-1.5 text-note leading-relaxed text-slate-200" style={{ boxShadow: 'var(--elev-3)' }}>
      {on.text}
    </div>
  );
}

/** Takes the `title` away while ours is shown, or there would be two, and says the same to who listens. Returns how to put it back. */
function borrow(el, text) {
  if (!el.hasAttribute('title')) return () => {};
  const title = el.getAttribute('title');
  const attribute = el.hasAttribute('aria-label') || el.textContent.trim() ? 'aria-describedby' : 'aria-label'; // it may be the only name it has
  const was = el.getAttribute(attribute);
  el.removeAttribute('title');
  if (attribute === 'aria-label') el.setAttribute(attribute, text);
  else if (el.getAttribute('aria-label') !== text) el.setAttribute(attribute, [was, ID].filter(Boolean).join(' '));
  return () => {
    if (was === null) el.removeAttribute(attribute); else el.setAttribute(attribute, was);
    if (!el.hasAttribute('title')) el.setAttribute('title', title); // or the page has written another one meanwhile
  };
}

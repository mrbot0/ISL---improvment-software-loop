import { useEffect } from 'react';
import { NOT_LOST, formOf, nameOf } from './formReading.js';
import { question } from './question.js';

/**
 * WHAT IS WRITTEN AND NOT SAVED YET.
 *
 * Leaving a page, closing a panel, going back with the browser: each of them used to throw away what somebody had been
 * writing, and none of them said so. Every way out goes through `leaving()`, which asks first when there is something to
 * lose, and only then.
 *
 * Who has something to lose is known in two ways. A form that shows what it is about to change says it by itself
 * (`useUnsaved`, in `components/Edits.jsx`). For all the others it is enough that somebody wrote in them: here one looks
 * at what a control said before it was touched, what it says now, and whether it has been sent since.
 */
const box = question(true); // with nobody to ask, one leaves
export const onLeaving = box.on;

/* ------------------------------ what was touched ----------------------------- */

const entered = new WeakMap(); // what a control said when somebody went into it
const touched = new Map(); // control → { was, typed, sent }
const valueOf = (el) => (el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? '1' : '') : el.value);
const TRIFLES = /^(search|password|file|hidden|range|button|submit)$/;
const counts = (el) => el?.matches?.('input, select, textarea') && !TRIFLES.test(el.type) && !el.readOnly && (el.tagName === 'TEXTAREA' || !!el.closest('form')) && !el.closest(NOT_LOST);
/** Still there as they wrote it: what the page itself put in its place meanwhile is not theirs to lose. */
const lost = (el, t) => { const now = valueOf(el); return el.isConnected && now === t.typed && now !== t.was && now !== t.sent; };

/* ---------------------------- the forms that say it --------------------------- */

const forms = new Set(); // { form, about, parts, since, left, saved }

/**
 * A form with changes in it. `about` is what it changes, as in the history of the changes (`rules:checks`), and `parts` which
 * part of that: with them the server can tell when somebody else has changed the same thing meanwhile. `saved` is called
 * when a request that left from this form went well.
 */
export function useUnsaved(changed, place, { about = null, parts = null, saved } = {}) {
  const which = parts?.join();
  useEffect(() => {
    if (!changed) return undefined;
    const f = { form: formOf(place.current), about, parts, since: Date.now(), left: false, saved };
    forms.add(f);
    return () => { forms.delete(f); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changed, about, which]);
}

const within = (el, where) => !where || (typeof where === 'string' ? !!el?.closest(where) : where.contains(el));
/** The names of what would be lost in `where`: an element, a selector, or nothing for the whole page. */
export function unsaved(where) {
  const said = [...forms].filter((f) => !f.left && f.form?.isConnected && within(f.form, where));
  for (const [el] of touched) if (!el.isConnected) touched.delete(el);
  const written = [...touched].filter(([el, t]) => lost(el, t) && within(el, where) && ![...forms].some((f) => f.form === formOf(el)));
  return [...new Set([...said.map(() => ''), ...written.map(([el]) => nameOf(el))])];
}
/** They said that it can go, or it is no longer theirs. */
export function letGo(where) {
  for (const f of forms) if (within(f.form, where)) f.left = true;
  for (const [el] of touched) if (within(el, where)) touched.delete(el);
}

/** Does `then`, at once when nothing would be lost, and otherwise only if they say so. */
export function leaving(then, where) {
  const names = unsaved(where);
  if (!names.length) return then();
  box.ask(names.filter(Boolean)).then((yes) => { if (yes) { letGo(where); then(); } });
  return undefined;
}

/* ------------------------------- what is sent -------------------------------- */

let pressed = null; // the form of the last thing pressed: a request that leaves now leaves from there

/** A request that changes something is about to leave. `arrived` is called when it went well: what was written is saved. */
export function sending() {
  const from = pressed?.isConnected ? pressed : null;
  const told = [...touched.keys()].filter((el) => (from ? from.contains(el) : !formOf(el))).map((el) => [el, valueOf(el)]);
  const f = from && [...forms].find((x) => x.form === from);
  return {
    form: from,
    writing: f?.about ? `${f.about} ${Date.now() - f.since}` : null,
    /** Of what the others did, what touches the same thing. */
    same: (list) => (!f?.parts ? list : list.map((c) => ({ ...c, changes: c.changes.filter(({ what }) => f.parts.some((p) => what === p || what.startsWith(`${p}.`))) })).filter((c) => c.changes.length)),
    arrived() {
      for (const [el, value] of told) if (touched.has(el)) touched.get(el).sent = value;
      f?.saved?.();
    },
  };
}

/* ---------------------------------- the page --------------------------------- */

function watch() {
  const early = { capture: true };
  document.addEventListener('focusin', ({ target: el }) => { if (counts(el) && !touched.has(el)) entered.set(el, valueOf(el)); }, early);
  const written = ({ target: el }) => {
    if (!counts(el)) return;
    for (const f of forms) if (f.form === formOf(el)) f.left = false; // they stayed, and went on writing
    if (!touched.has(el)) touched.set(el, { was: entered.get(el) ?? (el.type === 'checkbox' || el.type === 'radio' ? (el.checked ? '' : '1') : el.tagName === 'SELECT' ? undefined : el.defaultValue) });
    const t = touched.get(el);
    t.typed = valueOf(el);
    setTimeout(() => { t.typed = valueOf(el); }); // a field may correct what is typed: in capital letters, without spaces
  };
  document.addEventListener('input', written, early);
  document.addEventListener('change', written, early);
  // A box that only asks for a yes is about the form that opened it.
  const press = ({ target: el }) => { if (el?.closest && !el.closest('[data-asks]')) pressed = formOf(el); };
  for (const what of ['pointerdown', 'click', 'keydown', 'submit']) document.addEventListener(what, press, early);

  window.addEventListener('beforeunload', (e) => { if (unsaved().length) { e.preventDefault(); e.returnValue = ''; } });

  /**
   * Back and forward, and an address typed by hand, have already happened when the page hears of them. The address goes back to
   * the one of what is on the page, nobody else is told, and it changes again when they say so.
   */
  window.addEventListener('hashchange', (e) => {
    if (!box.canAsk() || !unsaved().length) return;
    e.stopImmediatePropagation();
    const to = location.hash;
    history.replaceState(history.state, '', e.oldURL || location.pathname + location.search);
    leaving(() => { location.hash = to; });
  }, early);
}
if (typeof document !== 'undefined') watch(); // a program can ask the server with `api.js` too, without a page

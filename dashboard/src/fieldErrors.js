import { day, dayStart } from './dates.js';
import { formOf, nameOf } from './formReading.js';
import { getLocale, t as tr } from './i18n.js';

/**
 * WHAT IS WRONG, UNDER THE FIELD WHERE IT IS WRONG.
 *
 * The browser says it in a small cloud of its own, in the language of the browser, one field at a time, and it goes away by itself.
 * The server said it in a message in a corner. Here both are written under the field, stay until it is put right, and
 * are read out to who does not see them. Once, for every form: they go on writing `required`, `min`, `type="email"`.
 */
const told = new Map(); // control → { note, by: 'page' | 'server', value, was }
let n = 0;

/* ----------------------------------- the words ---------------------------------- */

const num = (n) => n.toLocaleString(getLocale());
const isDate = (el) => el.type === 'date' || el.type === 'datetime-local';
const limit = (el, v) => (isDate(el) ? day(dayStart(v.slice(0, 10))) : num(Number(v)));

/** Why a control is not right, in our words. `data-wrong` on it says better than anybody what was expected there. */
export function whyWrong(el) {
  const v = el.validity;
  if (!v || v.valid) return null;
  if (v.badInput) return isDate(el) ? tr('Write a whole date.') : tr('Write a number.');
  if (v.valueMissing) return el.tagName === 'SELECT' || el.getAttribute('role') === 'combobox' || el.type === 'radio' ? tr('Choose one.') : el.type === 'checkbox' ? tr('This has to be on to go on.') : tr('This cannot be empty.');
  if (el.dataset.wrong) return el.dataset.wrong;
  if (v.typeMismatch) return el.type === 'email' ? tr('Write an email address, like name@example.com.') : tr('Write a whole address, with https:// in front.');
  if (v.tooShort) return tr('At least {n} characters: here there are {m}.', { n: el.minLength, m: el.value.length });
  if (v.tooLong) return tr('{n} characters at most.', { n: el.maxLength });
  if (v.rangeUnderflow) return isDate(el) ? tr('Not before {when}.', { when: limit(el, el.min) }) : tr('Not less than {n}.', { n: limit(el, el.min) });
  if (v.rangeOverflow) return isDate(el) ? tr('Not after {when}.', { when: limit(el, el.max) }) : tr('Not more than {n}.', { n: limit(el, el.max) });
  if (v.stepMismatch) return !el.step || el.step === '1' ? tr('Write a whole number.') : tr('It goes by steps of {n}.', { n: num(Number(el.step)) });
  return v.customError ? el.validationMessage : tr('This is not written the way it has to be.');
}

/* ---------------------------------- on the page --------------------------------- */

/** After the control, or after what holds it when it is in a row with something else: a button, a sign, its name. */
function placeFor(el) {
  let at = el.closest('[data-field]') ?? el;
  for (let up = at.parentElement; up && up.tagName !== 'FORM'; up = at.parentElement) {
    const { display, flexDirection, flexWrap } = getComputedStyle(up);
    if (!/flex/.test(display) || flexDirection.startsWith('column') || flexWrap.startsWith('wrap')) break;
    at = up;
  }
  return at;
}

export function forget(el) {
  const t = told.get(el);
  if (!t) return;
  told.delete(el);
  t.note.remove();
  el.removeAttribute('aria-invalid');
  if (t.was) el.setAttribute('aria-describedby', t.was); else el.removeAttribute('aria-describedby');
}
export function tell(el, words, by = 'page') {
  forget(el);
  const note = document.createElement('span');
  note.id = `wrong-${++n}`;
  note.className = 'field-wrong';
  // It is often inside the label, and would become part of the name of the field: it is read as what the field is described by.
  note.setAttribute('aria-hidden', 'true');
  note.textContent = words;
  placeFor(el).after(note);
  const was = el.getAttribute('aria-describedby');
  told.set(el, { note, by, was, value: el.value });
  el.setAttribute('aria-invalid', 'true');
  el.setAttribute('aria-describedby', [was, note.id].filter(Boolean).join(' '));
  gone?.observe(document.body, { childList: true, subtree: true });
}
/** A field that goes away takes with it what was written under it. */
const gone = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => {
  for (const el of [...told.keys()]) if (!el.isConnected) forget(el);
  if (!told.size) gone.disconnect();
});
const goTo = (el) => { el.focus({ preventScroll: true }); el.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); };

/**
 * The server says that `field`, as the request calls it, is not right. The control is the one with that name, or the only one that
 * holds what was sent under it. Returns whether it was found: otherwise it has to be said somewhere else.
 */
export function refused(form, body, field, words) {
  if (!form?.isConnected || typeof field !== 'string') return false;
  const all = [...form.querySelectorAll('input, select, textarea')].filter((el) => !el.disabled && !/^(hidden|file|checkbox|radio)$/.test(el.type));
  const sent = [body?.[field]].flat().join('\n').trim();
  const holds = sent ? all.filter((el) => el.value.trim() === sent) : [];
  const el = all.find((x) => x.name === field) ?? (holds.length === 1 ? holds[0] : null);
  if (!el) return false;
  tell(el, words, 'server');
  goTo(el);
  return true;
}

/** For who does not see the page and has gone on already: the field they are in now says nothing of the one before. */
let speaker = null;
function aloud(words) {
  if (!speaker?.isConnected) {
    speaker = Object.assign(document.createElement('div'), { className: 'sr-only' });
    speaker.setAttribute('role', 'status');
    document.body.append(speaker);
  }
  speaker.textContent = words;
}

/** What was put right goes away. What the server said was about what was there before. */
function lookAgain() {
  for (const [el, t] of [...told]) {
    const why = t.by === 'server' ? (el.value === t.value ? t.note.textContent : null) : whyWrong(el);
    if (!why) forget(el);
    else if (why !== t.note.textContent) t.note.textContent = why;
  }
}

/* ------------------------------------ the page ----------------------------------- */

function watch() {
  const early = { capture: true };
  let first = null;
  // The browser tells each control that is not right, one after the other, when the form is about to be sent.
  document.addEventListener('invalid', (e) => {
    const el = e.target;
    e.preventDefault();
    tell(el, whyWrong(el));
    if (!first) { first = el; setTimeout(() => { const to = first; first = null; if (to.isConnected) goTo(to); }); }
  }, early);
  for (const what of ['input', 'change']) document.addEventListener(what, lookAgain, early);
  // A list of ours, or a button that fills a field in, writes in it and nobody hears of it.
  for (const what of ['click', 'keyup', 'focusout']) document.addEventListener(what, () => { if (told.size) setTimeout(lookAgain); }, early);
  // On the way out of a field, and only of what was written: an empty one may be on the way to be filled.
  document.addEventListener('focusout', ({ target: el }) => { if (el.value && el.closest?.('form:not([novalidate])') && !told.has(el)) { const why = whyWrong(el); if (why) { tell(el, why); aloud(`${nameOf(el)}: ${why}`); } } }, early);
  // It is leaving, so there is nothing the page finds wrong in it: what the server said was about the time before.
  document.addEventListener('submit', ({ target }) => { for (const el of [...told.keys()]) if (formOf(el) === target) forget(el); }, early);
  document.addEventListener('reset', ({ target }) => { for (const el of [...told.keys()]) if (formOf(el) === target) forget(el); }, early);
}
if (typeof document !== 'undefined') watch();

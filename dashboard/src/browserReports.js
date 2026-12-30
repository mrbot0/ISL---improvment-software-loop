import { isStaleChunkError } from './lazyView.js';

/**
 * WHAT GOES WRONG HERE, SAID TO WHO LOOKS AFTER ISL.
 *
 * An error nobody caught, a page that took long to open, an answer that kept somebody waiting, a page that stood still. What it
 * was, on which page and how long: what was written on it is left out. They are told together, every now and then, and when the page
 * is left. If the company does not want them, the server says so and nothing more is sent.
 */
const TELL_EVERY = 10_000;
const AGAIN_AFTER = 60_000; // the same thing, from this page
export const SLOW = { opening: 4000, answer: 4000, freeze: 700 };
const LONGEST = 60_000; // more than this and it was the computer that slept, or it never opened
const MOST = 20;

let send = null; // nothing is told until somebody is in
let waiting = [];
let timer = null;
const told = new Map();
const pageNow = () => /^#\/?([a-z][a-z-]*)/.exec(location.hash)?.[1] ?? 'overview';

function tell(leaving = false) {
  clearTimeout(timer);
  timer = null;
  const reports = waiting.splice(0, MOST);
  if (!reports.length || !send) return;
  send(reports, leaving).then((r) => { if (r?.on === false) stop(); }, () => { /* it is not worth another error */ });
}

/** @param {'error'|'opening'|'answer'|'freeze'} kind */
export function report(kind, { what = '', detail = '', ms = 0, page = pageNow() } = {}) {
  if (!send || waiting.length >= MOST) return;
  const same = `${kind} ${page} ${what}`;
  if (Date.now() - (told.get(same) ?? -Infinity) < AGAIN_AFTER) return;
  if (told.size > 200) told.clear();
  told.set(same, Date.now());
  waiting.push({ kind, page, what: String(what).slice(0, 400), detail: String(detail).slice(0, 2000), ms: Math.round(ms) });
  timer ??= setTimeout(tell, TELL_EVERY);
}

/** Not every error is a defect: what the server refused has been said on the page, and a page of before the update loads itself again. */
const known = (e) => !!e && (e.status || e.unreachable || e.name === 'AbortError' || isStaleChunkError(e));
export function reportError(error, more = '') {
  if (known(error)) return;
  report('error', { what: String(error?.message || error).split('\n')[0], detail: [error?.stack, more].filter(Boolean).join('\n') });
}

/** An answer as it was waited for here, the network included. What is asked to be done may take its time: only what is read counts. */
export async function timed(url, options, asking) {
  if (!send || (options?.method ?? 'GET') !== 'GET') return asking();
  const begun = performance.now();
  const seen = !document.hidden;
  const answer = await asking();
  const ms = performance.now() - begun;
  if (ms > SLOW.answer && ms < LONGEST * 5 && seen && !document.hidden) report('answer', { what: url, ms });
  return answer;
}

/** From when a page was asked for until there is something to read in it. */
let opening = null;
export function opened(page) {
  clearInterval(opening);
  if (!send || document.hidden) return;
  const begun = performance.now();
  opening = setInterval(() => {
    const ms = performance.now() - begun;
    if (ms < LONGEST && !document.hidden && document.querySelector('main .skeleton')) return;
    clearInterval(opening);
    if (ms > SLOW.opening && ms < LONGEST + 5000 && !document.hidden) report('opening', { page, ms });
  }, 250);
}

let undo = [];
export function stop() {
  undo.forEach((f) => f());
  undo = [];
  send = null;
  waiting = [];
  clearTimeout(timer);
  clearInterval(opening);
  timer = null;
}

/** From when somebody is in, until they leave. */
export function start(how) {
  stop();
  send = how;
  const on = (where, what, f) => { where.addEventListener(what, f); undo.push(() => where.removeEventListener(what, f)); };
  on(window, 'error', (e) => { if (e.error || e.message) reportError(e.error ?? e.message, e.error ? '' : `${e.filename}:${e.lineno}`); });
  on(window, 'unhandledrejection', (e) => reportError(e.reason));
  on(document, 'visibilitychange', () => { if (document.hidden) tell(true); });
  if (typeof PerformanceObserver === 'function' && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
    const watch = new PerformanceObserver((list) => { for (const { duration } of list.getEntries()) if (duration > SLOW.freeze && duration < LONGEST && !document.hidden) report('freeze', { ms: duration }); });
    watch.observe({ type: 'longtask' });
    undo.push(() => watch.disconnect());
  }
  return stop;
}

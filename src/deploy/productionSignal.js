import { ACTIVE_PROJECT_ID } from '../config.js';
import { safeText } from '../connect/errorReport.js';
import { errorSources } from '../connect/trackers.js';
import { KINDS } from '../connect/trackerKinds.js';
import { db } from '../db.js';

/**
 * WHAT PRODUCTION SAYS ABOUT A RELEASE.
 *
 * How many errors the running application has had since the release, against the same stretch of time before it, and
 * which ones nobody had ever seen. It is asked to the services the company already counts them with (`trackerErrors.js`).
 *
 * The clock starts at the release, and the application is the new one only when it has been installed: whoever takes
 * twenty minutes to install has to watch for longer than that. It stops at the next release: from there on the errors are
 * of that one, and two releases would go back for the fault of one.
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Right after an installation there are always some: connections that were cut, pages that were open. */
const SETTLES = 5 * MINUTE;
const EVERY = 5 * MINUTE;
const TIMES_MORE = 2;
const answers = new Map(); // project and release → what was said the last time, and when
const perHour = (n, ms) => Math.round((n / (ms / HOUR)) * 10) / 10;

async function ask(t, dep, until) {
  const kind = KINDS[t.kind];
  const since = until - dep.ts;
  const span = Math.max(since, HOUR);
  const [after, before, fresh] = await Promise.all([kind.count(t, dep.ts, until), kind.count(t, dep.ts - span, dep.ts), kind.fresh(t, dep.ts)]);
  const safe = safeText();
  const news = fresh.filter((e) => e.times >= t.least && e.firstSeen < until);
  const [now_, was] = [perHour(after, since), perHour(before, span)];
  const reasons = [];
  if (after >= t.least && now_ > was * TIMES_MORE) reasons.push(`${now_} errors an hour in production since the release, and ${was} before it`);
  // What an error says was often typed by a visitor, and the reasons are read by the agents: here only how many.
  if (news.length) reasons.push(`${news.length} kind(s) of error in production that nobody had seen before the release, ${news.reduce((n, e) => n + e.times, 0)} times`);
  return { name: `${kind.name} ${t.place}`, perHour: now_, before: was, errors: after, news: news.slice(0, 5).map((e) => ({ title: safe(e.title, 160), url: e.url, times: e.times })), reasons };
}

/**
 * @returns {Promise<null | {read: object[], unread: {name: string, why: string}[], reasons: string[]}>}  null when nothing
 *   counts the errors of this project, or when it is too early to say
 */
export async function productionSince(dep, { now = Date.now(), again = false } = {}) {
  const sources = errorSources();
  if (!sources.length || now - dep.ts < SETTLES) return null;
  const until = db.prepare('SELECT MIN(ts) AS at FROM deployments WHERE id > ?').get(dep.id).at ?? now;
  if (until - dep.ts < SETTLES) return { read: [], unread: [{ name: 'production', why: 'another release came right after this one' }], reasons: [] };
  const key = `${ACTIVE_PROJECT_ID}:${dep.id}`;
  const last = answers.get(key);
  // The last word is asked at the end of the watch, whenever the one before it was.
  if (last && !again && now - last.at < EVERY && now < dep.bake_until) return last.answer;
  const all = await Promise.all(sources.map((t) => (t.lost ? Promise.reject(new Error(t.lost)) : ask(t, dep, until)).catch((err) => ({ name: `${KINDS[t.kind].name} ${t.place}`, why: String(err.message).slice(0, 200) }))));
  const answer = { read: all.filter((a) => !a.why), unread: all.filter((a) => a.why), reasons: all.flatMap((a) => a.reasons ?? []) };
  if (answers.size > 50) answers.clear();
  answers.set(key, { at: now, answer });
  return answer;
}

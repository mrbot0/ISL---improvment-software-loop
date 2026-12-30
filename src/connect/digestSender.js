import { getSetting, setSetting } from '../db.js';
import { buildDigest } from '../iteration/digest.js';
import { log } from '../logger.js';
import { dispatchWebhook, listWebhooks } from './webhooks.js';

/**
 * THE SUMMARY THAT ARRIVES BY ITSELF.
 *
 * Every day, or once a week, at an hour somebody chose, the addresses that asked for the summary receive it. If ISL
 * was off at that hour it is sent when it comes back: late is better than a day that nobody hears about.
 */
const lg = log.for('digest');
const HOUR = 3_600_000;
const KEY = 'digest.sending';
const OFF = { every: 'never', hour: 8, weekday: 1, since: 0, sent: 0 };

export const digestSending = () => {
  const { every, hour, weekday, sent } = { ...OFF, ...getSetting(KEY, null) };
  return { every, hour, weekday, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, sent: sent || null, listeners: listWebhooks().filter((h) => h.enabled && h.events.includes('digest')).length };
};
export function setDigestSending({ every, hour, weekday } = {}, now = Date.now()) {
  const next = { ...OFF, ...getSetting(KEY, null) };
  const whole = (v, most) => Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= most;
  if (every !== undefined) next.every = every;
  if (hour !== undefined) next.hour = Number(hour);
  if (weekday !== undefined) next.weekday = Number(weekday);
  if (!['never', 'day', 'week'].includes(next.every) || !whole(next.hour, 23) || !whole(next.weekday, 6)) throw Object.assign(new Error('Choose never, every day or every week, an hour from 0 to 23 and a day of the week'), { status: 400 });
  setSetting(KEY, { ...next, since: now }); // the hours that passed before this choice are nobody's
  return digestSending();
}

/** The last moment, up to now, when it should have been sent. In the hours of this machine. */
export function lastMoment({ every, hour, weekday }, now = Date.now()) {
  const d = new Date(now);
  d.setHours(hour, 0, 0, 0);
  if (d.getTime() > now) d.setDate(d.getDate() - 1);
  if (every === 'week') while (d.getDay() !== weekday) d.setDate(d.getDate() - 1);
  return d.getTime();
}


/** The summary as a title and a few lines, each a sentence that can be said in another language. */
export function digestMessage(every, since) {
  const d = buildDigest({ hours: every === 'week' ? 168 : 24, since });
  const { counts: c, health, arrived } = d;
  const critical = d.dependencies?.totals?.critical || 0;
  return {
    title: every === 'week' ? 'What happened this week' : 'What happened in the last day',
    lines: [
      c.committed ? (c.committed === 1 ? '1 change was applied.' : `${c.committed} changes were applied.`) : 'No change was applied.',
      c.blocked > 0 && (c.blocked === 1 ? '1 change was undone because it did not pass the checks.' : `${c.blocked} changes were undone because they did not pass the checks.`),
      c.errored > 0 && (c.errored === 1 ? '1 run stopped with an error.' : `${c.errored} runs stopped with an error.`),
      ...d.highlights.slice(0, 5).map((h) => `· ${h.title}`),
      d.highlights.length > 5 && `· and ${d.highlights.length - 5} more`,
      arrived.proposals > 0 && (arrived.proposals === 1 ? '1 new proposal.' : `${arrived.proposals} new proposals.`),
      health && `The health of the code is ${health.score} out of 100.`,
      critical > 0 && (critical === 1 ? '1 critical vulnerability to fix.' : `${critical} critical vulnerabilities to fix.`),
    ].filter(Boolean),
  };
}

let sending = false;
/** @returns {Promise<number>} how many addresses were told */
export async function sendDigestIfDue(now = Date.now()) {
  const s = { ...OFF, ...getSetting(KEY, null) };
  if (s.every === 'never' || sending) return 0;
  const due = lastMoment(s, now);
  if (due <= s.since || due <= s.sent || !digestSending().listeners) return 0;
  sending = true;
  try {
    // Written before it leaves: one that fails is tried again by itself, and nobody receives the same day twice.
    setSetting(KEY, { ...s, sent: now });
    return await dispatchWebhook('digest', digestMessage(s.every, Math.max(s.sent, now - (s.every === 'week' ? 7 : 1) * 24 * HOUR)));
  } finally { sending = false; }
}

export function startDigestSending() {
  setInterval(() => { try { sendDigestIfDue().catch((e) => lg.warn(`the summary was not sent: ${e.message}`)); } catch { /* no project is open */ } }, 60_000).unref();
}

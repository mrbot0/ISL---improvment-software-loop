import crypto from 'node:crypto';
import { emit } from '../bus.js';
import { audit, getPlatformSetting, setPlatformSetting } from './platformDb.js';
import { ofField } from '../core/ofField.js';

/**
 * WHAT THE COMPANY HAS TO SAY TO EVERYBODY WHO OPENS ISL.
 *
 * "On Saturday it is off from eight to ten" used to go in an email, read by who was not concerned. Here it is at the top
 * of every page, from the hour it is written for until the hour it ends, and it goes away by itself.
 */
const KEY = 'company.notices';
const MOST = 20;
const LONGEST = 400;
const YEAR = 366 * 86_400_000;
const KEPT = 30 * 86_400_000; // after it has ended, for who wants to write it again
const TONES = ['info', 'warn', 'bad'];
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const kept = () => { const list = getPlatformSetting(KEY, []); return Array.isArray(list) ? list : []; };
const ended = (n, now) => n.until !== null && n.until <= now;
const shown = (n, now) => n.from <= now && !ended(n, now);

/** For everybody: what there is now, and in how long it will be something else, so that a page does not have to keep asking. */
export function noticesNow(now = Date.now()) {
  const all = kept();
  const next = Math.min(...all.flatMap((n) => [n.from, n.until ?? Infinity]).filter((t) => t > now));
  return { list: all.filter((n) => shown(n, now)).map(({ id, text, tone, link, until }) => ({ id, text, tone, link, until })), changesIn: Number.isFinite(next) ? next - now : null };
}

/** For who writes them: also the ones to come, and the ones that ended lately. */
export const allNotices = (now = Date.now()) => ({
  list: kept().map((n) => ({ ...n, state: ended(n, now) ? 'ended' : n.from > now ? 'waiting' : 'shown' })).sort((a, b) => b.from - a.from), longest: LONGEST,
});

const hour = (v, otherwise) => {
  if (v === undefined || v === null || v === '') return otherwise;
  const at = Number(v);
  if (!Number.isFinite(at) || Math.abs(at - Date.now()) > YEAR) throw fail('Choose a day within a year.');
  return at;
};

function checked(body, was) {
  const text = String(body.text ?? was?.text ?? '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!text) throw ofField('text', fail('Write the message.'));
  if (text.length > LONGEST) throw ofField('text', fail('The message is too long: 400 characters at most.'));
  const tone = body.tone ?? was?.tone ?? 'info';
  if (!TONES.includes(tone)) throw fail('Choose how much it weighs.');
  const link = String(body.link ?? was?.link ?? '').trim();
  if (link && !/^https:\/\/[^\s<>"']{3,500}$/.test(link)) throw ofField('link', fail('An address begins with https://'));
  const from = hour(body.from, was?.from ?? Date.now());
  const until = 'until' in body || !was ? hour(body.until, null) : was.until;
  if (until !== null && until <= from) throw ofField('until', fail('It ends before it begins.'));
  if (until !== null && until <= Date.now()) throw ofField('until', fail('It has already ended: choose another hour.'));
  return { text, tone, link: link || null, from, until };
}

function put(list, action, { by, target }) {
  setPlatformSetting(KEY, list);
  audit(action, { actor: by, target });
  emit('company.notice', {});
  return allNotices();
}

export function saveNotice(id, body = {}, { by }) {
  const now = Date.now();
  const list = kept().filter((n) => !ended(n, now - KEPT) || n.id === id);
  const was = id ? list.find((n) => n.id === id) : null;
  if (id && !was) throw fail('This message is no longer there.', 404);
  if (!was && list.length >= MOST) throw fail('There are twenty messages already: take away one that is not needed.', 409);
  const next = { id: was?.id ?? crypto.randomBytes(6).toString('hex'), ...checked(body, was), by, at: now };
  // Other words are another message: whoever had put the first one away has not read them.
  if (was && was.text !== next.text) next.id = crypto.randomBytes(6).toString('hex');
  return put(was ? list.map((n) => (n === was ? next : n)) : [...list, next], was ? 'notice.changed' : 'notice.written', { by, target: next.text.slice(0, 80) });
}

export function removeNotice(id, { by }) {
  const list = kept();
  const was = list.find((n) => n.id === id);
  if (!was) throw fail('This message is no longer there.', 404);
  return put(list.filter((n) => n !== was), 'notice.removed', { by, target: was.text.slice(0, 80) });
}

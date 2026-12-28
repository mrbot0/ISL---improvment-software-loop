import { db, registerSchema } from '../db.js';
import { getUserPrefs } from './platformDb.js';

/**
 * WHAT ONE PERSON HAS READ, AND WHAT THEY WANT TO BE TOLD.
 *
 * The notifications belong to the project and are the same for everybody; having read them does not. Until now
 * one person opening the page put out the badge of all the others, who then never saw the warning.
 *
 * Reading is always "up to here", so one number for each person is enough. `notifications.read` stays, and means
 * that somebody has read it: the clean-up may delete those.
 */
registerSchema(() => db.exec(`
CREATE TABLE IF NOT EXISTS notification_reads (
  user_id TEXT PRIMARY KEY,
  up_to   INTEGER NOT NULL,
  ts      INTEGER NOT NULL
);`));

/** Who has no mark of their own yet starts from what was already read by somebody. */
const readUpTo = (userId) => db.prepare('SELECT up_to FROM notification_reads WHERE user_id = ?').get(String(userId ?? ''))?.up_to
  ?? db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM notifications WHERE read = 1').get().id;

/** The kinds this person asked not to be told about. */
const mutedBy = (userId) => getUserPrefs(userId).quiet?.kinds || [];

export function noticesFor(user, limit = 30) {
  const upTo = readUpTo(user?.id);
  const muted = mutedBy(user?.id);
  const me = String(user?.id ?? '');
  const list = db.prepare('SELECT * FROM notifications WHERE (for_user IS NULL OR for_user = ?) ORDER BY id DESC LIMIT ?').all(me, limit).map((r) => ({
    id: r.id, ts: r.ts, kind: r.kind, severity: r.severity, title: r.title, body: r.body, link: r.link, read: r.id <= upTo, ...(r.for_user ? { onlyYou: true } : {}),
  }));
  const unread = db.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE id > ? AND (for_user IS NULL OR for_user = ?)${muted.length ? ` AND kind NOT IN (${muted.map(() => '?').join(', ')})` : ''}`)
    .get(upTo, me, ...muted).n;
  return { list, unread };
}

/** Everything there is now has been read by this person. @returns how many were new to them */
export function readNotices(user) {
  const before = readUpTo(user?.id);
  const { id } = db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM notifications').get();
  db.prepare('INSERT INTO notification_reads (user_id, up_to, ts) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET up_to = excluded.up_to, ts = excluded.ts')
    .run(String(user?.id ?? ''), id, Date.now());
  // One for somebody else is not read until they have read it.
  const me = String(user?.id ?? '');
  db.prepare('UPDATE notifications SET read = 1 WHERE read = 0 AND id <= ? AND (for_user IS NULL OR for_user = ?)').run(id, me);
  return db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE id > ? AND id <= ? AND (for_user IS NULL OR for_user = ?)').get(before, id, me).n;
}

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** Is this one of the hours when this person wants silence? They may go past midnight. Without a time zone, it is the one of this machine. */
export function isSilent(quiet, date = new Date(), timeZone = undefined) {
  if (!quiet?.from || !quiet?.to || quiet.from === quiet.to) return false;
  const now = minutes(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: timeZone || undefined }).format(date));
  const [from, to] = [minutes(quiet.from), minutes(quiet.to)];
  return from < to ? now >= from && now < to : now >= from || now < to;
}

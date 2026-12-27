import { db, registerSchema } from '../db.js';
import { aboutOf } from './actions.js';
import { decidedBy, precedence } from './policy.js';

/**
 * AN ADVICE HAS A LIFE.
 *
 * A manager used to repeat the same line at every event, to nobody in particular. Now a line is one thing: it can be
 * followed (its button does it), put off, or closed with a reason, and it is remembered. And it is measured: when what
 * it was about goes away after somebody followed it, it was right; when it is still there two days later, it was not.
 *
 * The numbers in a sentence change at every event and the advice does not, so they are not part of what it is about.
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS manager_advice (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    manager    TEXT NOT NULL,
    topic      TEXT NOT NULL,                -- what it is about: the same advice with other numbers is the same row
    text       TEXT NOT NULL,
    action     TEXT,                         -- JSON { do, … }: what its button does
    status     TEXT NOT NULL DEFAULT 'open', -- open | postponed | closed | followed
    reason     TEXT,                         -- why it was put off or closed
    until      INTEGER,                      -- put off until then
    decided_by TEXT,
    decided_at INTEGER,
    followed   INTEGER NOT NULL DEFAULT 0,   -- how many times somebody did it
    solved     INTEGER NOT NULL DEFAULT 0,   -- how many times that was enough
    first_seen INTEGER NOT NULL,
    last_seen  INTEGER NOT NULL,
    ended_at   INTEGER,                      -- when the manager stopped saying it
    UNIQUE (manager, topic)
  );
  `);
});

const DAY = 86_400_000;
const TIME_TO_WORK = 2 * DAY; //   after this, a followed advice that is still true did not help
const NEW_AGAIN = 7 * DAY; //      gone for this long: if it comes back it is a new problem, whatever was decided then
const TOUCH_MS = 10 * 60_000;

export const topicOf = (text) => String(text).replace(/“[^”]*”/g, '“”').replace(/\d+(?:[.,]\d+)*/g, '#').slice(0, 200);
const asAdvice = (a) => (typeof a === 'string' ? { text: a } : a);
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

/**
 * What a manager advises now. Writes down what is new and what is over.
 * @returns the ones a person should still see, with the id their buttons need
 */
export function noteAdvice(manager, given, now = Date.now()) {
  const said = given.filter(Boolean).map(asAdvice).filter((a) => a.text);
  let rows;
  try { rows = db.prepare('SELECT * FROM manager_advice WHERE manager = ?').all(manager); } catch { return said; } // no project open
  const known = new Map(rows.map((r) => [r.topic, r]));
  const shown = [];
  for (const a of said) {
    const topic = a.topic ?? topicOf(a.text);
    const action = a.action ? JSON.stringify(a.action) : null;
    const r = known.get(topic);
    known.delete(topic);
    if (!r) {
      if (shown.some((s) => s.topic === topic)) continue;
      const { lastInsertRowid } = db.prepare('INSERT INTO manager_advice (manager, topic, text, action, first_seen, last_seen) VALUES (?, ?, ?, ?, ?, ?)').run(manager, topic, a.text, action, now, now);
      shown.push({ id: Number(lastInsertRowid), topic, text: a.text, action: a.action ?? null, since: now });
      continue;
    }
    const again = !!r.ended_at && now - r.ended_at > NEW_AGAIN;
    const didNotHelp = r.status === 'followed' && (r.ended_at || now - r.decided_at > TIME_TO_WORK);
    const isBack = r.status !== 'open' && (again || didNotHelp || (r.status === 'postponed' && r.until <= now));
    const status = isBack ? 'open' : r.status;
    const since = again ? now : r.first_seen;
    if (status !== r.status || since !== r.first_seen || r.ended_at || r.text !== a.text || r.action !== action || now - r.last_seen > TOUCH_MS) {
      db.prepare('UPDATE manager_advice SET status = ?, text = ?, action = ?, first_seen = ?, last_seen = ?, ended_at = NULL WHERE id = ?').run(status, a.text, action, since, now, r.id);
    }
    if (status === 'open') shown.push({ id: r.id, topic, text: a.text, action: a.action ?? null, since });
  }
  for (const r of known.values()) {
    if (!r.ended_at) db.prepare("UPDATE manager_advice SET ended_at = ?, solved = solved + (status = 'followed') WHERE id = ?").run(now, r.id);
  }
  return shown;
}

const shape = (r) => r && {
  id: r.id, manager: r.manager, text: r.text, action: parse(r.action), status: r.status, reason: r.reason, until: r.until, by: r.decided_by,
  decidedAt: r.decided_at, followed: r.followed, solved: r.solved, since: r.first_seen, lastSeen: r.last_seen, endedAt: r.ended_at,
};
export const getAdvice = (id) => shape(db.prepare('SELECT * FROM manager_advice WHERE id = ?').get(Number(id)));

export function listAdvice({ manager = null, current = false, limit = 60 } = {}) {
  return db.prepare(`SELECT * FROM manager_advice WHERE (? IS NULL OR manager = ?) ${current ? 'AND ended_at IS NULL' : ''} ORDER BY last_seen DESC, id DESC LIMIT ?`)
    .all(manager, manager, limit).map(shape);
}

const DECISIONS = { follow: 'followed', postpone: 'postponed', close: 'closed', reopen: 'open' };
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

/** What a person decided. Doing what the advice says is up to the caller, before this. */
export function decideAdvice(id, { decision, reason = '', days = 7, by = 'operator' } = {}, now = Date.now()) {
  const status = Object.hasOwn(DECISIONS, decision) ? DECISIONS[decision] : null;
  if (!status) throw bad(`an advice can be: ${Object.keys(DECISIONS).join(', ')}`);
  const a = getAdvice(id);
  if (!a) throw bad(`there is no advice #${id}`, 404);
  const why = String(reason || '').trim().slice(0, 300);
  if (decision === 'close' && !why) throw bad('say why you close it: the manager keeps the reason');
  const n = Number(days);
  if (decision === 'postpone' && !(n >= 1 && n <= 365)) throw bad('it can be put off for 1 to 365 days');
  db.prepare('UPDATE manager_advice SET status = ?, reason = ?, until = ?, decided_by = ?, decided_at = ?, followed = followed + ? WHERE id = ?')
    .run(status, why || null, decision === 'postpone' ? now + n * DAY : null, by, now, decision === 'follow' ? 1 : 0, a.id);
  return getAdvice(id);
}

/**
 * Two managers that want different things about the same matter: the one that comes first speaks, the other says that it
 * is leaving it to it. Otherwise a page would tell a person to do and not to do the same thing.
 * @returns {string|null} who comes first: a manager, or 'you' when a person has just decided
 */
export function rivalOf(manager, action) {
  const about = aboutOf(action);
  if (!about) return null;
  const held = decidedBy(about, manager);
  if (held) return held.by;
  const order = precedence();
  const mine = JSON.stringify(action);
  return db.prepare("SELECT manager, action FROM manager_advice WHERE status = 'open' AND ended_at IS NULL AND action IS NOT NULL AND manager <> ?").all(manager)
    .filter((r) => r.action !== mine && order.indexOf(r.manager) >= 0 && order.indexOf(r.manager) < order.indexOf(manager) && aboutOf(parse(r.action)) === about)
    .map((r) => r.manager).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0] ?? null;
}

/** Was listening to it worth it? Only what has been followed says something about that. */
export function adviceRecord() {
  return Object.fromEntries(db.prepare(
    `SELECT manager, SUM(followed) AS followed, SUM(solved) AS solved, SUM(status = 'closed') AS closed, SUM(status = 'postponed') AS postponed
       FROM manager_advice GROUP BY manager`,
  ).all().map((r) => [r.manager, { followed: r.followed, solved: r.solved, closed: r.closed, postponed: r.postponed }]));
}

/** Open for this many days and still true. */
export const waitingSince = (days, now = Date.now()) =>
  db.prepare("SELECT * FROM manager_advice WHERE status = 'open' AND ended_at IS NULL AND first_seen <= ? ORDER BY first_seen").all(now - days * DAY).map(shape);

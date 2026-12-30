import { emit } from '../bus.js';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { db, registerSchema } from '../db.js';
import { notify } from '../db_iteration.js';
import { audit } from './platformDb.js';
import { can } from './rbac.js';
import { getUser, listUsers } from './users.js';
import { ofField } from '../core/ofField.js';

/**
 * WHAT PEOPLE SAY TO EACH OTHER ABOUT ONE THING: a run, an entry of the backlog, a proposal, an agent.
 *
 * Until now they said it somewhere else, and whoever came later did not find it. A comment stays with what it is about.
 * Somebody can be named in it: they are told, and only if they can open the project. It is for people: no agent reads it.
 *
 * A comment is changed by who wrote it. Taken away, it leaves a line that says so: an answer to nothing cannot be read.
 */
registerSchema(() => db.exec(`
CREATE TABLE IF NOT EXISTS comments (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  about      TEXT NOT NULL,           -- run:206 | backlog:12 | proposal:7 | agent:security
  user_id    TEXT NOT NULL,
  user_email TEXT NOT NULL,           -- who it was, also when the account is no longer there
  text       TEXT NOT NULL,
  named      TEXT NOT NULL DEFAULT '[]',  -- the ids: a name changes, and goes when its owner asks for it
  ts         INTEGER NOT NULL,
  changed_at INTEGER,
  removed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_comments_about ON comments(about, id);`));

const LONGEST = 4000;
const MOST_NAMED = 20;
const MOST_HERE = 500; // about one thing
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** Where each thing is kept, to know that it is there, and what the notice opens. */
const THINGS = {
  run: { there: (id) => db.prepare('SELECT 1 FROM iterations WHERE id = ?').get(Number(id)), link: (id) => `iteration:${id}` },
  backlog: { there: (id) => db.prepare('SELECT 1 FROM features WHERE id = ?').get(Number(id)), link: (id) => `backlog?entry=${id}` },
  proposal: { there: (id) => db.prepare('SELECT 1 FROM proposals WHERE id = ?').get(Number(id)), link: (id) => `proposals?proposal=${id}` },
  agent: { there: (id) => db.prepare('SELECT 1 FROM agents WHERE id = ?').get(id), link: (id) => `fleet?agent=${id}` },
};

/** @returns {[string, string]} the kind of thing and which one, when there is one */
function thing(about) {
  const [, kind, id] = /^([a-z]+):([\w.-]{1,80})$/.exec(String(about ?? '')) ?? [];
  if (!Object.hasOwn(THINGS, kind ?? '') || !THINGS[kind].there(id)) throw fail('What this comment is about is no longer there.', 404);
  return [kind, id];
}

export const called = (u) => u.name?.trim() || u.email.split('@')[0];
const active = () => listUsers().filter((u) => u.status === 'active');
/** Who can be named: whoever can open this project. */
export const peopleHere = () => active().filter((u) => can(ACTIVE_PROJECT_ID, u, 'project.read')).map((u) => ({ id: u.id, name: called(u) }));

function textOf(asked) {
  const text = String(asked ?? '').replace(/\r\n?/g, '\n').trim();
  if (!text) throw ofField('text', fail('Write something first.'));
  if (text.length > LONGEST) throw ofField('text', fail('A comment holds 4000 characters at most.'));
  return text;
}
/** Only who is really written in it: the page sends the ids, and the name has to be there after an @. */
function namedIn(text, ids) {
  const wanted = new Set((Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string'));
  return peopleHere().filter((p) => wanted.has(p.id) && text.includes(`@${p.name}`)).slice(0, MOST_NAMED);
}

const row = (id) => db.prepare('SELECT * FROM comments WHERE id = ?').get(Number(id));
const mayRemove = (user, r) => r.user_id === user.id || can(ACTIVE_PROJECT_ID, user, 'governance.write');
function seenBy(user, r) {
  const who = getUser(r.user_id);
  const base = { id: r.id, by: { id: r.user_id, name: who ? called(who) : r.user_email }, at: r.ts, mine: r.user_id === user.id };
  if (r.removed_at) return { ...base, removed: true, text: null, named: [], changedAt: null, mayRemove: false };
  return { ...base, removed: false, text: r.text, named: JSON.parse(r.named).map(getUser).filter(Boolean).map(called), changedAt: r.changed_at, mayRemove: mayRemove(user, r) };
}

/** Everything said about one thing, from the first, and who can be named in the next. */
export function commentsOn(user, about) {
  const [kind, id] = thing(about);
  const list = db.prepare('SELECT * FROM comments WHERE about = ? ORDER BY id').all(`${kind}:${id}`).map((r) => seenBy(user, r));
  // One taken away with nothing after it leaves no hole.
  while (list.at(-1)?.removed) list.pop();
  return { list, people: peopleHere().filter((p) => p.id !== user.id) };
}

/** How many there are for each thing of a kind, for the lists. */
export function commentCounts(kind) {
  if (!Object.hasOwn(THINGS, kind)) throw fail('What this comment is about is no longer there.', 404);
  const rows = db.prepare("SELECT about, COUNT(*) AS n FROM comments WHERE about LIKE ? || ':%' AND removed_at IS NULL GROUP BY about").all(kind);
  return Object.fromEntries(rows.map((r) => [r.about.slice(kind.length + 1), r.n]));
}

const short = (text) => { const one = text.replace(/\s+/g, ' '); return one.length > 160 ? `${one.slice(0, 159)}…` : one; };
/** Told once: who is named, and then who had already written here. */
function tell(user, about, text, named, { alsoOthers }) {
  const [kind, id] = thing(about);
  const link = THINGS[kind].link(id);
  const told = new Set([user.id]);
  const send = (uid, title) => { if (!told.has(uid)) { told.add(uid); notify({ kind: 'comment', severity: 'info', title, body: short(text), link, forUser: uid }); } };
  for (const p of named) send(p.id, `${called(user)} named you in a comment`);
  if (!alsoOthers) return;
  const here = new Set(peopleHere().map((p) => p.id));
  for (const r of db.prepare('SELECT DISTINCT user_id FROM comments WHERE about = ? AND removed_at IS NULL').all(about)) if (here.has(r.user_id)) send(r.user_id, `${called(user)} answered where you wrote`);
}

export function addComment(user, { about, text: asked, named: ids } = {}) {
  const on = thing(about).join(':');
  const text = textOf(asked);
  if (db.prepare('SELECT COUNT(*) AS n FROM comments WHERE about = ?').get(on).n >= MOST_HERE) throw fail('There are 500 comments here already: it is time to talk about it in person.', 409);
  const named = namedIn(text, ids);
  const { lastInsertRowid } = db.prepare('INSERT INTO comments (about, user_id, user_email, text, named, ts) VALUES (?, ?, ?, ?, ?, ?)').run(on, user.id, user.email, text, JSON.stringify(named.map((p) => p.id)), Date.now());
  tell(user, on, text, named, { alsoOthers: true });
  emit('comment.changed', { about: on });
  return seenBy(user, row(lastInsertRowid));
}

const standing = (id) => { const r = row(id); if (!r || r.removed_at) throw fail('This comment is no longer there.', 404); return r; };

/** Whoever is named only now is told now; the others are not told again. */
export function changeComment(user, id, { text: asked, named: ids } = {}) {
  const r = standing(id);
  if (r.user_id !== user.id) throw fail('Only who wrote a comment can change it.', 403);
  const text = textOf(asked);
  const before = new Set(JSON.parse(r.named));
  const named = namedIn(text, [...before, ...(Array.isArray(ids) ? ids : [])]);
  db.prepare('UPDATE comments SET text = ?, named = ?, changed_at = ? WHERE id = ?').run(text, JSON.stringify(named.map((p) => p.id)), Date.now(), r.id);
  tell(user, r.about, text, named.filter((p) => !before.has(p.id)), { alsoOthers: false });
  emit('comment.changed', { about: r.about });
  return seenBy(user, row(r.id));
}

/** The words go for good, not only out of sight. Taking away somebody else's is written in the record. */
export function removeComment(user, id) {
  const r = standing(id);
  if (!mayRemove(user, r)) throw fail('Only who wrote a comment, or who decides the rules of the project, can take it away.', 403);
  db.prepare("UPDATE comments SET text = '', named = '[]', removed_at = ? WHERE id = ?").run(Date.now(), r.id);
  if (r.user_id !== user.id) audit('comment.removed', { actor: user.email, target: r.about, detail: { of: r.user_email } });
  emit('comment.changed', { about: r.about });
  return { removed: true };
}

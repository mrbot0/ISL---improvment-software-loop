import { db, getProposal } from './db.js';
import { getIteration } from './db_iteration.js';
import { takeOut } from './platform/undo.js';

/**
 * The conversations with the assistant. Each one belongs to who started it: nobody else reads it, and deleting it
 * takes it away from nobody. The ones from before this was so had no owner and everybody read them: they can still
 * be read by everybody, and are continued by nobody.
 */
const LONGEST_TITLE = 70;
const now = () => Date.now();
const P = (s, or) => { try { return JSON.parse(s) ?? or; } catch { return or; } };
const mine = (user) => String(user?.id ?? 'local');
const missing = () => Object.assign(new Error('this conversation does not exist, or is not yours'), { status: 404 });

/** The first words somebody wrote are what they remember of a conversation. */
export function titleFrom(text) {
  const line = String(text || '').replace(/\s+/g, ' ').trim();
  if (line.length <= LONGEST_TITLE) return line;
  const cut = line.slice(0, LONGEST_TITLE);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40)).trimEnd()}…`;
}

const threadFor = (user, id, { write = false } = {}) => {
  const t = db.prepare('SELECT * FROM chat_threads WHERE id = ?').get(Number(id) || 0);
  if (!t || (t.owner !== mine(user) && (write || t.owner !== null))) throw missing();
  return t;
};

/** @returns {number} the conversation to write in: the one asked for, or a new one named after what is said */
export function openThread(user, id, text) {
  if (id) return threadFor(user, id, { write: true }).id;
  return Number(db.prepare('INSERT INTO chat_threads (owner, title, created_at, updated_at) VALUES (?, ?, ?, ?)').run(mine(user), titleFrom(text) || '…', now(), now()).lastInsertRowid);
}

/** Newest first. `q` looks in the titles and in everything that was said. */
export function listThreads(user, { q = '', limit = 50 } = {}) {
  const text = String(q).trim().toLowerCase().slice(0, 200);
  return db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM messages m WHERE m.thread = t.id) AS n FROM chat_threads t
    WHERE (t.owner = ? OR t.owner IS NULL)
      AND (? = '' OR instr(lower(t.title), ?) > 0 OR EXISTS (SELECT 1 FROM messages m WHERE m.thread = t.id AND instr(lower(m.content), ?) > 0))
    ORDER BY t.updated_at DESC LIMIT ?`).all(mine(user), text, text, text, limit)
    .map((t) => ({ id: t.id, title: t.title, messages: t.n, updatedAt: t.updated_at, shared: t.owner === null }));
}

export function renameThread(user, id, title) {
  const t = threadFor(user, id, { write: true });
  const name = titleFrom(title);
  if (!name) throw new Error('a conversation needs a title');
  db.prepare('UPDATE chat_threads SET title = ? WHERE id = ?').run(name, t.id);
  return { id: t.id, title: name };
}

/** The shared one can be deleted by who runs ISL. */
export function deleteThread(user, id) {
  const t = threadFor(user, id, { write: user?.role !== 'admin' });
  const said = takeOut(db, 'messages', 'thread = ?', t.id);
  const thread = takeOut(db, 'chat_threads', 'id = ?', t.id);
  return { deleted: thread.deleted, putBack: () => { thread.putBack(); said.putBack(); } };
}

export function addToThread(thread, role, content, meta = {}) {
  const at = now();
  const id = Number(db.prepare('INSERT INTO messages (thread, role, content, meta, ts) VALUES (?, ?, ?, ?, ?)').run(thread, role, content, JSON.stringify(meta), at).lastInsertRowid);
  db.prepare('UPDATE chat_threads SET updated_at = ? WHERE id = ?').run(at, thread);
  return id;
}

/** What was said, oldest first. The caller has already checked whose it is (`openThread`). */
export const saidIn = (thread, limit = 200) => db.prepare('SELECT * FROM messages WHERE thread = ? ORDER BY id DESC LIMIT ?').all(thread, limit)
  .map((r) => ({ id: r.id, role: r.role, content: r.content, meta: P(r.meta, {}), ts: r.ts })).reverse();

export const messagesOf = (user, id) => {
  const { id: thread, title, owner } = threadFor(user, id);
  return { id: thread, title, shared: owner === null, messages: saidIn(thread).map((m) => (m.meta.refs?.length ? { ...m, cards: cardsOf(m.meta.refs) } : m)) };
};

/** To say something again, or in other words: from that message on, the conversation has not happened. */
export function backTo(thread, messageId) {
  const from = db.prepare("SELECT id FROM messages WHERE thread = ? AND id = ? AND role = 'user'").get(thread, Number(messageId) || 0);
  if (!from) throw missing();
  db.prepare('DELETE FROM messages WHERE thread = ? AND id >= ?').run(thread, from.id);
}

/* ------------------------------- the cards -------------------------------- */

const CARD = {
  proposal: (id) => { const p = getProposal(id); return p && { title: p.title, status: p.status, agent: p.agentId, additions: p.additions, deletions: p.deletions, files: p.paths?.length ?? 0 }; },
  run: (id) => { const r = getIteration(id); return r && { title: r.planTitle, status: r.status, score: r.scores.total, files: r.filesChanged }; },
};
/** What an answer names, as it is now and not as it was when the answer was written. */
export const cardsOf = (refs = []) => refs.map(({ kind, id }) => { const c = CARD[kind]?.(id); return c && { kind, id, ...c }; }).filter(Boolean);

/** Of what was looked at to answer, the things the answer names with their number. */
export function namedIn(answer, seen, most = 4) {
  const numbers = new Set([...String(answer).matchAll(/#(\d{1,9})\b/g)].map((m) => Number(m[1])));
  const out = new Map();
  for (const { kind, id } of seen) if (numbers.has(id)) out.set(`${kind}${id}`, { kind, id });
  return [...out.values()].slice(0, most);
}

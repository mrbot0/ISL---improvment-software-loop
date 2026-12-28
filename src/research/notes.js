import { db, registerSchema } from '../db.js';
import { addFeature } from '../db_iteration.js';
import { covered, likeness, wordsOf } from '../core/similar.js';
import { asData } from '../core/untrusted.js';
import { takeOut } from '../platform/undo.js';

/**
 * WHAT WAS FOUND ONLINE, KEPT FOR THIS PROJECT.
 *
 * Each question asked to who looks online stays here with its answer and the pages it came from. Asked again, it is
 * answered from here; and who starts a piece of work that speaks of the same thing is told what is already known.
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS research_notes (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    question     TEXT NOT NULL,
    why          TEXT,                      -- what the answer is for
    depth        TEXT NOT NULL,             -- quick | deep
    state        TEXT NOT NULL,             -- waiting | working | done | nothing | failed | stopped
    agent        TEXT,                      -- who looked, or who has to
    asked_by     TEXT NOT NULL,             -- an agent, or the email of a person
    iteration_id INTEGER,
    together     TEXT,                      -- the same for the questions that were asked at once
    answer       TEXT,
    findings     TEXT,                      -- [{says, quote, title, url}]: each with the words of the page it comes from
    open         TEXT,                      -- what the pages do not say
    pages        TEXT,                      -- [{title, url}]: all those that were read
    unproved     INTEGER NOT NULL DEFAULT 0, -- what the model said and no page does
    note         TEXT,
    used         INTEGER NOT NULL DEFAULT 0, -- how many times it was enough, instead of looking again
    asked_at     INTEGER NOT NULL,
    done_at      INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_research_notes_state ON research_notes(state, id);
  UPDATE research_notes SET state = 'stopped', note = 'ISL was closed, or another project was opened, before the answer' WHERE state IN ('waiting', 'working');
  `);
});

const DAY = 86_400_000;
const FRESH = 30 * DAY; // what is online changes: after this it is looked for again
const TOLD = 90 * DAY;
const IN_VAIN = 3_600_000; // what was not found is not looked for again at once
const MOST = 500;

const list = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } };
const web = (url) => (/^https?:/.test(url || '') ? url : null);
const shown = (r) => r && {
  id: r.id, question: r.question, why: r.why, depth: r.depth, state: r.state, agent: r.agent, askedBy: r.asked_by, iterationId: r.iteration_id, together: r.together,
  answer: r.answer, findings: list(r.findings).map((f) => ({ ...f, url: web(f.url) })), open: list(r.open), pages: list(r.pages).map((p) => ({ ...p, url: web(p.url) })),
  unproved: r.unproved, note: r.note, used: r.used, askedAt: r.asked_at, doneAt: r.done_at,
};

export const readNote = (id) => shown(db.prepare('SELECT * FROM research_notes WHERE id = ?').get(Number(id) || 0)) ?? null;
export const listNotes = ({ limit = 60 } = {}) => db.prepare("SELECT * FROM research_notes ORDER BY state IN ('waiting', 'working') DESC, id DESC LIMIT ?").all(limit).map(shown);
/** One that somebody is still looking for has to be stopped first. */
export const deleteNote = (id) => takeOut(db, 'research_notes', "id = ? AND state NOT IN ('waiting', 'working')", Number(id) || 0);
export const askedIn = (iterationId) => (iterationId == null ? 0 : db.prepare('SELECT COUNT(*) AS n FROM research_notes WHERE iteration_id = ?').get(iterationId).n);

export function openNote({ question, why = null, depth, to = null, by, iterationId = null, together = null }) {
  const { lastInsertRowid } = db.prepare("INSERT INTO research_notes (question, why, depth, state, agent, asked_by, iteration_id, together, asked_at) VALUES (?,?,?,'waiting',?,?,?,?,?)")
    .run(question, why, depth, to, by, iterationId, together, Date.now());
  db.prepare("DELETE FROM research_notes WHERE state NOT IN ('waiting', 'working') AND id <= ?").run(Number(lastInsertRowid) - MOST);
  return Number(lastInsertRowid);
}
export const beginNote = (id, agent) => db.prepare("UPDATE research_notes SET state = 'working', agent = ? WHERE id = ?").run(agent, id);
export function closeNote(id, { state, answer = null, findings = [], open = [], pages = [], unproved = 0, note = null }) {
  db.prepare('UPDATE research_notes SET state = ?, answer = ?, findings = ?, open = ?, pages = ?, unproved = ?, note = ?, done_at = ? WHERE id = ?')
    .run(state, answer, JSON.stringify(findings), JSON.stringify(open), JSON.stringify(pages), unproved, note, Date.now(), id);
}

const recent = (since) => db.prepare("SELECT * FROM research_notes WHERE state = 'done' AND done_at > ? ORDER BY id DESC LIMIT 300").all(Date.now() - since);

/** The same question, already answered not long ago, and with at least as much care. */
export function sameQuestion(question, depth) {
  const asked = wordsOf(question);
  if (asked.size < 3) return null;
  const vain = db.prepare("SELECT * FROM research_notes WHERE state = 'nothing' AND done_at > ? ORDER BY id DESC LIMIT 50").all(Date.now() - IN_VAIN);
  const r = [...recent(FRESH), ...vain].find((n) => (depth === 'quick' || n.depth === 'deep') && likeness(asked, wordsOf(n.question)) >= 0.8);
  if (!r) return null;
  db.prepare('UPDATE research_notes SET used = used + 1 WHERE id = ?').run(r.id);
  return shown(r);
}

/** An answer as an agent reads it: what was found, where, and what nobody found. */
export function inWords(n, { most = 8 } = {}) {
  return [
    n.answer,
    n.findings.slice(0, most).map((f) => `- ${f.says}\n  “${f.quote}” — ${f.title}${f.url ? ` (${f.url})` : ''}`).join('\n'),
    n.open.length && `Not found: ${n.open.join(' · ')}`,
  ].filter(Boolean).join('\n');
}

/** An answer becomes work to do. It comes from the web, and its entry says so: who plans and who writes read it as information. */
export function noteToBacklog(id) {
  const n = readNote(id);
  if (n?.state !== 'done') return null;
  return addFeature({ title: n.question.replace(/\s+/g, ' ').slice(0, 160), description: inWords(n), source: 'online', priority: 60 });
}

/** What was already found about a piece of work: at most two answers, and only when their question is about it. */
export function whatWasFoundOnline(about) {
  try {
    const words = wordsOf(about);
    const good = recent(TOLD).map((r) => ({ r, has: wordsOf(`${r.question} ${r.why ?? ''}`) }))
      .map((x) => ({ ...x, n: [...x.has].filter((w) => words.has(w)).length, part: covered(words, x.has) }))
      .filter((x) => x.n >= 3 && x.part >= 0.4).sort((a, b) => b.part - a.part || b.n - a.n).slice(0, 2);
    if (!good.length) return null;
    return 'WHAT WAS ALREADY FOUND ONLINE ABOUT THIS, with the pages it comes from. It was true when it was read: the code of this project counts more.\n'
      + asData(good.map(({ r }) => `[${new Date(r.done_at).toISOString().slice(0, 10)}] ${r.question}\n${inWords(shown(r), { most: 5 })}`).join('\n\n'), `research "${good[0].r.question.slice(0, 80)}"`);
  } catch { return null; } // a help, never a reason to stop
}

/** For the search: each answer is a document. */
export const notesToSearch = () => recent(TOLD).map(shown).map((n) => ({ id: n.id, title: n.question, url: n.findings[0]?.url ?? null, text: `${n.question}\n${inWords(n)}` }));

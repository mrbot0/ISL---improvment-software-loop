import { randomUUID } from 'node:crypto';
import { ACTIVE_PROJECT_ID } from '../config.js';

/**
 * What was just taken away, kept for ten minutes so that whoever took it away can have it back.
 *
 * It replaces "are you sure?" where the answer is always yes: a question asked every time is clicked without
 * being read, while a way back helps the one time it was a mistake. Only for what can really come back as it
 * was. It is kept in memory: a restart forgets it, and nothing deleted stays written anywhere.
 */
const KEEP_MS = 10 * 60_000;
const MOST = 100;
const kept = new Map(); // token → { by, project, putBack, until }

/** The token goes only to the person who made the request, and works only for them, in the same project. */
export function keepForUndo(user, putBack) {
  const now = Date.now();
  for (const [token, k] of kept) if (k.until < now || kept.size >= MOST) kept.delete(token);
  const token = randomUUID();
  kept.set(token, { by: user?.id ?? null, project: ACTIVE_PROJECT_ID, putBack, until: now + KEEP_MS });
  return token;
}

/** Whether this server is the one that took it away. */
export const isKept = (token) => kept.has(token);

/** @throws 410 when it is too late, or was never this person's to undo */
export function undo(user, token) {
  const k = kept.get(token);
  if (!k || k.until < Date.now() || k.by !== (user?.id ?? null) || k.project !== ACTIVE_PROJECT_ID) {
    throw Object.assign(new Error('this can no longer be undone'), { status: 410 });
  }
  kept.delete(token);
  k.putBack();
}

/** The answer to a deletion: how many, and the token that brings them back when there was something to delete. */
export const gone = (req, { deleted, putBack }) => ({ deleted, undo: deleted ? keepForUndo(req.user, putBack) : null });

/** Delete some rows and remember them whole, their number included. `table` and `where` are written in the code, never by a person. */
export function takeOut(db, table, where, ...args) {
  const rows = db.prepare(`SELECT * FROM ${table} WHERE ${where}`).all(...args);
  db.prepare(`DELETE FROM ${table} WHERE ${where}`).run(...args);
  return {
    deleted: rows.length,
    putBack: () => {
      for (const row of rows) {
        const columns = Object.keys(row);
        db.prepare(`INSERT OR IGNORE INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...Object.values(row));
      }
    },
  };
}

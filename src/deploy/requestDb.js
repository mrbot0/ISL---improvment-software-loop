import { db, registerSchema } from '../db.js';
import { git } from '../sandbox/worktree.js';

/** What is known of the pull request of the agents, and each time the main branch online was joined to their work (`requestKeeper.js`). */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS online_request (
    tracker_id  INTEGER PRIMARY KEY,       -- the connection it is on; 0 for the one written in the environment
    number      INTEGER,                   -- the last one there was
    state       TEXT,                      -- open | merged | closed
    followed    INTEGER NOT NULL DEFAULT 0, -- merged there, and on this computer too
    seen_json   TEXT,                      -- what was found at the last look
    looked_at   INTEGER,
    error       TEXT,                      -- why the last look did not succeed
    tried_json  TEXT                       -- what ISL tried and could not do: it does not try the same thing again at once
  );
  CREATE TABLE IF NOT EXISTS brought_in (
    sha         TEXT PRIMARY KEY,          -- the commit that joins the two
    theirs      TEXT NOT NULL,             -- the main branch there
    at          INTEGER NOT NULL,
    person      TEXT,                      -- who asked for it, or null
    by_model    INTEGER NOT NULL DEFAULT 0, -- a model chose some of the lines
    solved_json TEXT
  );`);
});

const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

export function requestRow(id) {
  const r = db.prepare('SELECT * FROM online_request WHERE tracker_id = ?').get(id);
  return r ? { number: r.number, state: r.state, followed: !!r.followed, seen: parse(r.seen_json), lookedAt: r.looked_at, error: r.error, tried: parse(r.tried_json) } : null;
}

export const keepSeen = (id, { number, state, followed, seen }) => db.prepare(`INSERT INTO online_request (tracker_id, number, state, followed, seen_json, looked_at, error) VALUES (?,?,?,?,?,?,NULL)
  ON CONFLICT(tracker_id) DO UPDATE SET number = excluded.number, state = excluded.state, followed = excluded.followed, seen_json = excluded.seen_json, looked_at = excluded.looked_at, error = NULL`)
  .run(id, number ?? null, state ?? null, followed ? 1 : 0, JSON.stringify(seen), Date.now());
export const keepError = (id, error) => db.prepare('INSERT INTO online_request (tracker_id, error, looked_at) VALUES (?,?,?) ON CONFLICT(tracker_id) DO UPDATE SET error = excluded.error, looked_at = excluded.looked_at').run(id, String(error).slice(0, 300), Date.now());
export const keepTried = (id, tried) => db.prepare('UPDATE online_request SET tried_json = ? WHERE tracker_id = ?').run(tried && JSON.stringify(tried), id);
export const keepFollowed = (id) => db.prepare('UPDATE online_request SET followed = 1, tried_json = NULL WHERE tracker_id = ?').run(id);
/** Another repository, another request. */
export const forgetRequest = (id) => db.prepare('DELETE FROM online_request WHERE tracker_id = ?').run(id);

export const keepBrought = ({ sha, theirs, person, solved }) => db.prepare('INSERT OR REPLACE INTO brought_in (sha, theirs, at, person, by_model, solved_json) VALUES (?,?,?,?,?,?)')
  .run(sha, theirs, Date.now(), person ?? null, solved.some((x) => x.by === 'model') ? 1 : 0, JSON.stringify(solved));
export function lastBrought() {
  const r = db.prepare('SELECT * FROM brought_in ORDER BY at DESC LIMIT 1').get();
  return r ? { sha: r.sha.slice(0, 8), at: r.at, byModel: !!r.by_model, solved: parse(r.solved_json) ?? [] } : null;
}
/** Whether this commit only joins the two, by rules anybody can check: what it joins was judged where it was made. */
export const broughtIn = (sha) => { try { return !!db.prepare('SELECT 1 FROM brought_in WHERE sha = ? AND NOT by_model').get(sha); } catch { return false; } };

/** What the two sides did not say: the lines that were chosen, against what git would have written by itself. */
export function joinedDiff(sha) {
  const r = db.prepare('SELECT sha, solved_json FROM brought_in WHERE sha = ?').get(String(sha));
  if (!r) throw Object.assign(new Error('this commit does not join two branches'), { status: 404 });
  return { sha: r.sha, solved: parse(r.solved_json) ?? [], diff: git(['show', '--format=', '--remerge-diff', '--no-ext-diff', r.sha]) };
}

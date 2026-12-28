import { pdb } from './platformDb.js';

/**
 * ONE PIECE OF WORK IN MANY PROJECTS: what is written down about it.
 *
 * A campaign has one part for each project. What a part did is not copied here: it is in the database of its project, as
 * for any other work, and it is read from there (`partState`). Here there is only what that database cannot know: which
 * parts belong together, whose turn it is, and why one is waiting.
 */
pdb.exec(`
CREATE TABLE IF NOT EXISTS campaigns (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  together    INTEGER NOT NULL DEFAULT 0,   -- released in every project, or in none
  in_turn     INTEGER NOT NULL DEFAULT 0,   -- one project after the other, in the order they were given
  priority    INTEGER NOT NULL DEFAULT 80,
  status      TEXT NOT NULL DEFAULT 'open', -- open | paused | stopped | releasing | released | undoing | undone
  reason      TEXT,                         -- JSON: what went wrong and in which project, since not everybody may see them all
  by_user     TEXT NOT NULL,                -- whose rights and whose account the work is on
  asked_by    TEXT,                         -- who asked to release it or to undo it
  created_at  INTEGER NOT NULL,
  ended_at    INTEGER
);
CREATE TABLE IF NOT EXISTS campaign_parts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  project_id  TEXT NOT NULL,
  position    INTEGER NOT NULL,
  text        TEXT NOT NULL DEFAULT '',     -- what is to be done in this project in particular
  status      TEXT NOT NULL DEFAULT 'waiting', -- waiting | working | done | failed | stopped
  reason      TEXT,
  feature_id  INTEGER,                      -- its entry in the backlog of that project
  tries       INTEGER NOT NULL DEFAULT 0,
  try_after   INTEGER,
  told_json   TEXT,                         -- what it did, for the parts that come after
  refused     TEXT,                         -- what the person who refused it wrote
  again_by    TEXT,                         -- who asked to undo it and do it again
  updated_at  INTEGER NOT NULL,
  UNIQUE (campaign_id, project_id)
);
CREATE INDEX IF NOT EXISTS idx_part_project ON campaign_parts(project_id, feature_id);
`);

export const campaignRow = (id) => pdb.prepare('SELECT * FROM campaigns WHERE id = ?').get(Number(id)) ?? null;
export const campaignRows = (limit = 100) => pdb.prepare('SELECT * FROM campaigns ORDER BY id DESC LIMIT ?').all(limit);
/** The ones there is still something to do for. */
export const liveCampaigns = () => pdb.prepare("SELECT * FROM campaigns WHERE status IN ('open', 'releasing', 'undoing') AND ended_at IS NULL ORDER BY priority DESC, id").all();
export const partsOf = (campaignId) => pdb.prepare('SELECT * FROM campaign_parts WHERE campaign_id = ? ORDER BY position').all(campaignId);
export const partRow = (id) => pdb.prepare('SELECT * FROM campaign_parts WHERE id = ?').get(id) ?? null;

const change = (table, stamp) => (id, patch) => {
  const all = { ...patch, ...stamp() };
  const names = Object.keys(all);
  pdb.prepare(`UPDATE ${table} SET ${names.map((n) => `${n} = ?`).join(', ')} WHERE id = ?`).run(...names.map((n) => all[n]), id);
};
export const changeCampaign = change('campaigns', () => ({}));
export const changePart = change('campaign_parts', () => ({ updated_at: Date.now() }));

export function writeCampaign({ title, description, together, inTurn, priority, by, parts }) {
  const now = Date.now();
  pdb.exec('BEGIN IMMEDIATE');
  try {
    const id = Number(pdb.prepare('INSERT INTO campaigns (title, description, together, in_turn, priority, by_user, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(title, description, together ? 1 : 0, inTurn ? 1 : 0, priority, by, now).lastInsertRowid);
    const add = pdb.prepare('INSERT INTO campaign_parts (campaign_id, project_id, position, text, updated_at) VALUES (?, ?, ?, ?, ?)');
    parts.forEach((p, i) => add.run(id, p.projectId, i + 1, p.text, now));
    pdb.exec('COMMIT');
    return id;
  } catch (e) { pdb.exec('ROLLBACK'); throw e; }
}

/* ------------------------------------ what a part did ------------------------------------ */

const LANDED = new Set(['committed', 'promoted']);

/**
 * How the work of one part stands, read from the database of its project.
 * `status`: waiting | working | failed | gone, and once it is done: nothing (it was there already) | review | rejected |
 * landed (on the work branch) | released (on the main one) | undone.
 * `onMain`: some of it is on the main branch, whatever the status: taking it off is a release too.
 */
export function partState(db, featureId) {
  const all = (sql, ...args) => { try { return db.prepare(sql).all(...args); } catch { return []; } }; // a table a project has never needed
  const feature = all('SELECT * FROM features WHERE id = ?', featureId)[0];
  if (!feature) return { status: 'gone', runs: [], reason: 'Its entry was taken out of the backlog of this project.' };
  const ids = [featureId, ...all('SELECT id FROM features WHERE parent_id = ?', featureId).map((f) => f.id)];
  const marks = ids.map(() => '?').join(', ');
  const runs = all(`SELECT DISTINCT i.id, i.status, i.plan_title AS title, i.commit_sha AS sha, i.rolled_back AS undone, i.files_changed AS files, i.additions, i.deletions, i.resumable, i.restarts, i.finished_at AS finishedAt
      FROM iterations i JOIN tasks t ON t.iteration_id = i.id WHERE t.feature_id IN (${marks}) ORDER BY i.id`, ...ids);
  const done = runs.filter((r) => LANDED.has(r.status) && r.sha);
  const kept = done.filter((r) => !r.undone);
  const reason = feature.last_reason || all(`SELECT last_reason FROM features WHERE parent_id = ? AND last_reason IS NOT NULL ORDER BY updated_at DESC LIMIT 1`, featureId)[0]?.last_reason || null;
  const out = new Set();
  if (kept.length) for (const r of all(`SELECT DISTINCT iteration_id AS id FROM deployment_commits WHERE NOT taken_back AND iteration_id IN (${kept.map(() => '?').join(', ')})`, ...kept.map((k) => k.id))) out.add(r.id);
  const say = (status, more) => ({ status, runs, reason, onMain: out.size > 0, ...more });
  if (feature.status !== 'done') {
    if (runs.some((r) => r.status === 'running')) return say('working');
    return say(all(`SELECT 1 FROM features WHERE id IN (${marks}) AND status = 'deferred'`, ...ids).length ? 'failed' : 'waiting');
  }
  if (!done.length) return say('nothing');
  if (!kept.length) return say('undone');
  const of = kept.map((r) => r.id);
  const these = of.map(() => '?').join(', ');
  if (of.every((id) => out.has(id))) return say('released');
  const reviews = all(`SELECT id, status FROM review_queue WHERE iteration_id IN (${these})`, ...of);
  const review = reviews.find((r) => r.status === 'rejected') ?? reviews.find((r) => r.status === 'pending');
  return say(review ? { rejected: 'rejected', pending: 'review' }[review.status] : 'landed', { reviewId: review?.id ?? null });
}

/**
 * Why this change may not go out by itself, or null: it is one part of a change made in several projects, and they go out
 * together. Whoever releases them all says so with `releasing`.
 */
export function heldTogether(db, projectId, iterationId, { releasing = null } = {}) {
  const held = linkedOf(db, projectId, iterationId).find((c) => !['released', 'undone'].includes(c.status) && c.id !== releasing);
  return held ? `part of "${held.title}", which goes out in all its projects together` : null;
}

/** The campaign whose projects are all out together with this change, or null. */
export const linkedElsewhere = (db, projectId, iterationId) => linkedOf(db, projectId, iterationId).find((c) => c.status === 'released') ?? null;

/** The campaigns this run did a part of, when their parts go out together. */
function linkedOf(db, projectId, iterationId) {
  if (!iterationId) return [];
  const ids = db.prepare('SELECT DISTINCT COALESCE(f.parent_id, f.id) AS id FROM tasks t JOIN features f ON f.id = t.feature_id WHERE t.iteration_id = ?').all(iterationId).map((r) => r.id);
  const read = pdb.prepare('SELECT c.id, c.title, c.status FROM campaign_parts p JOIN campaigns c ON c.id = p.campaign_id WHERE p.project_id = ? AND p.feature_id = ? AND c.together = 1');
  return ids.flatMap((id) => read.get(projectId, id) ?? []);
}

import { db, registerSchema } from '../db.js';
import { BASE_BRANCH } from '../config.js';
import { git } from '../sandbox/worktree.js';

/** What was released, commit by commit, and how each release went while it was being watched (`dora.js`). */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS deployments (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    ts             INTEGER NOT NULL,
    from_sha       TEXT,
    to_sha         TEXT,
    branch         TEXT,
    commit_count   INTEGER NOT NULL DEFAULT 0,
    isl_commits    INTEGER NOT NULL DEFAULT 0,
    human_commits  INTEGER NOT NULL DEFAULT 0,
    bake_until     INTEGER,
    bake_status    TEXT NOT NULL DEFAULT 'watching',
    breach_reason  TEXT,
    evidence_json  TEXT,
    baseline_json  TEXT,
    reverted_sha   TEXT,
    resolved_at    INTEGER,
    undoes         INTEGER                     -- the release this one takes back
  );
  CREATE INDEX IF NOT EXISTS idx_deploy_ts ON deployments(ts DESC);
  CREATE INDEX IF NOT EXISTS idx_deploy_bake ON deployments(bake_status, bake_until);

  CREATE TABLE IF NOT EXISTS deployment_commits (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    deployment_id INTEGER NOT NULL,
    sha           TEXT NOT NULL,
    authored_at   INTEGER NOT NULL,
    author        TEXT,
    title         TEXT,
    by_isl        INTEGER NOT NULL DEFAULT 0,
    agents_json   TEXT,
    iteration_id  INTEGER,
    taken_back    INTEGER NOT NULL DEFAULT 0  -- undone on this branch afterwards, so it is not out any more
  );
  CREATE INDEX IF NOT EXISTS idx_depcommit_dep ON deployment_commits(deployment_id);
  `);
});

export const isIn = (sha, branch) => { try { git(['merge-base', '--is-ancestor', sha, branch]); return true; } catch { return false; } };

/**
 * Whether the change of a run is out for good: on the main branch, and no longer something that may be taken back. One
 * that is being watched, or that went wrong and nobody has solved, is not. Released from a branch of its own, a commit
 * has another name there, so it is looked for by its run.
 */
export function isOut({ id, commitSha }) {
  const r = db.prepare(`SELECT c.sha, c.taken_back, d.bake_status, d.resolved_at FROM deployment_commits c JOIN deployments d ON d.id = c.deployment_id
      WHERE c.iteration_id = ? OR c.sha = ? ORDER BY d.id DESC LIMIT 1`).get(id, commitSha);
  if (!r) return isIn(commitSha, BASE_BRANCH);
  return !r.taken_back && isIn(r.sha, BASE_BRANCH) && r.bake_status !== 'watching' && (r.bake_status !== 'breached' || !!r.resolved_at);
}

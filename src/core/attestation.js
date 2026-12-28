import crypto from 'node:crypto';
import { ACTIVE_PROJECT_ID, WORK_BRANCH } from '../config.js';
import { db, registerSchema } from '../db.js';
import { log } from '../logger.js';
import { getProject } from '../platform/projects.js';
import { envelope, openEnvelope, publicKeys } from './signing.js';
import { VERSION } from './version.js';

/**
 * WHERE A CHANGE COMES FROM, SIGNED.
 *
 * For every change that lands, and for every release, ISL writes down from which commit it started, what was asked, which
 * agents and models worked on it and what the checks said, and signs it. It is an in-toto statement with the provenance
 * of SLSA (v1), in a DSSE envelope: the format that the tools for the safety of the supply chain read. Whoever has the
 * public key can check it without ISL.
 *
 * There are no names of people in it: it is made to be given to others. Who approved the change is in the evidence pack.
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS attestations (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    ts           INTEGER NOT NULL,
    kind         TEXT NOT NULL,     -- change | release
    iteration_id INTEGER,
    commit_sha   TEXT NOT NULL,
    title        TEXT NOT NULL DEFAULT '',
    key_id       TEXT NOT NULL,
    body         TEXT NOT NULL      -- the envelope, as it is given out
  );
  CREATE INDEX IF NOT EXISTS idx_attestations_commit ON attestations(commit_sha);
  `);
});

const lg = log.for('signing');
const HOME = 'https://github.com/mrbot0/ISL---improvment-software-loop';
const iso = (ms) => (ms ? new Date(ms).toISOString() : undefined);
const parsed = (json) => { try { return JSON.parse(json); } catch { return null; } };
const commit = (sha) => ({ gitCommit: sha });

function statement({ sha, from, kind, asked, done, run, started, finished, byproducts = [] }) {
  const [key] = publicKeys();
  return {
    _type: 'https://in-toto.io/Statement/v1',
    subject: [{ name: getProject(ACTIVE_PROJECT_ID)?.name || 'project', digest: commit(sha) }],
    predicateType: 'https://slsa.dev/provenance/v1',
    predicate: {
      buildDefinition: { buildType: `${HOME}/${kind}/v1`, externalParameters: asked, internalParameters: done, resolvedDependencies: from ? [{ name: 'before', digest: commit(from) }] : [] },
      runDetails: { builder: { id: `urn:isl:key:${key.id}`, version: { isl: VERSION } }, metadata: { invocationId: run, startedOn: iso(started), finishedOn: iso(finished) }, byproducts },
    },
  };
}

function keep(kind, sha, title, iterationId, what) {
  const body = envelope(statement({ ...what, kind, sha }));
  const { lastInsertRowid } = db.prepare('INSERT INTO attestations (ts, kind, iteration_id, commit_sha, title, key_id, body) VALUES (?,?,?,?,?,?,?)')
    .run(Date.now(), kind, iterationId, sha, String(title || '').slice(0, 200), body.signatures[0].keyid, JSON.stringify(body));
  return Number(lastInsertRowid);
}
/** The change is in already: what goes wrong here is told and does not undo it. */
const quietly = (work) => { try { return work(); } catch (err) { lg.warn(`no attestation was written: ${err.message}`); return null; } };

/** @param {{commitSha:string, diff?:string, models?:string[], reviewer?:string|null, agents?:object, scores?:object}} made */
export const attestChange = (iterationId, { commitSha, diff = '', models = [], reviewer = null, agents = {}, scores = {}, total = null }) => quietly(() => {
  const run = db.prepare('SELECT plan_title, base_commit, started_at, trigger, score_rule FROM iterations WHERE id = ?').get(iterationId);
  const tasks = db.prepare('SELECT kind, title FROM tasks WHERE iteration_id = ? ORDER BY id').all(iterationId);
  return keep('change', commitSha, run.plan_title, iterationId, {
    from: run.base_commit, started: run.started_at, finished: Date.now(), run: `${ACTIVE_PROJECT_ID}/run/${iterationId}`,
    asked: { title: run.plan_title, startedBy: run.trigger, branch: WORK_BRANCH, tasks: tasks.slice(0, 100).map((t) => ({ kind: t.kind, title: t.title })) },
    done: { models, reviewedByModel: reviewer, agents, checks: { ...scores, total }, rule: parsed(run.score_rule) },
    byproducts: [{ name: 'the change', digest: { sha256: crypto.createHash('sha256').update(diff).digest('hex') } }],
  });
});

export const attestRelease = ({ id, from, to, branch, commits }) => quietly(() => {
  const mine = db.prepare("SELECT id FROM attestations WHERE kind = 'change' AND commit_sha = ?");
  return keep('release', to, `${commits.length} → ${branch}`, null, {
    from, started: Date.now(), finished: Date.now(), run: `${ACTIVE_PROJECT_ID}/release/${id}`,
    asked: { branch, commits: commits.slice(0, 1000).map((c) => c.sha) },
    done: { byIsl: commits.filter((c) => c.byIsl).length, withAttestation: commits.filter((c) => mine.get(c.sha)).length },
  });
});

export const listAttestations = (limit = 50) => db.prepare('SELECT id, ts, kind, iteration_id AS iterationId, commit_sha AS commitSha, title, key_id AS keyId FROM attestations ORDER BY id DESC LIMIT ?').all(limit);
export const countAttestations = (since = 0, until = Date.now()) => db.prepare('SELECT COUNT(*) AS n FROM attestations WHERE ts >= ? AND ts <= ?').get(since, until).n;
export function getAttestation(id) {
  const row = db.prepare('SELECT kind, commit_sha AS commitSha, body FROM attestations WHERE id = ?').get(Number(id));
  return row ? { ...row, body: JSON.parse(row.body) } : null;
}

/** What an attestation somebody was given says, and whether it can be believed. */
export function verifyAttestation(body) {
  const seen = openEnvelope(body);
  if (!seen.ok) return seen;
  const s = seen.statement;
  return { ok: true, keyId: seen.keyId, commitSha: s.subject?.[0]?.digest?.gitCommit ?? null, project: s.subject?.[0]?.name ?? null, title: s.predicate?.buildDefinition?.externalParameters?.title ?? null, finishedOn: s.predicate?.runDetails?.metadata?.finishedOn ?? null };
}

import crypto from 'node:crypto';
import { audit, pdb } from './platformDb.js';
import { getProject } from './projects.js';
import { hasToEnrol } from './secondFactor.js';
import { getUser } from './users.js';
import { ofField } from '../core/ofField.js';

/**
 * KEYS FOR SCRIPTS.
 *
 * A build server has no browser to sign in with. A person makes a key for it: it acts as that person, never with more
 * than they may do at that moment, and always with less. It ends by itself, and a new password or a suspended account
 * takes the keys away with the sessions.
 *
 * No key approves a change, changes a rule or touches an account: those are answered for by somebody who is there.
 * Only a fingerprint is kept. The key is shown once, when it is made.
 */
const PREFIX = 'isl_';
const DAY = 86_400_000;
const MINUTE = 60_000;
const MOST = 20; // for each person
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const stored = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');

const READS = ['project.read', 'code.read', 'audit.read', 'evidence.read'];
/** What a key may do beyond reading, from the least. */
export const KEY_SCOPES = Object.freeze({
  read: [],
  work: ['loop.run', 'agents.run', 'research.run', 'context.write', 'backlog.write'],
  release: ['loop.run', 'agents.run', 'research.run', 'context.write', 'backlog.write', 'deploy.promote'],
});
/**
 * The requests that change something and that a script has a reason to make. One right opens many doors: who may start
 * the loop may also write files, talk to the assistant and turn the whole app on and off. A door that is not here is
 * closed to every key, the ones that will be added included.
 */
const WORK = /^\/api\/(?:control\/(?:start|stop|cancel|run|restart-loop|restart\/[^/]+)|agents\/[^/]+\/run|backlog(?:\/.*)?|research|schedule\/run-now|proposals\/[^/]+\/reverify|coverage\/(?:measure|seed)|(?:structural|frontend-audit)\/seed|(?:compliance|dora)\/check|context\/(?:scan|verify)|(?:dependencies|flaky)\/scan|health-index\/snapshot|regression\/bisect|deploy\/(?:plan|verify|terraform-check))$/;
const RELEASE = /^\/api\/(?:deploy\/(?:promote|apply-plan)|auto-promote\/run)$/;
/** Who is in front of an editor is there, so they may decide: see `editors.js`. */
const EDITOR = /^\/api\/(?:review-queue\/\d+\/decide|backlog\/(?:features|from-error))$/;
const DOORS = { read: [], work: [WORK], release: [WORK, RELEASE], editor: [EDITOR] };
const MAY = { ...KEY_SCOPES, editor: ['review.decide', 'backlog.write'] };

const shown = (r) => ({
  id: r.id, name: r.name, endsWith: r.ends_with, scope: r.scope, project: r.project_id ? getProject(r.project_id)?.name ?? r.project_id : null,
  createdAt: r.created_at, expiresAt: r.expires_at, expired: r.expires_at < Date.now(), usedAt: r.used_at, usedFrom: r.used_from,
});
export const listKeys = (userId) => pdb.prepare('SELECT * FROM api_keys WHERE user_id = ? ORDER BY id DESC').all(userId).map(shown);

/** @returns the key as it is listed, and `key`: the only time it can be read */
export function makeKey(user, { name, scope = 'read', days = 90, projectId = null } = {}) {
  const called = String(name || '').trim().slice(0, 60);
  if (!called) throw ofField('name', bad('Give the key a name, to know what uses it.'));
  if (!Object.hasOwn(KEY_SCOPES, scope)) throw bad('Choose what the key may do.');
  if (!Number.isInteger(Number(days)) || Number(days) < 1 || Number(days) > 365) throw bad('A key lasts from 1 to 365 days.');
  if (projectId && !getProject(projectId)) throw bad('Unknown project', 404);
  if (pdb.prepare('SELECT COUNT(*) AS n FROM api_keys WHERE user_id = ?').get(user.id).n >= MOST) throw bad('You have twenty keys already: remove one that is not used any more.', 409);
  const key = PREFIX + crypto.randomBytes(32).toString('base64url');
  const { lastInsertRowid } = pdb.prepare('INSERT INTO api_keys (user_id, name, hash, ends_with, scope, project_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(user.id, called, stored(key), key.slice(-4), scope, projectId || null, Date.now(), Date.now() + Number(days) * DAY);
  audit('key.made', { actor: user.email, target: called, detail: { scope, days: Number(days), projectId } });
  return { ...shown(pdb.prepare('SELECT * FROM api_keys WHERE id = ?').get(lastInsertRowid)), key };
}

/** @param {string} [by] who takes it away, when it is not the person who made it */
export function removeKey(user, id, by = user.email) {
  const r = pdb.prepare('SELECT * FROM api_keys WHERE id = ? AND user_id = ?').get(Number(id), user.id);
  if (!r) throw bad('This key is no longer there.', 404);
  pdb.prepare('DELETE FROM api_keys WHERE id = ?').run(r.id);
  audit('key.removed', { actor: by, target: r.name, ...(by !== user.email ? { detail: { of: user.email } } : {}) });
  return { removed: 1 };
}

/** The person behind `Authorization: Bearer isl_…`, and what the key may do. Null when it is not a good key. */
export function resolveKey(header, { ip = null } = {}) {
  const key = /^Bearer (isl_[\w-]{20,100})$/i.exec(String(header || '').trim())?.[1];
  if (!key) return null;
  const r = pdb.prepare('SELECT * FROM api_keys WHERE hash = ?').get(stored(key));
  if (!r || r.expires_at < Date.now()) return null;
  const user = getUser(r.user_id);
  if (user?.status !== 'active' || hasToEnrol(user)) return null;
  if (!r.used_at || Date.now() - r.used_at > MINUTE || r.used_from !== ip) pdb.prepare('UPDATE api_keys SET used_at = ?, used_from = ? WHERE id = ?').run(Date.now(), ip, r.id);
  return limited(user, { id: r.id, name: r.name, scope: r.scope, projectId: r.project_id });
}

/**
 * The person with only what a key, or an editor, may do. `limits` travels with them: every later question about what
 * they may do (`can`) is answered for the key. And whoever asks "is this an administrator?" is told no: what only an
 * administrator does is not for a script.
 */
export function limited(user, key) {
  const limits = { capabilities: new Set([...READS, ...(MAY[key.scope] || [])]), projectId: key.projectId, owner: user.role === 'admin' };
  return { user: { ...user, role: user.role === 'admin' ? 'user' : user.role, rights: [], limits }, key };
}

const ACCOUNTS = /^\/api\/(?:auth(?!\/me$)|admin|projects\/browse)(?:\/|$)/;

/**
 * Why this key may not ask for this, or null when it may. What the person behind it may do is checked apart: a key
 * only takes away. `capability` is null for what everybody signed in may do, and in a request that changes something
 * that means their own account, which is not for a script.
 */
export function refusalFor(key, { method, path, capability, projectId }) {
  const no = key.scope === 'editor' ? 'this cannot be done from an editor: open ISL' : null;
  if (ACCOUNTS.test(path)) return no ?? 'a key cannot do this: sign in';
  if (key.projectId && key.projectId !== String(projectId)) return 'this key is for another project than the one that is open';
  if (method === 'GET' || method === 'HEAD') return null;
  const open = (DOORS[key.scope] || []).some((re) => re.test(path)) && (MAY[key.scope] || []).includes(capability);
  return open ? null : no ?? 'this key does not allow this';
}

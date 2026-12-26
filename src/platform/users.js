import crypto from 'node:crypto';
import { pdb, audit } from './platformDb.js';
import { authCfg } from '../config.js';

const now = () => Date.now();
const id = () => crypto.randomBytes(9).toString('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });

/** What somebody is on the platform. What they may do inside one project is in rbac.js. */
const PLATFORM_ROLES = ['admin', 'user', 'viewer'];
const MIN_PASSWORD = 8;

/* ------------------------------ password hash ----------------------------- */
// scrypt via node:crypto — no external dependency. Format: salt:hash (both hex).

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [saltHex, hashHex] = stored.split(':');
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(String(password), salt, expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/* --------------------------------- users ---------------------------------- */

const rowToUser = (r) =>
  r && {
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    status: r.status,
    hasPassword: !!r.pass_hash,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastLogin: r.last_login,
  };

export const listUsers = () => pdb.prepare('SELECT * FROM users ORDER BY created_at').all().map(rowToUser);
export const getUser = (uid) => rowToUser(pdb.prepare('SELECT * FROM users WHERE id = ?').get(uid));
export const getUserByEmail = (email) =>
  rowToUser(pdb.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').toLowerCase()));

const rawByEmail = (email) => pdb.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').toLowerCase());
const rawById = (uid) => pdb.prepare('SELECT * FROM users WHERE id = ?').get(uid);

export function createUser({ email, name = '', role = 'user', password = null, status, createdBy = 'system' }) {
  const em = String(email || '').trim().toLowerCase();
  if (!em || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) throw new Error('A valid email is required');
  if (getUserByEmail(em)) throw new Error('A user with that email already exists');
  checkRole(role);
  if (password) checkPassword(password);
  const uid = id();
  const passHash = password ? hashPassword(password) : null;
  const st = status || (passHash ? 'active' : 'pending');
  pdb.prepare(
    `INSERT INTO users (id, email, name, role, status, pass_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(uid, em, name || '', role, st, passHash, now(), now());
  audit('user.created', { actor: createdBy, target: em, detail: { role, status: st } });
  return getUser(uid);
}

function checkRole(role) {
  if (!PLATFORM_ROLES.includes(role)) throw fail(400, `The role must be one of: ${PLATFORM_ROLES.join(', ')}`);
}

function checkPassword(password) {
  if (String(password).length < MIN_PASSWORD) throw fail(400, `Password must be at least ${MIN_PASSWORD} characters`);
}

/** Refuse what would leave nobody able to administer ISL. */
function keepAnAdministrator(user, message) {
  if (user.role !== 'admin' || user.status === 'disabled') return;
  if (!listUsers().some((u) => u.id !== user.id && u.role === 'admin' && u.status !== 'disabled')) throw fail(400, message);
}

/** @param {{keepToken?: string}} options  the session that asked, which a new password must not end */
export function updateUser(uid, patch = {}, actor = 'system', { keepToken = null } = {}) {
  const cur = getUser(uid);
  if (!cur) throw fail(404, 'Unknown user');
  if (patch.role != null) checkRole(patch.role);
  // 'pending' lets whoever signs in first choose the password: only an invitation may start that way.
  if (patch.status != null && patch.status !== cur.status && !['active', 'disabled'].includes(patch.status)) throw fail(400, 'The status must be active or disabled');
  if (patch.password != null) checkPassword(patch.password);
  const next = {
    name: patch.name ?? cur.name,
    role: patch.role ?? cur.role,
    status: patch.status ?? cur.status,
  };
  if (next.status === 'active' && !cur.hasPassword) next.status = 'pending';
  if (next.role !== 'admin' || next.status === 'disabled') keepAnAdministrator(cur, 'Cannot demote or disable the last active administrator');
  pdb.prepare('UPDATE users SET name = ?, role = ?, status = ?, updated_at = ? WHERE id = ?').run(
    next.name,
    next.role,
    next.status,
    now(),
    uid,
  );
  if (next.status === 'disabled') destroyUserSessions(uid); // or they would come back with the access
  const { password, ...rest } = patch;
  if (Object.keys(rest).length) audit('user.updated', { actor, target: cur.email, detail: rest });
  if (password) audit('user.password_reset', { actor, target: cur.email, detail: { sessionsEnded: setPassword(uid, password, { keepToken }) } });
  return getUser(uid);
}

/**
 * Store a new password and end the sessions opened with the old one, except the one that asked.
 * An invitation becomes active; a suspended account stays suspended.
 * @returns {number} how many sessions were ended
 */
function setPassword(uid, password, { keepToken = null } = {}) {
  pdb.prepare("UPDATE users SET pass_hash = ?, status = CASE status WHEN 'pending' THEN 'active' ELSE status END, updated_at = ? WHERE id = ?")
    .run(hashPassword(password), now(), uid);
  return Number(pdb.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(uid, stored(keepToken)).changes);
}

export function deleteUser(uid, actor = 'system') {
  const cur = getUser(uid);
  if (!cur) return false;
  keepAnAdministrator(cur, 'Cannot delete the last administrator');
  pdb.prepare('DELETE FROM users WHERE id = ?').run(uid); // cascades sessions
  audit('user.deleted', { actor, target: cur.email });
  return true;
}

/**
 * Seed the bootstrap admin from config. Created "pending" (no password) so the
 * first person to log in with that email sets the password and claims it.
 */
export function seedAdmin() {
  const email = authCfg.seedAdminEmail;
  if (!getUserByEmail(email)) {
    createUser({ email, name: 'Administrator', role: 'admin', status: 'pending', createdBy: 'system' });
    return { seeded: email };
  }
  return { seeded: null };
}

/* -------------------------- authentication flow --------------------------- */

/**
 * Authenticate. A `pending` account (the seeded admin, or any admin-invited
 * user) has no password yet: the first login *claims* the account by setting
 * the supplied password. An `active` account verifies normally.
 *
 * @returns {{ok:boolean, claimed?:boolean, user?:object, error?:string}}
 */
export function authenticate(email, password) {
  const raw = rawByEmail(email);
  if (!raw) return { ok: false, error: 'Invalid email or password' };
  if (raw.status === 'disabled') return { ok: false, error: 'This account is disabled' };
  if (!password || String(password).length < MIN_PASSWORD) return { ok: false, error: `Password must be at least ${MIN_PASSWORD} characters` };

  if (raw.status === 'pending' || !raw.pass_hash) {
    setPassword(raw.id, password); // claim
    audit('user.claimed', { actor: raw.email, target: raw.email });
    return { ok: true, claimed: true, user: getUser(raw.id) };
  }
  if (!verifyPassword(password, raw.pass_hash)) return { ok: false, error: 'Invalid email or password' };
  pdb.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(now(), raw.id);
  audit('user.login', { actor: raw.email, target: raw.email });
  return { ok: true, user: getUser(raw.id) };
}

/** Let a signed-in user change their own password (requires current one). Their other sessions end. */
export function changePassword(uid, currentPassword, newPassword, { keepToken = null } = {}) {
  const raw = rawById(uid);
  if (!raw) throw new Error('Unknown user');
  if (raw.pass_hash && !verifyPassword(currentPassword, raw.pass_hash)) throw new Error('Current password is incorrect');
  if (!newPassword || String(newPassword).length < MIN_PASSWORD) throw new Error(`New password must be at least ${MIN_PASSWORD} characters`);
  const sessionsEnded = setPassword(uid, newPassword, { keepToken });
  audit('user.password_changed', { actor: raw.email, target: raw.email, detail: { sessionsEnded } });
  return { ok: true, sessionsEnded };
}

/* -------------------------------- sessions -------------------------------- */

const HASHED = 'sha256:';

/**
 * What the database keeps of a session: enough to recognise its token, not enough to use it. A plain
 * SHA-256 is right here, unlike for a password: a random token of 32 bytes cannot be guessed.
 */
const stored = (token) => HASHED + crypto.createHash('sha256').update(String(token ?? '')).digest('hex');

/** Sessions opened by an older version were stored as they are. Whoever holds one stays signed in. */
export function hashStoredSessions() {
  const update = pdb.prepare('UPDATE sessions SET token = ? WHERE token = ?');
  for (const { token } of pdb.prepare('SELECT token FROM sessions WHERE token NOT LIKE ?').all(`${HASHED}%`)) update.run(stored(token), token);
}
hashStoredSessions();

export function createSession(uid, { ip = null, agent = null } = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  pdb.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at, ip, agent) VALUES (?, ?, ?, ?, ?, ?)').run(
    stored(token),
    uid,
    now(),
    now() + authCfg.sessionTtlMs,
    ip,
    agent,
  );
  return token;
}

/** Resolve a session token to its live user, or null. Expired tokens are reaped. */
export function resolveSession(token) {
  if (!token) return null;
  const s = pdb.prepare('SELECT * FROM sessions WHERE token = ?').get(stored(token));
  if (!s) return null;
  if (s.expires_at < now()) {
    destroySession(token);
    return null;
  }
  const user = getUser(s.user_id);
  if (!user || user.status === 'disabled') return null;
  return user;
}

export function destroySession(token) {
  if (token) pdb.prepare('DELETE FROM sessions WHERE token = ?').run(stored(token));
}

export function destroyUserSessions(uid) {
  pdb.prepare('DELETE FROM sessions WHERE user_id = ?').run(uid);
}

export function reapSessions() {
  return Number(pdb.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now()).changes);
}

/** Active sessions for the admin panel — safe fields only, never the raw token. */
export function listSessions() {
  return pdb
    .prepare(
      `SELECT s.user_id, s.created_at, s.expires_at, s.ip, s.agent, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.expires_at > ? ORDER BY s.created_at DESC`,
    )
    .all(now())
    .map((r) => ({
      userId: r.user_id,
      email: r.email,
      role: r.role,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      ip: r.ip,
      agent: (r.agent || '').slice(0, 80),
    }));
}

export const countActiveSessions = () => pdb.prepare('SELECT COUNT(*) n FROM sessions WHERE expires_at > ?').get(now()).n;

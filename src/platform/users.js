import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pdb, audit } from './platformDb.js';
import { DATA_DIR, authCfg } from '../config.js';
import { hashPassword, passwordProblem } from './passwords.js';

const now = () => Date.now();
const id = () => crypto.randomBytes(9).toString('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });

/** What somebody is on the platform. What they may do inside one project is in rbac.js. */
const PLATFORM_ROLES = ['admin', 'user', 'viewer'];

/* --------------------------------- users ---------------------------------- */

const rowToUser = (r) =>
  r && {
    id: r.id,
    email: r.email,
    name: r.name,
    role: r.role,
    status: r.status,
    hasPassword: !!r.pass_hash,
    secondFactor: !!r.totp_since,
    ...(r.status === 'pending' ? { invitedUntil: r.invite_hash ? r.invite_expires : null } : {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastLogin: r.last_login,
  };

export const listUsers = () => pdb.prepare('SELECT * FROM users ORDER BY created_at').all().map(rowToUser);
export const getUser = (uid) => rowToUser(pdb.prepare('SELECT * FROM users WHERE id = ?').get(uid));
export const getUserByEmail = (email) =>
  rowToUser(pdb.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').toLowerCase()));

/** Without a password the account waits for the person: the answer has the code to give them, this time only. */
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
  const inviteCode = st === 'pending' ? newInvite(uid) : null;
  return { ...getUser(uid), ...(inviteCode ? { inviteCode } : {}) };
}

function checkRole(role) {
  if (!PLATFORM_ROLES.includes(role)) throw fail(400, `The role must be one of: ${PLATFORM_ROLES.join(', ')}`);
}

function checkPassword(password) {
  const problem = passwordProblem(password);
  if (problem) throw fail(400, problem);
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
  // 'pending' lets whoever has the invitation choose the password: nobody goes back to it from here.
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
export function setPassword(uid, password, { keepToken = null } = {}) {
  pdb.prepare("UPDATE users SET pass_hash = ?, status = CASE status WHEN 'pending' THEN 'active' ELSE status END, invite_hash = NULL, invite_expires = NULL, updated_at = ? WHERE id = ?")
    .run(hashPassword(password), now(), uid);
  forgetTheirDevices(uid);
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

/* ------------------------------- invitations ------------------------------ */

const INVITE_DAYS = 7;
const inviteHash = (code) => crypto.createHash('sha256').update(String(code).toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

/**
 * A code that lets one person choose the password of an account that has none, once and within a week. Without
 * it, whoever typed the address first would become its owner. A new code makes the one before useless.
 */
function newInvite(uid) {
  const code = crypto.randomBytes(10).toString('hex').toUpperCase().replace(/(.{5})(?!$)/g, '$1-');
  pdb.prepare('UPDATE users SET invite_hash = ?, invite_expires = ?, updated_at = ? WHERE id = ?').run(inviteHash(code), now() + INVITE_DAYS * 86_400_000, now(), uid);
  return code;
}

export function renewInvite(uid, actor = 'system') {
  const cur = getUser(uid);
  if (!cur) throw fail(404, 'Unknown user');
  if (cur.status !== 'pending') throw fail(409, 'This account already has a password');
  const inviteCode = newInvite(uid);
  audit('user.invited', { actor, target: cur.email });
  return { ...getUser(uid), inviteCode };
}

/** Back to the invitation: for who lost the password of the only administrator. From the computer ISL runs on. */
export function reopenAccount(uid, actor = 'system') {
  pdb.prepare("UPDATE users SET pass_hash = NULL, status = 'pending' WHERE id = ?").run(uid);
  destroyUserSessions(uid);
  return renewInvite(uid, actor);
}

/** The person invited chooses the password. Null when the code is not the one of this account. */
export function claimAccount(raw, code, password) {
  const given = Buffer.from(inviteHash(code));
  const expected = Buffer.from(raw?.invite_hash || inviteHash(crypto.randomBytes(8).toString('hex')));
  const same = crypto.timingSafeEqual(given, expected);
  if (!same || raw?.status !== 'pending' || !raw.invite_hash || raw.invite_expires < now()) return null;
  // Whoever comes second with the same code finds it already used.
  if (!pdb.prepare('UPDATE users SET invite_hash = NULL, invite_expires = NULL, last_login = ? WHERE id = ? AND invite_hash = ?').run(now(), raw.id, raw.invite_hash).changes) return null;
  setPassword(raw.id, password);
  audit('user.claimed', { actor: raw.email, target: raw.email });
  return getUser(raw.id);
}

const FIRST_SIGN_IN = path.join(DATA_DIR, 'first-sign-in.txt');

/**
 * The first administrator, from the configuration. Until somebody claims it, each start gives it a new code,
 * written where only who can use this computer reads it.
 * @returns {{email:string, inviteCode:string, file:string}|null}  null when somebody already administers ISL
 */
export function seedAdmin() {
  const email = authCfg.seedAdminEmail;
  if (!getUserByEmail(email)) createUser({ email, name: 'Administrator', role: 'admin', createdBy: 'system' });
  const { id: uid, status } = getUserByEmail(email);
  const managed = listUsers().some((u) => u.role === 'admin' && u.status === 'active');
  fs.rmSync(FIRST_SIGN_IN, { force: true });
  if (status !== 'pending' || managed) return null;
  const inviteCode = newInvite(uid);
  fs.writeFileSync(FIRST_SIGN_IN, `Open ISL, choose "I have an invitation code" and sign in with:\n\n  email  ${email}\n  code   ${inviteCode}\n\nThe code works once, for ${INVITE_DAYS} days. ISL writes a new one each time it starts, until it is used.\n`, { mode: 0o600 });
  return { email, inviteCode, file: FIRST_SIGN_IN };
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

/** The keys of their scripts, which would be a way back in, and the browsers that are told things with the page closed. */
function forgetTheirDevices(uid) {
  pdb.prepare('DELETE FROM api_keys WHERE user_id = ?').run(uid);
  pdb.prepare('DELETE FROM push_devices WHERE user_id = ?').run(uid);
}

/** Out everywhere. */
export function destroyUserSessions(uid) {
  pdb.prepare('DELETE FROM sessions WHERE user_id = ?').run(uid);
  forgetTheirDevices(uid);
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

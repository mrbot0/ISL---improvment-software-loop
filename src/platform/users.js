import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pdb, audit } from './platformDb.js';
import { DATA_DIR, authCfg } from '../config.js';
import { hashPassword } from './passwords.js';
import { nowBefore, passwordIsOld, passwordProblem } from './passwordRules.js';
import { checkRights } from './rights.js';
import { ofField } from '../core/ofField.js';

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
    rights: r.rights ? JSON.parse(r.rights) : [],
    status: r.status,
    hasPassword: !!r.pass_hash,
    passwordOld: passwordIsOld(r),
    source: r.source ?? null,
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

/**
 * Without a password the account waits for the person: the answer has the code to give them, this time only.
 * @param {{source?: 'sso'|'scim'}} account  `source`: the company says who they are, and no code is needed
 */
export function createUser({ email, name = '', role = 'user', rights = [], password = null, status, source = null, createdBy = 'system' }) {
  const em = String(email || '').trim().toLowerCase();
  if (!em || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) throw ofField('email', new Error('A valid email is required'));
  if (getUserByEmail(em)) throw ofField('email', new Error('A user with that email already exists'));
  checkRole(role);
  if (password) checkPassword(password, em);
  const may = checkRights(rights);
  const uid = id();
  const passHash = password ? hashPassword(password) : null;
  const st = status || (passHash ? 'active' : 'pending');
  pdb.prepare(
    `INSERT INTO users (id, email, name, role, rights, status, suspended_by, pass_hash, pass_set_at, source, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(uid, em, name || '', role, JSON.stringify(may), st, st !== 'disabled' ? null : source === 'scim' ? 'scim' : 'here', passHash, passHash ? now() : null, source, now(), now());
  audit('user.created', { actor: createdBy, target: em, detail: { role, ...(may.length ? { rights: may } : {}), status: st, ...(source ? { source } : {}) } });
  const inviteCode = st === 'pending' ? newInvite(uid) : null;
  return { ...getUser(uid), ...(inviteCode ? { inviteCode } : {}) };
}

function checkRole(role) {
  if (!PLATFORM_ROLES.includes(role)) throw fail(400, `The role must be one of: ${PLATFORM_ROLES.join(', ')}`);
}

function checkPassword(password, email) {
  const problem = passwordProblem(password, { email });
  if (problem) throw ofField('password', fail(400, problem));
}

/** Refuse what would leave nobody able to administer ISL. */
function keepAnAdministrator(user, message) {
  if (user.role !== 'admin' || user.status === 'disabled') return;
  if (!listUsers().some((u) => u.id !== user.id && u.role === 'admin' && u.status !== 'disabled')) throw fail(400, message);
}

/** How the record calls the directory of the company, which changes accounts with a key and not with a session. */
export const DIRECTORY = 'company directory';
/** Suspended by somebody of ISL, and not by the directory: only somebody of ISL gives the access back. */
export const suspendedHere = (uid) => { const r = pdb.prepare('SELECT status, suspended_by FROM users WHERE id = ?').get(uid); return r?.status === 'disabled' && r.suspended_by !== 'scim'; };

/** @param {{keepToken?: string}} options  the session that asked, which a new password must not end */
export function updateUser(uid, patch = {}, actor = 'system', { keepToken = null } = {}) {
  const cur = getUser(uid);
  if (!cur) throw fail(404, 'Unknown user');
  if (patch.role != null) checkRole(patch.role);
  // 'pending' lets whoever has the invitation choose the password: nobody goes back to it from here.
  if (patch.status != null && patch.status !== cur.status && !['active', 'disabled'].includes(patch.status)) throw fail(400, 'The status must be active or disabled');
  if (patch.password != null) checkPassword(patch.password, cur.email);
  if (patch.name != null && typeof patch.name !== 'string') throw fail(400, 'The name must be text');
  const next = {
    name: (patch.name ?? cur.name).trim().slice(0, 120),
    role: patch.role ?? cur.role,
    rights: patch.rights == null ? cur.rights : checkRights(patch.rights),
    status: patch.status ?? cur.status,
  };
  if (next.status === 'active' && !cur.hasPassword && !cur.source) next.status = 'pending';
  if (next.role !== 'admin' || next.status === 'disabled') keepAnAdministrator(cur, 'Cannot demote or disable the last active administrator');
  pdb.prepare('UPDATE users SET name = ?, role = ?, rights = ?, status = ?, suspended_by = ?, updated_at = ? WHERE id = ?').run(
    next.name,
    next.role,
    JSON.stringify(next.rights),
    next.status,
    next.status !== 'disabled' ? null : suspendedHere(uid) || (patch.status === 'disabled' && actor !== DIRECTORY) ? 'here' : 'scim',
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
  const before = nowBefore(pdb.prepare('SELECT * FROM users WHERE id = ?').get(uid));
  pdb.prepare("UPDATE users SET pass_hash = ?, pass_set_at = ?, pass_before = ?, status = CASE status WHEN 'pending' THEN 'active' ELSE status END, invite_hash = NULL, invite_expires = NULL, updated_at = ? WHERE id = ?")
    .run(hashPassword(password), now(), before, now(), uid);
  forgetTheirDevices(uid);
  return Number(pdb.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(uid, stored(keepToken)).changes);
}

/** The company says who they are: somebody who was invited and never came is in, with no password to choose. */
export function letIn(uid) {
  pdb.prepare(`UPDATE users SET status = CASE status WHEN 'pending' THEN 'active' ELSE status END, source = CASE WHEN pass_hash IS NULL THEN COALESCE(source, 'sso') ELSE source END,
    invite_hash = NULL, invite_expires = NULL, updated_at = ? WHERE id = ?`).run(now(), uid);
  return getUser(uid);
}

/** What else goes with somebody, said by who keeps it: this file does not know of dashboards. Called before the account goes. */
const leaving = new Set();
export const whenSomebodyLeaves = (fn) => leaving.add(fn);

/** @param {{as?: string}} options  what the record calls them, when their name must not be in it */
export function deleteUser(uid, actor = 'system', { as = null } = {}) {
  const cur = getUser(uid);
  if (!cur) return false;
  keepAnAdministrator(cur, 'Cannot delete the last administrator');
  for (const fn of leaving) fn(uid);
  pdb.prepare('DELETE FROM users WHERE id = ?').run(uid); // cascades sessions
  pdb.prepare('DELETE FROM project_roles WHERE user_id = ?').run(uid); // the groups they were in cascade too
  audit('user.deleted', { actor, target: as ?? cur.email });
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
  if (cur.status === 'disabled') throw fail(409, 'This account is suspended: give it access again first');
  if (cur.hasPassword) throw fail(409, 'This account already has a password');
  // Known only through the company until now: with the code they choose a password, and can come in without it.
  if (cur.status === 'active') pdb.prepare("UPDATE users SET status = 'pending' WHERE id = ?").run(uid);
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

/** Is this the invitation of this account, not used yet and in time? */
export function isInvitedWith(raw, code) {
  const given = Buffer.from(inviteHash(code));
  const expected = Buffer.from(raw?.invite_hash || inviteHash(crypto.randomBytes(8).toString('hex')));
  const same = crypto.timingSafeEqual(given, expected);
  return same && raw?.status === 'pending' && !!raw.invite_hash && raw.invite_expires >= now();
}

/** The person invited chooses the password. Null when the code is not the one of this account. */
export function claimAccount(raw, code, password) {
  if (!isInvitedWith(raw, code)) return null;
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

/** @param {{via?: 'sso'|'editor'|'editor-sso'|null, provedAt?: number|null}} how  `via`: the company said who it is, and `provedAt` when they typed their password there, 0 when nobody knows */
export function createSession(uid, { ip = null, agent = null, via = null, provedAt = null } = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  pdb.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at, ip, agent, via, proved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
    stored(token),
    uid,
    now(),
    now() + authCfg.sessionTtlMs,
    ip,
    agent,
    via,
    provedAt,
  );
  return token;
}

const ofAnEditor = (via) => /^editor/.test(via ?? '');

/** Resolve a session token to its live user, or null. Expired tokens are reaped. @param {{editor?: boolean}} how  the token of an editor opens less, so it is never taken for the one of a browser */
export function resolveSession(token, { editor = false } = {}) {
  if (!token) return null;
  const s = pdb.prepare('SELECT * FROM sessions WHERE token = ?').get(stored(token));
  if (!s || ofAnEditor(s.via) !== editor) return null;
  if (s.expires_at < now()) {
    destroySession(token);
    return null;
  }
  const user = getUser(s.user_id);
  if (!user || user.status === 'disabled') return null;
  // How old the password is means nothing to who did not use it.
  return { ...user, via: s.via ?? 'password', passwordOld: user.passwordOld && !/sso$/.test(s.via ?? '') };
}

/** In how many ms this session ends by itself, or null. */
export function sessionLeft(token) {
  const s = token && pdb.prepare('SELECT expires_at FROM sessions WHERE token = ?').get(stored(token));
  return s ? Math.max(0, s.expires_at - now()) : null;
}

export function destroySession(token) {
  if (token) pdb.prepare('DELETE FROM sessions WHERE token = ?').run(stored(token));
}

/** Did whoever holds this session type the password a short while ago? */
const PROOF_LASTS = 15 * 60_000;
export function provedLately(token) {
  const s = token && pdb.prepare('SELECT created_at, proved_at FROM sessions WHERE token = ?').get(stored(token));
  return !!s && now() - (s.proved_at ?? s.created_at) < PROOF_LASTS;
}
export const proveSession = (token, at = now()) => { pdb.prepare('UPDATE sessions SET proved_at = ? WHERE token = ?').run(at, stored(token)); };
/** Was it opened a short while ago, however that was? */
export function openedLately(token) {
  const s = token && pdb.prepare('SELECT created_at FROM sessions WHERE token = ?').get(stored(token));
  return !!s && now() - s.created_at < PROOF_LASTS;
}

/** The keys of their scripts, which would be a way back in, and the browsers that are told things with the page closed. */
function forgetTheirDevices(uid) {
  pdb.prepare('DELETE FROM api_keys WHERE user_id = ?').run(uid);
  pdb.prepare('DELETE FROM push_devices WHERE user_id = ?').run(uid);
}

/** Out everywhere. @param {{keepToken?: string}} options  the session that asked, when it is one of theirs */
export function destroyUserSessions(uid, { keepToken = null } = {}) {
  pdb.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(uid, stored(keepToken));
  forgetTheirDevices(uid);
}

export function reapSessions() {
  return Number(pdb.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now()).changes);
}

/** Enough of the fingerprint to say which one, and of no use to anybody who wanted to be it. */
const nameOf = (token) => token.slice(HASHED.length, HASHED.length + 16);

/** The sessions that are open, never with their token. @param {{userId?:string, current?:string}} of  `current`: the token of who asks */
export function listSessions({ userId = null, current = null } = {}) {
  return pdb
    .prepare(
      `SELECT s.token, s.user_id, s.created_at, s.expires_at, s.ip, s.agent, s.via, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.expires_at > ? AND (? IS NULL OR s.user_id = ?) ORDER BY s.created_at DESC`,
    )
    .all(now(), userId, userId)
    .map((r) => ({
      id: nameOf(r.token),
      userId: r.user_id,
      email: r.email,
      role: r.role,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
      ip: r.ip,
      via: r.via ?? 'password',
      agent: (r.agent || '').slice(0, 300), // a browser says its own name after the first eighty letters
      current: !!current && r.token === stored(current),
    }));
}

/** One browser only: the others of that person stay signed in. */
export function endSession(uid, sessionId) {
  const token = pdb.prepare('SELECT token FROM sessions WHERE user_id = ?').all(uid).map((r) => r.token).find((t) => nameOf(t) === sessionId);
  if (!token) throw fail(404, 'This session is already over.');
  pdb.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export const countActiveSessions = () => pdb.prepare('SELECT COUNT(*) n FROM sessions WHERE expires_at > ?').get(now()).n;

import { audit, pdb } from './platformDb.js';
import { attempt, justStopped, succeeded } from './loginGuard.js';
import { passwordProblem, usedBefore } from './passwordRules.js';
import { verifyPassword } from './passwords.js';
import { useCode } from './secondFactor.js';
import { passwordsAreForAdministrators } from './sso.js';
import { claimAccount, getUser, isInvitedWith, openedLately, provedLately, setPassword } from './users.js';

/**
 * SIGNING IN.
 *
 * A wrong answer never says which part was wrong, and takes as long for an address nobody has. That an account is
 * suspended, or wants a second code, is said only to who knows its password.
 */

const no = (error, more = {}) => ({ ok: false, status: 401, error, ...more });
const rawByEmail = (email) => pdb.prepare('SELECT * FROM users WHERE email = ?').get(email);

function tooMany(wait) {
  const seconds = Math.ceil(wait / 1000);
  return { ok: false, status: 429, error: `Too many attempts. Try again in ${seconds} seconds.`, retryAfter: seconds };
}

const WRONG_CODE = 'That code is not right, or it was already used';
/** Every code somebody sends goes through here, whatever it is for: the wrong ones of one account are counted together. */
function tryCode(uid, code) {
  const key = `code:${uid}`;
  const wait = attempt([key]);
  if (wait) return { wait, right: false };
  const right = useCode(uid, code);
  if (right) succeeded([key]);
  return { wait: 0, right };
}

/** What there is to say about the code of the second factor, or null when it is right. */
function secondFactor(raw, code, { keys, wrong }) {
  if (!code) {
    succeeded(keys); // the first answer was right: asking for the code is not a wrong attempt
    return no('Enter the code of your authenticator app', { needsCode: true });
  }
  const { wait, right } = tryCode(raw.id, code);
  if (wait) return tooMany(wait);
  return right ? null : wrong(WRONG_CODE, { needsCode: true });
}

/**
 * @param {{code?:string, inviteCode?:string, ip?:string}} more  `inviteCode`: the first time, with the password chosen now
 * @returns {Promise<{ok:boolean, claimed?:boolean, user?:object, error?:string, status?:number, needsCode?:boolean, retryAfter?:number}>}
 */
export async function authenticate(email, password, { code, inviteCode, ip = 'local' } = {}) {
  const name = String(email ?? '').trim().toLowerCase().slice(0, 320);
  const mine = `account:${name}|${ip}`;
  const keys = [mine, `address:${ip}`];
  const problem = inviteCode ? passwordProblem(password, { email: name }) : null;
  if (problem) return { ok: false, status: 400, error: problem };

  const wait = attempt(keys);
  if (wait) return tooMany(wait);
  const wrong = (error, more) => {
    if (justStopped(mine)) audit('user.login_stopped', { actor: 'system', target: name, detail: { ip } });
    return no(error, more);
  };

  const raw = rawByEmail(name);
  const notHere = passwordsAreForAdministrators() && raw?.role !== 'admin';
  if (inviteCode && !notHere) {
    // The account may have a second factor already: known only through the company until now, or with its password forgotten.
    // The invitation stands for the password, never for both.
    if (raw?.totp_since && isInvitedWith(raw, inviteCode)) {
      const refused = secondFactor(raw, code, { keys, wrong });
      if (refused) return refused;
    }
    const user = claimAccount(raw, inviteCode, password);
    if (!user) return wrong('This invitation code is not valid any more, or it is for another address. Ask an administrator for a new one.');
    succeeded(keys);
    return { ok: true, claimed: true, user };
  }

  const right = await verifyPassword(password, raw?.pass_hash);
  if (!raw || !right) return wrong('Invalid email or password');
  if (raw.status === 'disabled') return no('This account is disabled');
  if (notHere) return no('Here only administrators sign in with a password: use the account of the company');

  const refused = raw.totp_since ? secondFactor(raw, code, { keys, wrong }) : null;
  if (refused) return refused;
  succeeded(keys);
  pdb.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(Date.now(), raw.id);
  audit('user.login', { actor: raw.email, target: raw.email });
  return { ok: true, user: getUser(raw.id) };
}

/** Is it really the owner of this session? Asked again before what a page left open must not be able to do. */
export async function confirmPassword(uid, password, message = 'Current password is incorrect') {
  const raw = pdb.prepare('SELECT * FROM users WHERE id = ?').get(uid);
  if (!raw) throw Object.assign(new Error('Unknown user'), { status: 404 });
  const key = `account:session|${uid}`;
  const wait = attempt([key]);
  if (wait) throw Object.assign(new Error(tooMany(wait).error), { status: 429 });
  if (!(await verifyPassword(password, raw.pass_hash))) throw Object.assign(new Error(message), { status: 400 });
  succeeded([key]);
  return raw;
}

/**
 * The password again, or, for who came in through the company, a sign-in there that is fresh. `needsPassword` makes the
 * page ask for whichever of the two it is and then send the request again.
 * @param {{orJustOpened?: boolean}} options  a session opened a moment ago is enough: some services never say when somebody signed in
 */
export async function confirmOwner(user, token, password, { orJustOpened = false } = {}) {
  if (password || user.via !== 'sso') return void await confirmPassword(user.id, password);
  if (!provedLately(token) && !(orJustOpened && openedLately(token))) throw Object.assign(new Error('Show again that it is you to do this.'), { status: 403, needsPassword: true });
}

/** A code of the second factor, for this session. */
export function confirmCode(uid, code) {
  const { wait, right } = tryCode(uid, code);
  if (wait) throw Object.assign(new Error(tooMany(wait).error), { status: 429 });
  if (!right) throw Object.assign(new Error(WRONG_CODE), { status: 400 });
}

/** The password and a code: what touches the second factor needs both, or the password alone would be enough to get past it. */
export async function confirmBoth(user, token, password, code) {
  await confirmOwner(user, token, password);
  confirmCode(user.id, code);
}

/** In, with the word of the company and not with a password. */
export function noteSignIn(user, via) {
  pdb.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(Date.now(), user.id);
  audit('user.login', { actor: user.email, target: user.email, detail: { via } });
}

/** Let a signed-in user change their own password (requires current one). Their other sessions end. */
export async function changePassword(uid, currentPassword, newPassword, { keepToken = null } = {}) {
  const problem = passwordProblem(newPassword, { email: getUser(uid)?.email });
  if (problem) throw new Error(problem);
  const raw = await confirmPassword(uid, currentPassword);
  if (newPassword === currentPassword) throw new Error('The new password is the one you have now');
  if (await usedBefore(raw, newPassword)) throw new Error('This password was used before: choose one that is new');
  const sessionsEnded = setPassword(uid, newPassword, { keepToken });
  audit('user.password_changed', { actor: raw.email, target: raw.email, detail: { sessionsEnded } });
  return { ok: true, sessionsEnded };
}

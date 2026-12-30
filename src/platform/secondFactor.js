import crypto from 'node:crypto';
import { audit, getPlatformSetting, pdb, setPlatformSetting } from './platformDb.js';
import { seal, unseal } from './secretBox.js';
import { nameOfHere } from './look.js';
import { appAddress, newSecret, stepOfCode } from './totp.js';
import { ofField } from '../core/ofField.js';

/**
 * THE SECOND FACTOR: something you have, beside the password.
 *
 * The key of the app is sealed in the database (secretBox.js), a code is good once, and for a lost phone there
 * are ten codes shown one single time, of which only the fingerprints are kept. An administrator can require it;
 * whoever has to and has not set it up can do nothing else until they do.
 */

const fail = (status, message) => Object.assign(new Error(message), { status });
const rowOf = (uid) => pdb.prepare('SELECT * FROM users WHERE id = ?').get(uid);
const RECOVERY_CODES = 10;

/* --------------------------------- who has to ------------------------------ */

const WHO = ['nobody', 'admins', 'everyone'];
export const whoNeedsIt = () => { const v = getPlatformSetting('security.secondFactor', 'nobody'); return WHO.includes(v) ? v : 'nobody'; };
export function setWhoNeedsIt(who, actor) {
  if (!WHO.includes(who)) throw fail(400, `The second factor can be required of: ${WHO.join(', ')}`);
  setPlatformSetting('security.secondFactor', who);
  audit('security.second_factor_policy', { actor, detail: { required: who } });
  return who;
}
export const mustHaveIt = (user) => { const who = whoNeedsIt(); return who === 'everyone' || (who === 'admins' && user?.role === 'admin'); };
/** Whoever comes in through the company, when an administrator said that the second factor is asked there. */
const askedThere = (user) => {
  const sso = getPlatformSetting('security.sso', null);
  return !!sso?.on && !!sso.asksSecondFactor && (user.via ? user.via === 'sso' : !user.hasPassword);
};
/** Signed in, but allowed to do nothing until the second factor is set up. */
export const hasToEnrol = (user) => !!user && !user.secondFactor && mustHaveIt(user) && !askedThere(user);

/* ---------------------------------- the codes ------------------------------ */

const plain = (code) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const fingerprint = (code) => crypto.createHash('sha256').update(plain(code)).digest('hex');

/** Ten codes of 50 bits: too many to guess, short enough to write on paper. Without 0, O, 1 and I. */
function newRecoveryCodes(uid) {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const codes = Array.from({ length: RECOVERY_CODES }, () => [...crypto.randomBytes(10)].map((b) => letters[b & 31]).join('').replace(/(.{5})/, '$1-'));
  pdb.prepare('UPDATE users SET recovery_codes = ? WHERE id = ?').run(JSON.stringify(codes.map(fingerprint)), uid);
  return codes;
}
const storedCodes = (row) => { try { return JSON.parse(row.recovery_codes || '[]'); } catch { return []; } };

/** Use a code of the app or a recovery code. Each is good once. */
export function useCode(uid, code) {
  const row = rowOf(uid);
  if (!row?.totp_since) return false;
  const list = storedCodes(row);
  const left = list.filter((h) => h !== fingerprint(code));
  if (left.length < list.length) {
    // The list as it was read is part of the condition: the same code sent twice together works once.
    const used = pdb.prepare('UPDATE users SET recovery_codes = ? WHERE id = ? AND recovery_codes = ?').run(JSON.stringify(left), uid, row.recovery_codes).changes === 1;
    if (used) audit('user.recovery_code_used', { actor: row.email, target: row.email, detail: { left: left.length } });
    return used;
  }
  const secret = unseal(row.totp_secret);
  if (!secret) throw fail(401, 'The key of the second factor cannot be read on this computer: use a recovery code');
  const step = stepOfCode(secret, code);
  return step !== null && pdb.prepare('UPDATE users SET totp_step = ? WHERE id = ? AND (totp_step IS NULL OR totp_step < ?)').run(step, uid, step).changes === 1;
}

/* ---------------------------------- on and off ----------------------------- */

export function secondFactorOf(uid) {
  const row = rowOf(uid);
  return { on: !!row?.totp_since, since: row?.totp_since ?? null, codesLeft: row?.totp_since ? storedCodes(row).length : 0, required: mustHaveIt(row) };
}

/** A new key, not in force yet: it is when the app shows a code that belongs to it. */
export function startSecondFactor(uid) {
  const row = rowOf(uid);
  if (row.totp_since) throw fail(409, 'The second factor is already on');
  const secret = newSecret();
  pdb.prepare('UPDATE users SET totp_secret = ?, totp_step = NULL WHERE id = ?').run(seal(secret), uid);
  return { secret, address: appAddress(secret, row.email, nameOfHere()) };
}

/** @returns {string[]} the recovery codes, this time only */
export function turnOnSecondFactor(uid, code) {
  const row = rowOf(uid);
  if (row.totp_since) throw fail(409, 'The second factor is already on');
  const secret = unseal(row.totp_secret);
  if (!secret) throw fail(409, 'Start again: there is no key waiting for a code');
  const step = stepOfCode(secret, code);
  if (step === null) throw ofField('code', fail(400, 'That code is not right. Check that the clock of the phone is set automatically.'));
  pdb.prepare('UPDATE users SET totp_since = ?, totp_step = ? WHERE id = ?').run(Date.now(), step, uid);
  audit('user.second_factor_on', { actor: row.email, target: row.email });
  return newRecoveryCodes(uid);
}

export function renewRecoveryCodes(uid) {
  const row = rowOf(uid);
  audit('user.recovery_codes_renewed', { actor: row.email, target: row.email });
  return newRecoveryCodes(uid);
}

export function turnOffSecondFactor(uid, actor) {
  const row = rowOf(uid);
  if (!row) throw fail(404, 'Unknown user');
  if (actor === row.email && mustHaveIt(row)) throw fail(409, 'An administrator requires the second factor: it cannot be turned off');
  pdb.prepare('UPDATE users SET totp_secret = NULL, totp_since = NULL, totp_step = NULL, recovery_codes = NULL WHERE id = ?').run(uid);
  audit('user.second_factor_off', { actor, target: row.email });
}

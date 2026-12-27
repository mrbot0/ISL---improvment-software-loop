import crypto from 'node:crypto';
import { promisify } from 'node:util';

/**
 * Passwords, kept as scrypt fingerprints (`salt:hash`, both hex; no external dependency).
 *
 * Checking one takes a tenth of a second and 16 MB on purpose. That is a good price for a person and a lever for
 * whoever wants to stop the server, so a check never blocks the rest, and only a few go on at once.
 */

const scrypt = promisify(crypto.scrypt);
const LENGTH = 64;
export const MIN_PASSWORD = 8;
const MAX_PASSWORD = 1000;
const AT_ONCE = 4;
const IN_LINE = 40;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(String(password), salt, LENGTH).toString('hex')}`;
}

/** Why this cannot be a password, or null. */
export function passwordProblem(password) {
  const { length } = String(password ?? '');
  if (length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters`;
  return length > MAX_PASSWORD ? `Password must be at most ${MAX_PASSWORD} characters` : null;
}

let going = 0;
const line = [];
async function oneAtATime(work) {
  if (going >= AT_ONCE) {
    if (line.length >= IN_LINE) throw Object.assign(new Error('Too many people are signing in right now. Try again in a moment.'), { status: 503 });
    await new Promise((go) => line.push(go));
  }
  going++;
  try { return await work(); } finally { going--; line.shift()?.(); }
}

let nobody = null;
/**
 * Is this the password? With no fingerprint to compare it takes the same time and answers no: how long the answer
 * takes must not tell which addresses have an account.
 */
export async function verifyPassword(password, stored) {
  const [saltHex, hashHex] = String(stored || (nobody ??= hashPassword(crypto.randomBytes(16)))).split(':');
  const expected = Buffer.from(hashHex || '', 'hex');
  if (expected.length !== LENGTH || String(password ?? '').length > MAX_PASSWORD) return false;
  const actual = await oneAtATime(() => scrypt(String(password ?? ''), Buffer.from(saltHex, 'hex'), LENGTH));
  return crypto.timingSafeEqual(actual, expected) && !!stored;
}

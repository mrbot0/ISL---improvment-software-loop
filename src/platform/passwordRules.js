import { audit, getPlatformSetting, setPlatformSetting } from './platformDb.js';
import { MIN_PASSWORD, passwordProblem as tooShort, verifyPassword } from './passwords.js';

/**
 * WHAT A PASSWORD HAS TO BE, as the company decides.
 *
 * Out of the box: eight characters, and not one of those everybody tries first. A company can ask for more: longer, with
 * different kinds of characters, not one that was used before, changed every so many days. The last two are there because
 * many are asked for them by who checks on them; a long password that never changes, with a second factor, is worth more.
 */
const KEY = 'security.passwords';
const DEFAULTS = { min: MIN_PASSWORD, mixed: false, remember: 0, days: 0 };
const LIMITS = { min: [MIN_PASSWORD, 64], remember: [0, 10], days: [0, 730] };
const fail = (message) => Object.assign(new Error(message), { status: 400 });

export const passwordRules = () => ({ ...DEFAULTS, ...getPlatformSetting(KEY, {}) });

export function setPasswordRules(patch = {}, actor = 'system') {
  const next = passwordRules();
  for (const [name, [least, most]] of Object.entries(LIMITS)) {
    if (patch[name] === undefined) continue;
    const n = Number(patch[name]);
    if (!Number.isInteger(n) || n < least || n > most) throw fail(`"${name}" must be a number from ${least} to ${most}`);
    next[name] = n;
  }
  if (patch.mixed !== undefined) next.mixed = patch.mixed === true;
  setPlatformSetting(KEY, next);
  audit('security.password_rules', { actor, detail: next });
  return next;
}

/** The first ones anybody tries, as letters and digits only: the usual changes to them do not help. */
const KNOWN = new Set(['password', 'passw0rd', 'parolachiave', '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000', 'qwertyui', 'qwertyuiop', 'qwerty123', '1q2w3e4r', '1qaz2wsx', 'asdfghjkl', 'abcd1234',
  'letmein1', 'welcome1', 'iloveyou', 'sunshine', 'princess', 'football', 'baseball', 'superman', 'trustno1', 'administrator', 'admin123', 'changeme', 'benvenuto', 'juventus', 'francesco', 'alessandro', 'ciaociao', 'amoremio']);
const bare = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/** Why this cannot be the password of this person, or null. */
export function passwordProblem(password, { email = '' } = {}) {
  const { min, mixed } = passwordRules();
  const text = String(password ?? '');
  const short = tooShort(text);
  if (short && (text.length >= min || min === MIN_PASSWORD)) return short;
  if (text.length < min) return `Password must be at least ${min} characters`;
  if (mixed && ![/\p{Ll}/u, /\p{Lu}/u, /\d/].every((kind) => kind.test(text))) return 'The password needs small letters, capital letters and numbers';
  const plain = bare(text);
  const name = bare(String(email).split('@')[0]);
  if (KNOWN.has(plain) || KNOWN.has(plain.replace(/\d{1,4}$/, '')) || /^(.)\1*$/.test(plain)) return 'This password is one of the first anybody would try. Choose another one.';
  return name.length >= 4 && plain.replace(/\d*$/, '') === name ? 'The password must not be your own name' : null;
}

const before = (row) => { try { return JSON.parse(row?.pass_before || '[]'); } catch { return []; } };
/** What to keep once this account has a new password. */
export const nowBefore = (row) => { const { remember } = passwordRules(); return remember && row?.pass_hash ? JSON.stringify([row.pass_hash, ...before(row)].slice(0, remember)) : null; };

/** Was it one of the last ones of this account, the one in use included? */
export async function usedBefore(row, password) {
  const { remember } = passwordRules();
  if (!remember) return false;
  for (const hash of [row.pass_hash, ...before(row)].filter(Boolean).slice(0, remember + 1)) if (await verifyPassword(password, hash)) return true;
  return false;
}

/** Has it been in use for longer than the company wants? Who has none signs in another way. */
export function passwordIsOld(row, now = Date.now()) {
  if (!row?.pass_hash) return false;
  const { days } = passwordRules();
  return days > 0 && now - (row.pass_set_at ?? row.created_at) > days * 86_400_000;
}

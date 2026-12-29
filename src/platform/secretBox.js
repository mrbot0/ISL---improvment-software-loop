import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import { environmentInVault, opensIsl, troubleOf, valueOf } from '../core/vault.js';

/**
 * WHAT IS SECRET AND HAS TO BE READ AGAIN.
 *
 * A password is only ever compared, so a fingerprint of it is enough. The key that signs a webhook or the one
 * of an authenticator app has to come back as it was: those are encrypted (AES-256-GCM), and the key is not in
 * the database. Whoever gets a copy of a database, or of a backup, does not get the secrets in it.
 *
 * The key is ISL_SECRET_KEY, or a file next to the databases that ISL writes the first time it needs one. When it
 * changes, the one before (ISL_SECRET_KEY_BEFORE, or that file) is used once, by `keptSecrets.js`, to close everything
 * again with the new one. Nothing else believes it, and from then on not even he does: a key is often changed because
 * somebody else has it, and what they write in a database later must not be closed again as if it were ours.
 *
 * What the company keeps in its own vault is not here at all: only where it is there, signed with the same key, so that
 * nobody who can write in a database can make ISL read something else.
 */

const MARK = 'sealed:v1:';
const POINT = 'vault:v1:';
const KEY_FILE = path.join(DATA_DIR, 'secret.key');
/** Which keys have done all they had to, signed with the one of now. Not in a database: who can write there could take it away. */
const DONE_FILE = path.join(DATA_DIR, 'secret.changed');

const written = (name) => {
  const given = (process.env[name] || '').trim();
  if (given && given.length < 16) throw new Error(`${name} is too short: use at least 16 characters`);
  return given ? crypto.createHash('sha256').update(given).digest() : null;
};
function inFile({ make }) {
  if (make) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // Two copies of ISL may start together: only one of them writes the file, and both read it.
    try { fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }); } catch (err) { if (err.code !== 'EEXIST') throw err; }
  } else if (!fs.existsSync(KEY_FILE)) return null;
  const bytes = Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
  if (bytes.length !== 32) throw new Error(`${KEY_FILE} is not a key ISL wrote`);
  return bytes;
}

const done = (old, key) => crypto.createHmac('sha256', key).update('done with\0').update(old).digest('hex');
function doneWith() {
  try { return fs.readFileSync(DONE_FILE, 'utf8').split('\n').filter(Boolean); } catch (err) { if (err.code === 'ENOENT') return []; throw err; }
}

let cached = null;
/** `now` closes and opens; `before` only opens what has to be closed again, until that is done. */
function keys() {
  if (cached) return cached;
  const given = written('ISL_SECRET_KEY');
  const now = given ?? inFile({ make: true });
  const old = [written('ISL_SECRET_KEY_BEFORE'), given && inFile({ make: false })].filter((k) => k && !k.equals(now));
  const over = old.length ? doneWith() : [];
  cached = { now, old, before: old.filter((k) => !over.includes(done(k, now))) };
  return cached;
}
/** A backup that was put back is closed with the key of its time: somebody asked for it, so that key is needed once more. */
export function useTheKeysBeforeAgain() { cached = { ...keys(), before: keys().old }; }
/** Everything is closed with the key of now. */
export function doneWithTheKeysBefore() {
  const { now, old, before } = keys();
  if (!before.length) return;
  fs.writeFileSync(`${DONE_FILE}.part`, `${old.map((k) => done(k, now)).join('\n')}\n`, { mode: 0o600, flush: true });
  fs.renameSync(`${DONE_FILE}.part`, DONE_FILE);
  cached = { ...keys(), before: [] };
}
/** For the page, and for who changes the key. Never the key. */
export const aboutTheKey = () => ({
  from: !(process.env.ISL_SECRET_KEY || '').trim() ? 'file' : environmentInVault().some((x) => x.name === 'ISL_SECRET_KEY') ? 'vault' : 'environment',
  before: keys().before.length > 0, over: keys().old.length > 0 && !keys().before.length, file: fs.existsSync(KEY_FILE),
});

export const isSealed = (text) => String(text ?? '').startsWith(MARK) || isInVault(text);

function open(sealed, key, purpose = '') {
  try {
    const raw = Buffer.from(sealed.slice(MARK.length), 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(purpose));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/**
 * @param {string} text  a secret; or where it is in the vault, as `pointTo` wrote it, which is kept as it is
 * @param {string} [purpose]  what is closed for one thing does not open as another
 */
export function seal(text, purpose = '') {
  if (isInVault(text)) {
    if (!referenceIn(text)) throw Object.assign(new Error('This is not a place in the vault that ISL wrote'), { status: 400 });
    return text;
  }
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keys().now, iv);
  c.setAAD(Buffer.from(purpose));
  const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return MARK + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

/** The text again, or null: this key does not open it (another machine, or the key was lost), or the vault has not given it. */
export function unseal(sealed, purpose = '') {
  const reference = referenceIn(sealed);
  if (reference) { const text = valueOf(reference); return text !== null && opensIsl(text, reference) ? null : text; } // it can change there after it was chosen
  return isInVault(sealed) || !isSealed(sealed) ? null : open(sealed, keys().now, purpose);
}

/* ------------------------------ what is in the vault ------------------------------ */

const proof = (reference, key) => crypto.createHmac('sha256', key).update(`in the vault\0${reference}`).digest('base64url');
export const isInVault = (text) => String(text ?? '').startsWith(POINT);
/** What is kept instead of the secret. Only for who may choose it: see vaultGate.js. */
export const pointTo = (reference) => `${POINT}${proof(reference, keys().now)}:${reference.slice('vault:'.length)}`;
/** `vault:team/github#token`, or null when ISL did not write this. */
export const referenceIn = (kept) => signedWith([keys().now], kept);
function signedWith(list, kept) {
  const [, said, where] = /^vault:v1:([\w-]{43}):(.+)$/s.exec(String(kept ?? '')) ?? [];
  if (!where) return null;
  const reference = `vault:${where}`;
  return list.some((k) => crypto.timingSafeEqual(Buffer.from(proof(reference, k)), Buffer.from(said))) ? reference : null;
}
/** Whether it will never open again: the vault may answer in a moment, a lost key does not come back. */
export const isLost = (kept) => !!kept && !referenceIn(kept) && unseal(kept) === null;

/** @throws saying why it cannot be read. `later`: it is worth asking again */
export function openSecret(kept) {
  const text = unseal(kept);
  if (text !== null) return text;
  const reference = referenceIn(kept);
  if (!reference) throw new Error('it was encrypted with another key: write it again');
  if (valueOf(reference) !== null) throw Object.assign(new Error('This one opens ISL itself: it is not for a connection'), { status: 400 });
  throw Object.assign(new Error(troubleOf(reference) ?? 'The vault has not answered yet: try again in a moment'), { later: true, status: 503 });
}

/* -------------------------------- another key -------------------------------- */

/** Closed again with the key of now, wherever in this text there is something closed with one of before. The same text when there is nothing to do. */
export function withTheNewKey(text) {
  return String(text).replace(/sealed:v1:[\w-]+/g, (sealed) => {
    if (open(sealed, keys().now) !== null) return sealed;
    for (const key of keys().before) { const plain = open(sealed, key); if (plain !== null) return seal(plain); }
    return sealed;
  }).replace(/vault:v1:[\w-]{43}:[\w./#-]+/g, (kept) => { const reference = signedWith(keys().before, kept); return reference ? pointTo(reference) : kept; });
}

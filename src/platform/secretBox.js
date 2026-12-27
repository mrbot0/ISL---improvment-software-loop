import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';

/**
 * WHAT IS SECRET AND HAS TO BE READ AGAIN.
 *
 * A password is only ever compared, so a fingerprint of it is enough. The key that signs a webhook or the one
 * of an authenticator app has to come back as it was: those are encrypted (AES-256-GCM), and the key is not in
 * the database. Whoever gets a copy of a database, or of a backup, does not get the secrets in it.
 *
 * The key is ISL_SECRET_KEY, or a file next to the databases that ISL writes the first time it needs one.
 */

const MARK = 'sealed:v1:';
const KEY_FILE = path.join(DATA_DIR, 'secret.key');

let cached = null;
function key() {
  if (cached) return cached;
  const given = (process.env.ISL_SECRET_KEY || '').trim();
  if (given) {
    if (given.length < 16) throw new Error('ISL_SECRET_KEY is too short: use at least 16 characters');
    return (cached = crypto.createHash('sha256').update(given).digest());
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  // Two copies of ISL may start together: only one of them writes the file, and both read it.
  try { fs.writeFileSync(KEY_FILE, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }); } catch (err) { if (err.code !== 'EEXIST') throw err; }
  const bytes = Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
  if (bytes.length !== 32) throw new Error(`${KEY_FILE} is not a key ISL wrote`);
  return (cached = bytes);
}

export const isSealed = (text) => String(text ?? '').startsWith(MARK);

export function seal(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return MARK + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

/** The text again, or null when this key does not open it (another machine, or the key was lost). */
export function unseal(sealed) {
  if (!isSealed(sealed)) return null;
  try {
    const raw = Buffer.from(sealed.slice(MARK.length), 'base64url');
    const d = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

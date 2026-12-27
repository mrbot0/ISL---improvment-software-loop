import crypto from 'node:crypto';

/** The six digits of an authenticator app (RFC 6238 with the values every app uses: SHA-1, 30 seconds, 6 digits). */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS = 30_000;

function base32(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xfffff;
    bits += 8;
    while (bits >= 5) { bits -= 5; out += ALPHABET[(value >>> bits) & 31]; }
  }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}

function bytesOf(text) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const c of String(text).toUpperCase().replace(/[\s=-]/g, '')) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error('not a base32 key');
    value = ((value << 5) | i) & 0xfffff;
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((value >>> bits) & 255); }
  }
  return Buffer.from(out);
}

export const newSecret = () => base32(crypto.randomBytes(20));

/** The code of one 30-second step. */
export function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', bytesOf(secret)).update(counter).digest();
  const at = h[19] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export const stepNow = (now = Date.now()) => Math.floor(now / STEP_MS);

/**
 * The step a code belongs to, or null. The one before and the one after are good too: the clock of a phone is
 * never exact.
 */
export function stepOfCode(secret, code, now = Date.now()) {
  const given = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(given)) return null;
  return [0, -1, 1].map((d) => stepNow(now) + d).find((step) => crypto.timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(given))) ?? null;
}

/** What the square on the screen says to the app. */
export const appAddress = (secret, email, issuer = 'ISL') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;

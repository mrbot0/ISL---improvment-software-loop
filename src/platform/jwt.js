import crypto from 'node:crypto';

/**
 * READING A SIGNED TOKEN OF SOMEBODY ELSE (RFC 7519), such as the one that says who has just signed in.
 *
 * The token itself says which algorithm it was signed with, and believing it is how such checks have been got around: so
 * only signatures made with a pair of keys count, and the key has to be of the kind the algorithm needs. `none`, and the
 * ones made with a shared secret, are not in the list.
 */
const PSS = { padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST };
const ALGORITHMS = {
  RS256: ['sha256', 'RSA'], RS384: ['sha384', 'RSA'], RS512: ['sha512', 'RSA'],
  PS256: ['sha256', 'RSA', PSS], PS384: ['sha384', 'RSA', PSS], PS512: ['sha512', 'RSA', PSS],
  ES256: ['sha256', 'EC', { dsaEncoding: 'ieee-p1363' }, 'P-256'], ES384: ['sha384', 'EC', { dsaEncoding: 'ieee-p1363' }, 'P-384'], ES512: ['sha512', 'EC', { dsaEncoding: 'ieee-p1363' }, 'P-521'],
  EdDSA: [null, 'OKP', {}, 'Ed25519'],
};
const LEEWAY = 120; // seconds two clocks may be apart
const LONGEST = 100_000;

export class BadToken extends Error {}
const bad = (why) => new BadToken(why);
const json = (part) => { try { const v = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };

/** Which key it was signed with: the caller may have to fetch the keys again when it is not among them. */
export function keyFor(header, keys) {
  const [, kty, , crv] = ALGORITHMS[header.alg];
  const fit = keys.filter((k) => k.kty === kty && (!crv || k.crv === crv) && (!k.use || k.use === 'sig') && (!k.alg || k.alg === header.alg));
  return header.kid === undefined ? (fit.length === 1 ? fit[0] : null) : fit.find((k) => k.kid === header.kid) ?? null;
}

export function headerOf(token) {
  const parts = String(token ?? '').split('.');
  const header = parts.length === 3 && token.length <= LONGEST ? json(parts[0]) : null;
  if (!header) throw bad('it is not a signed token');
  if (!Object.hasOwn(ALGORITHMS, header.alg ?? '')) throw bad(`it is signed in a way that is not accepted (${String(header.alg).slice(0, 20)})`);
  if (header.crit) throw bad('it asks for something ISL does not know');
  return header;
}

/**
 * What a token says, once it is sure who wrote it, for whom, and that it is still good.
 * @param {{keys: object[], issuer: string, audience: string, nonce?: string, now?: number}} expected
 */
export function readToken(token, { keys, issuer, audience, nonce, now = Date.now() }) {
  const header = headerOf(token);
  const [head, body, signature] = token.split('.');
  const jwk = keyFor(header, keys);
  if (!jwk) throw bad('the key it was signed with is not one of the sign-in service');
  const [hash, , options = {}] = ALGORITHMS[header.alg];
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  if (key.asymmetricKeyType === 'rsa' && key.asymmetricKeyDetails.modulusLength < 2048) throw bad('the key it was signed with is too short');
  if (!crypto.verify(hash, Buffer.from(`${head}.${body}`), { key, ...options }, Buffer.from(signature, 'base64url'))) throw bad('its signature is not right');

  const said = json(body);
  if (!said) throw bad('it says nothing');
  const at = now / 1000;
  const audiences = [said.aud].flat();
  if (said.iss !== issuer) throw bad('it was written by somebody else');
  if (!audiences.includes(audience) || (audiences.length > 1 && said.azp !== audience) || (said.azp !== undefined && said.azp !== audience)) throw bad('it was written for somebody else');
  if (!Number.isFinite(said.exp) || said.exp < at - LEEWAY) throw bad('it is no longer good');
  if (Number.isFinite(said.nbf) && said.nbf > at + LEEWAY) throw bad('it is not good yet');
  if (!Number.isFinite(said.iat) || said.iat > at + LEEWAY) throw bad('it comes from the future: check the clock of this computer');
  if (nonce !== undefined && said.nonce !== nonce) throw bad('it answers another request');
  if (typeof said.sub !== 'string' || !said.sub) throw bad('it does not say who it is about');
  return said;
}

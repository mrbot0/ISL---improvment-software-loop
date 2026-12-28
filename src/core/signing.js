import crypto from 'node:crypto';
import { audit, getPlatformSetting, setPlatformSetting } from '../platform/platformDb.js';
import { seal, unseal } from '../platform/secretBox.js';

/**
 * ISL PUTS ITS NAME ON WHAT IT DOES.
 *
 * A fingerprint says that a text did not change; it does not say who wrote it, because whoever changes the text can
 * make another fingerprint. A signature does: only who has the key can make it, and anybody with the public half can
 * check it, without ISL and without asking it. The key (Ed25519) is made here the first time it is needed. The private
 * half is encrypted like the other secrets and never shown; the public ones are all kept, so that what was signed with
 * an old key can still be checked.
 *
 * It is used in three ways: on the attestation of a change (DSSE, the envelope SLSA uses), on an evidence pack, and, if
 * an administrator wants it, on the commits (the SSH signature of git).
 */
const KEY = 'signing.keys';
/** The public half of an Ed25519 key is these twelve bytes and the thirty-two of the key. */
const SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const publicOf = (raw) => crypto.createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(raw, 'base64')]), format: 'der', type: 'spki' });
const idOf = (raw) => crypto.createHash('sha256').update(Buffer.from(raw, 'base64')).digest('hex').slice(0, 16);

const kept = () => getPlatformSetting(KEY, null) || { current: null, past: [], commits: false };

function made() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(SPKI.length).toString('base64');
  return { id: idOf(raw), public: raw, private: seal(privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')), createdAt: Date.now() };
}
const retired = ({ private: _, ...k }) => ({ ...k, retiredAt: Date.now() });

/** A new key from now on. What the old one signed stays good. */
export function changeKey(actor = 'system', why = null) {
  const now = kept();
  const key = made();
  setPlatformSetting(KEY, { ...now, current: key, past: [...(now.current ? [retired(now.current)] : []), ...now.past].slice(0, 100) });
  audit('signing.key_changed', { actor, target: key.id, detail: { before: now.current?.id ?? null, ...(why ? { why } : {}) } });
  return key.id;
}

function mine() {
  let now = kept();
  // Without the key of the encrypted secrets the private half is lost, as when `.data` is moved without it.
  if (!now.current || !unseal(now.current.private)) { changeKey('system', now.current ? 'the key could not be read' : null); now = kept(); }
  return { id: now.current.id, public: now.current.public, private: crypto.createPrivateKey({ key: Buffer.from(unseal(now.current.private), 'base64'), format: 'der', type: 'pkcs8' }) };
}

export const signsCommits = () => kept().commits === true;
export function setSignsCommits(on, actor = 'system') {
  mine();
  setPlatformSetting(KEY, { ...kept(), commits: !!on });
  audit('signing.commits_changed', { actor, detail: { on: !!on } });
  return !!on;
}

/** The line of a public key as SSH, git and GitHub write it. */
const sshLine = (raw) => `ssh-ed25519 ${sshPublic(raw).toString('base64')} ISL`;
export function publicKeys() {
  mine();
  const now = kept();
  return [now.current, ...now.past].map(({ private: _, public: raw, ...k }) => ({
    ...k, current: k.id === now.current.id, ssh: sshLine(raw), pem: publicOf(raw).export({ format: 'pem', type: 'spki' }).trim(),
  }));
}

export function sign(bytes) {
  const k = mine();
  return { keyId: k.id, signature: crypto.sign(null, bytes, k.private).toString('base64') };
}
/** @returns {{ok:boolean, reason?:string, keyId?:string}} whether one of the keys of this ISL signed exactly these bytes */
export function verify(bytes, { keyId, signature } = {}) {
  const now = kept();
  const key = [now.current, ...now.past].find((k) => k && k.id === keyId);
  if (!key) return { ok: false, reason: 'no key of this ISL signed it' };
  let good = false;
  try { good = crypto.verify(null, bytes, publicOf(key.public), Buffer.from(String(signature || ''), 'base64')); } catch { /* not a signature */ }
  return good ? { ok: true, keyId } : { ok: false, reason: 'the signature does not match: the text was changed after it was signed' };
}

/* --------------------------------- DSSE ---------------------------------- */

const IN_TOTO = 'application/vnd.in-toto+json';
/** What is signed: the kind of the text and its length too, so that one cannot be passed off as another. */
const envelopeBytes = (type, body) => Buffer.concat([Buffer.from(`DSSEv1 ${Buffer.byteLength(type)} ${type} ${body.length} `), body]);

export function envelope(statement) {
  const body = Buffer.from(JSON.stringify(statement));
  const { keyId, signature } = sign(envelopeBytes(IN_TOTO, body));
  return { payloadType: IN_TOTO, payload: body.toString('base64'), signatures: [{ keyid: keyId, sig: signature }] };
}
/** @returns {{ok:boolean, reason?:string, keyId?:string, statement?:object}} */
export function openEnvelope(e) {
  const first = Array.isArray(e?.signatures) ? e.signatures[0] : null;
  if (!first || typeof e.payload !== 'string' || typeof e.payloadType !== 'string') return { ok: false, reason: 'this is not an attestation' };
  const body = Buffer.from(e.payload, 'base64');
  const seen = verify(envelopeBytes(e.payloadType, body), { keyId: first.keyid, signature: first.sig });
  if (!seen.ok) return seen;
  try { return { ...seen, statement: JSON.parse(body.toString('utf8')) }; } catch { return { ok: false, reason: 'this is not an attestation' }; }
}

/* ------------------------------ SSH, for git ------------------------------ */

const field = (v) => { const b = Buffer.isBuffer(v) ? v : Buffer.from(v); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]); };
const sshPublic = (raw) => Buffer.concat([field('ssh-ed25519'), field(Buffer.from(raw, 'base64'))]);

/** The signature `ssh-keygen -Y sign -n git` would make. Written here because not every machine has ssh-keygen. */
export function sshSignature(bytes, namespace = 'git') {
  const k = mine();
  const about = [field(namespace), field(''), field('sha512')];
  const sig = crypto.sign(null, Buffer.concat([Buffer.from('SSHSIG'), ...about, field(crypto.createHash('sha512').update(bytes).digest())]), k.private);
  const version = Buffer.from([0, 0, 0, 1]);
  const blob = Buffer.concat([Buffer.from('SSHSIG'), version, field(sshPublic(k.public)), ...about, field(Buffer.concat([field('ssh-ed25519'), field(sig)]))]);
  return `-----BEGIN SSH SIGNATURE-----\n${blob.toString('base64').replace(/.{70}(?=.)/g, '$&\n')}\n-----END SSH SIGNATURE-----`;
}

/** A commit with its signature in it: the last of its headers, before the empty line that opens the message. */
export function signedCommit(commit) {
  const end = commit.indexOf('\n\n');
  if (end < 0 || commit.subarray(0, end).includes('\ngpgsig')) return null; // not a commit, or signed already by who has another key
  const tree = /^tree ([0-9a-f]+)\n/.exec(commit.subarray(0, 80).toString('latin1'))?.[1];
  const header = tree?.length === 64 ? 'gpgsig-sha256' : 'gpgsig';
  return Buffer.concat([commit.subarray(0, end + 1), Buffer.from(`${header} ${sshSignature(commit).replace(/\n/g, '\n ')}\n`), commit.subarray(end + 1)]);
}

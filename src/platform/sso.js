import crypto from 'node:crypto';
import net from 'node:net';
import { request } from '../core/outbound.js';
import { followTheDirectory, groupsCalled } from './groups.js';
import { BadToken, headerOf, keyFor, readToken } from './jwt.js';
import { audit, getPlatformSetting, pdb, setPlatformSetting } from './platformDb.js';
import { isLost, openSecret, referenceIn, seal, unseal } from './secretBox.js';
import { createUser, destroyUserSessions, getUser, getUserByEmail, letIn } from './users.js';

/**
 * SIGNING IN WITH THE ACCOUNT OF THE COMPANY (OpenID Connect: Entra ID, Google, Okta, Keycloak and the others that speak it).
 *
 * ISL sends the browser to the service of the company, and gets back a code that is good once and only together with what
 * this browser keeps (state, PKCE). With it ISL asks the service, directly, who that is. The answer is signed, and nothing
 * in it is believed before the signature, the author, the addressee and the hour are right (`jwt.js`).
 *
 * Who somebody is there is the pair issuer + subject. The email only serves the first time, to find the account they
 * already have here, and only when the service says it checked it, or an administrator said that it always does. That is
 * enough for everybody but an administrator: who can have an address changed over there must not find ISL open. They tie
 * the two accounts themselves, from inside (`tie`).
 *
 * SAML is not here: checking a signature over XML by hand is how such sign-ins get broken.
 */
const KEY = 'security.sso';
const NONE = Object.freeze({
  on: false, name: '', issuer: '', clientId: '', secret: null, address: '', scopes: '', domains: [],
  trustEmail: false, create: 'no', groupsClaim: '', asksSecondFactor: false, only: false,
});
const CALLBACK = '/api/auth/sso/callback';
const ASKED_LASTS = 10 * 60_000;
const HALF_LASTS = 5 * 60_000;
const CLOCKS = 120; // seconds two clocks may be apart
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const settings = () => ({ ...NONE, ...getPlatformSetting(KEY, {}) });
/** What everybody may know before they sign in. */
export const ssoOffer = () => { const s = settings(); return s.on ? { name: s.name, only: s.only } : null; };
export const passwordsAreForAdministrators = () => { const s = settings(); return s.on && s.only; };
export const ssoSettings = () => { const { secret, ...rest } = settings(); return { ...rest, hasSecret: !!secret, secretInVault: referenceIn(secret), callback: rest.address ? rest.address + CALLBACK : null }; };

/* --------------------------------- setting it up ------------------------------- */

const local = (host) => { const h = host.replace(/^\[|\]$/g, ''); return h === 'localhost' || h === '::1' || (net.isIPv4(h) && h.startsWith('127.')); };
/** Everything about a sign-in travels encrypted. Only this same computer is excused. */
function safeUrl(text, what) {
  let url;
  try { url = new URL(String(text ?? '').trim()); } catch { throw fail(`${what}: this is not an address`); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local(url.hostname))) throw fail(`${what}: the address must start with https`);
  if (url.username || url.password) throw fail(`${what}: this is not an address`);
  return url;
}
const line = (v, most = 300) => String(v ?? '').trim().slice(0, most);
const DOMAIN = /^(?=.{3,253}$)[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)+$/;

/** Kept only if the service answers as it should: a mistake found now is not found by the first who tries to get in. */
export async function setSso(patch = {}, actor = 'system') {
  const was = settings();
  const next = { ...was };
  for (const k of ['name', 'clientId', 'scopes', 'groupsClaim']) if (patch[k] !== undefined) next[k] = line(patch[k]);
  for (const k of ['on', 'trustEmail', 'asksSecondFactor', 'only']) if (patch[k] !== undefined) next[k] = patch[k] === true;
  if (patch.issuer !== undefined) { next.issuer = line(patch.issuer); if (next.issuer) safeUrl(next.issuer, 'Sign-in service'); }
  if (patch.address !== undefined) next.address = line(patch.address) ? safeUrl(patch.address, 'Address of ISL').origin : '';
  if (patch.create !== undefined) {
    if (!['no', 'user', 'viewer'].includes(patch.create)) throw fail('Say what the new accounts are: nobody, user or viewer');
    next.create = patch.create;
  }
  if (patch.domains !== undefined) {
    next.domains = [...new Set((Array.isArray(patch.domains) ? patch.domains : []).map((d) => line(d).toLowerCase().replace(/^@/, '')).filter(Boolean))].slice(0, 50);
    const bad = next.domains.find((d) => !DOMAIN.test(d));
    if (bad) throw fail(`This is not a domain: ${bad}`);
  }
  // The secret would be sent to whoever is at the new address.
  if (patch.secret) next.secret = seal(line(patch.secret, 2000));
  else if (next.issuer !== was.issuer) next.secret = null;
  if (next.on) {
    if (!next.name) next.name = new URL(safeUrl(next.issuer, 'Sign-in service')).hostname;
    if (!next.clientId || !next.address) throw fail('The sign-in needs the address of the service, the client ID and the address of ISL.');
    if (!next.secret) throw fail('Write the client secret again: the service is not the one it was given for.');
    if (next.create !== 'no' && !next.domains.length) throw fail('Write the domains of the company: otherwise whoever has an account at that service would get in.');
    await about(next.issuer, { again: true });
  }
  if (!next.on) next.only = false;
  setPlatformSetting(KEY, next);
  const { secret, ...shown } = next;
  audit('security.sso', { actor, detail: { ...shown, secret: secret === was.secret ? 'as before' : 'new' } });
  return ssoSettings();
}

/* ------------------------------- asking the service ---------------------------- */

const known = new Map(); // issuer → { at, doc, keysAt, keys }
const HOUR = 3_600_000;

async function read(url) {
  let res;
  try { res = await request('GET', url, { headers: { accept: 'application/json' }, ours: true, timeoutMs: 10_000, maxBytes: 500_000 }); } catch (e) { throw fail(`The sign-in service does not answer: ${e.message}`, 502); }
  try { if (res.status === 200) return JSON.parse(res.text); } catch { /* said below */ }
  throw fail(`The sign-in service gave an answer that is not the one of OpenID Connect (${res.status}): check its address`, 502);
}

/** What the service says of itself: where to send people, where to ask, and with which keys it signs. */
async function about(issuer, { again = false } = {}) {
  const have = known.get(issuer);
  if (have && !again && Date.now() - have.at < HOUR) return have;
  const doc = await read(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`);
  if (String(doc?.issuer).replace(/\/$/, '') !== issuer.replace(/\/$/, '')) throw fail(`The sign-in service says it is another one: ${String(doc?.issuer).slice(0, 200)}`);
  for (const k of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) safeUrl(doc[k], 'Sign-in service');
  const it = { at: Date.now(), doc, keysAt: Date.now(), keys: await keysFrom(doc) };
  known.set(issuer, it);
  return it;
}
async function keysFrom(doc) {
  const { keys } = await read(doc.jwks_uri);
  if (!Array.isArray(keys) || !keys.length) throw fail('The sign-in service shows no key: what it signs could not be checked', 502);
  return keys;
}
/** The service changes its keys now and then. One that is not known is asked for again, once a minute at most. */
async function keysFor(it, header) {
  if (!keyFor(header, it.keys) && Date.now() - it.keysAt > 60_000) { it.keysAt = Date.now(); it.keys = await keysFrom(it.doc); }
  return it.keys;
}
export const forgetTheService = () => known.clear();

/* ------------------------------------ going there ------------------------------ */

const random = () => crypto.randomBytes(32).toString('base64url');
const FOR = 'on the way to the company'; // a secret that is kept somewhere is not one of these, though the same key closes both
const box = (what) => seal(JSON.stringify({ ...what, at: Date.now() }), FOR);
function unbox(text, lasts) {
  let it = null;
  try { it = JSON.parse(unseal(text, FOR)); } catch { /* not ours, or another key */ }
  return it && Date.now() - it.at < lasts ? it : null;
}

/**
 * @param {{again?: string|null, tie?: string|null}} options  the id of who is signed in. `again`: they have to show it is still them;
 *   `tie`: they want to get in with the account they show there, from now on
 * @returns {Promise<{location: string, kept: string}>}  where to send the browser, and what it has to keep meanwhile
 */
export async function goThere({ again = null, tie = null } = {}) {
  const s = settings();
  if (!s.on) throw fail('Signing in with the account of the company is not on', 404);
  const { doc } = await about(s.issuer);
  const [state, nonce, verifier] = [random(), random(), random()];
  const url = new URL(doc.authorization_endpoint);
  const scope = [...new Set(['openid', 'email', 'profile', ...s.scopes.split(/[\s,]+/).filter(Boolean)])].join(' ');
  for (const [k, v] of Object.entries({
    response_type: 'code', client_id: s.clientId, redirect_uri: s.address + CALLBACK, scope, state, nonce,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    ...(again || tie ? { prompt: 'login', max_age: '0' } : {}),
  })) url.searchParams.set(k, v);
  return { location: url.href, kept: box({ state, nonce, verifier, again, tie, issuer: s.issuer }) };
}
/** The browser keeps what it needs under the address the service sends it back to: it has to leave from there. */
export const startsFrom = () => settings().address;

/* ----------------------------------- coming back ------------------------------- */

/** Some services want the secret in the header, some in the form: the first is what the standard says when nothing is. */
async function exchange(doc, s, code, verifier) {
  if (isLost(s.secret)) throw fail('The client secret cannot be read on this computer: write it again', 500);
  const secret = openSecret(s.secret);
  const form = { grant_type: 'authorization_code', code, redirect_uri: s.address + CALLBACK, code_verifier: verifier };
  const ways = doc.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
  const send = (inForm) => request('POST', doc.token_endpoint, {
    ours: true, timeoutMs: 10_000, maxBytes: 500_000,
    headers: {
      accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded',
      ...(inForm ? {} : { authorization: `Basic ${Buffer.from(`${encodeURIComponent(s.clientId)}:${encodeURIComponent(secret)}`).toString('base64')}` }),
    },
    body: new URLSearchParams(inForm ? { ...form, client_id: s.clientId, client_secret: secret } : form).toString(),
  });
  const answer = (res) => { try { return JSON.parse(res.text) ?? {}; } catch { return {}; } };
  const onlyForm = ways.includes('client_secret_post') && !ways.includes('client_secret_basic');
  let said = answer(await send(onlyForm));
  if (!said.id_token && said.error === 'invalid_client' && !onlyForm && ways.includes('client_secret_post')) said = answer(await send(true));
  if (!said.id_token) throw fail(`The sign-in service did not say who it is: ${line(said.error_description || said.error || 'no id_token', 200)}`, 502);
  return said.id_token;
}

const domainOf = (email) => email.slice(email.lastIndexOf('@') + 1);
const linkedTo = (issuer, subject) => pdb.prepare('SELECT user_id FROM company_identities WHERE issuer = ? AND subject = ?').get(issuer, subject)?.user_id;
export const identitiesOf = (userId) => pdb.prepare('SELECT issuer, linked_at AS linkedAt FROM company_identities WHERE user_id = ?').all(userId);
/**
 * The next time they sign in with the company, the account is looked for again by its email. Whoever was in is out, keys
 * included: an account is untied when the wrong person is tied to it.
 * @param {{keepToken?: string}} options  the session that asked, when somebody unties their own account
 */
export function forgetIdentities(userId, actor, { keepToken = null } = {}) {
  const { changes } = pdb.prepare('DELETE FROM company_identities WHERE user_id = ?').run(userId);
  if (changes) {
    destroyUserSessions(userId, { keepToken });
    audit('user.sso_unlinked', { actor, target: getUser(userId)?.email });
  }
  return { removed: Number(changes) };
}

const hasOneThere = (userId, issuer) => identitiesOf(userId).some((i) => i.issuer === issuer);
export const isTied = (userId) => hasOneThere(userId, settings().issuer);
function tieTo(user, said, actor) {
  pdb.prepare('INSERT INTO company_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)').run(said.iss, said.sub, user.id, Date.now());
  audit('user.sso_linked', { actor, target: user.email, detail: { issuer: said.iss } });
}

/** The account of whoever the token is about, or the word that says why there is none. Nothing is written about one that was here already. */
function accountFor(said, s) {
  const mine = linkedTo(said.iss, said.sub);
  // Entra gives the address a person signs in with, and says of none whether it was checked: that is what `trustEmail` is for.
  const given = said.email ?? (s.trustEmail ? said.preferred_username : null);
  const email = typeof given === 'string' ? given.trim().toLowerCase() : '';
  if (mine) return { user: getUser(mine), email };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { no: 'no-email', email };
  if (!s.trustEmail && said.email_verified !== true && said.email_verified !== 'true') return { no: 'email-not-checked', email };
  if (s.domains.length && !s.domains.includes(domainOf(email))) return { no: 'other-domain', email };
  let user = getUserByEmail(email);
  if (user?.status === 'disabled') return { no: 'suspended', email };
  // The address belongs to somebody else over there now, or the account was made again.
  if (user && hasOneThere(user.id, said.iss)) return { no: 'other-person', email };
  if (user?.role === 'admin') return { no: 'administrator', email };
  if (!user && s.create === 'no') return { no: 'no-account', email };
  user ??= createUser({ email, name: line(said.name, 120), role: s.create, status: 'active', source: 'sso', createdBy: 'company sign-in' });
  return { user, email };
}

/**
 * They are in: only now is the account theirs. Before the code of the second factor, whoever got an address of the company
 * could tie it to themselves, and keep out for good the person it belongs to.
 * @param {{iss: string, sub: string, groups: string[]|null}} said
 * @returns {object|null}  the account, or null when it became somebody else's while they looked for the phone
 */
function enter(user, said) {
  const whose = linkedTo(said.iss, said.sub);
  if (whose ? whose !== user.id : hasOneThere(user.id, said.iss)) return null;
  if (!whose) tieTo(user, said, user.email);
  if (said.groups) followTheDirectory(user.id, said.groups);
  return letIn(user.id);
}

/**
 * The browser is back from the service.
 * @param {string|null} here  the id of who is signed in in this browser, if anybody
 * @returns {Promise<{no: string}|{tied: true}|{user: object, again: boolean, provedAt: number, half?: string}>}  `no`: a word the page has a
 *   sentence for. `half`: they are not in yet, their account here also wants a code; it is what the browser keeps while they look for the phone
 */
export async function comeBack(query, kept, here = null) {
  const s = settings();
  const asked = unbox(kept, ASKED_LASTS);
  if (!s.on || !asked || asked.issuer !== s.issuer || typeof query.state !== 'string' || query.state !== asked.state) return { no: 'start-again' };
  const refuse = (no, detail = {}) => { audit('user.sso_refused', { actor: detail.email || 'somebody', detail: { why: no, ...detail } }); return { no }; };
  if (query.error || typeof query.code !== 'string') return refuse('refused-there', { said: line(query.error_description || query.error, 200) });

  let said;
  try {
    const it = await about(s.issuer);
    if (query.iss !== undefined && query.iss !== it.doc.issuer) return refuse('not-believed', { said: 'the answer comes from another service' });
    const token = await exchange(it.doc, s, query.code, asked.verifier);
    said = readToken(token, { keys: await keysFor(it, headerOf(token)), issuer: it.doc.issuer, audience: s.clientId, nonce: asked.nonce });
  } catch (e) {
    return refuse(e instanceof BadToken ? 'not-believed' : 'no-answer', { said: line(e.message, 300) });
  }
  // When they typed their password there. Without it, nothing says that it was not last week.
  const provedAt = Number.isFinite(said.auth_time) ? said.auth_time * 1000 : 0;
  if (asked.again) {
    if (linkedTo(said.iss, said.sub) !== asked.again) return refuse('not-you', { email: getUser(asked.again)?.email });
    if (provedAt < asked.at - CLOCKS * 1000) return refuse('no-fresh-proof', { email: getUser(asked.again)?.email });
    return { user: getUser(asked.again), again: true, provedAt: Math.min(provedAt, Date.now()) };
  }
  if (asked.tie) {
    const mine = asked.tie === here ? getUser(here) : null;
    if (!mine) return refuse('start-again');
    const whose = linkedTo(said.iss, said.sub);
    if (whose !== mine.id) {
      if (whose || hasOneThere(mine.id, said.iss)) return refuse('other-person', { email: mine.email });
      tieTo(mine, said, mine.email);
    }
    return { tied: true };
  }
  const { user, no, email } = accountFor(said, s);
  if (no) return refuse(no, { email });
  if (!user || user.status === 'disabled') return refuse('suspended', { email });
  // A service that has too many groups to say sends the address where to ask instead: that counts as none, or somebody
  // would keep what a group they left gave them.
  if (s.groupsClaim && said._claim_names?.[s.groupsClaim]) audit('user.sso_groups_missing', { actor: user.email, target: user.email });
  const theirs = { iss: said.iss, sub: said.sub, groups: s.groupsClaim ? groupsCalled(said[s.groupsClaim]) : null };
  const at = Math.min(provedAt, Date.now());
  if (user.secondFactor && !s.asksSecondFactor) return { user, again: false, provedAt: at, half: box({ half: user.id, ...theirs }) };
  return { user: enter(user, theirs), again: false, provedAt: at };
}

export function whoIsHalfWay(kept) {
  const it = unbox(kept, HALF_LASTS);
  const user = it?.half ? getUser(it.half) : null;
  return user && user.status !== 'disabled' && settings().on ? user : null;
}
/** The code was right. */
export const comeInAtLast = (kept) => { const user = whoIsHalfWay(kept); return user && enter(user, unbox(kept, HALF_LASTS)); };

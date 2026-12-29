import crypto from 'node:crypto';
import { limited } from './keys.js';
import { audit } from './platformDb.js';
import { hasToEnrol } from './secondFactor.js';
import { createSession, destroySession, resolveSession } from './users.js';

/**
 * THE EDITOR OF A PERSON.
 *
 * A key is for a program that works alone, and never approves anything. An editor has somebody in front of it, so it is
 * a place where that person is signed in, like a browser: it ends when theirs do, and it is in the list of the places
 * they can sign out of. It opens three doors and no other: reading, deciding on a change, and asking for one.
 *
 * It is connected from the browser, by who is signed in there. The editor keeps a word to itself and sends only its
 * fingerprint; the browser brings back a code to an address of the same computer; the code is good once, for two
 * minutes, and only together with that word (RFC 8252, RFC 7636). A code that somebody else reads opens nothing.
 */
const PREFIX = 'isle_';
const CODE_LASTS = 2 * 60_000;
const MOST = 200; // codes waiting at the same time
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const print = (s, as = 'hex') => crypto.createHash('sha256').update(String(s ?? '')).digest(as);
const given = new Map(); // fingerprint of the code → what it is for

/** What the list of the open sessions says it is. */
const placeOf = (name) => `Visual Studio Code · ${String(name ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60) || 'editor'}`;

/** Somebody signed in says yes. @returns {{code: string}} what their browser takes to the editor */
export function allowEditor(user, session, { challenge, name } = {}, now = Date.now()) {
  if (!session) throw bad('a key cannot do this: sign in', 403);
  if (!/^[\w-]{43}$/.test(String(challenge ?? ''))) throw bad('This is not the request of an editor. Start again from there.');
  for (const [k, g] of given) if (g.until < now) given.delete(k);
  if (given.size >= MOST) throw bad('Too many editors are being connected at the same time. Try again in a moment.', 429);
  const code = crypto.randomBytes(32).toString('base64url');
  given.set(print(code), { session, challenge, place: placeOf(name), company: user.via === 'sso', until: now + CODE_LASTS });
  return { code };
}

/** The editor turns the code into its own way in. One try: a wrong one ends it. */
export function connectEditor({ code, verifier } = {}, { ip = null } = {}, now = Date.now()) {
  const key = print(code);
  const g = given.get(key);
  given.delete(key);
  // Who said yes is asked again now: signed out or suspended meanwhile, they do not leave an editor behind.
  const user = g && g.until >= now && print(verifier, 'base64url') === g.challenge ? resolveSession(g.session) : null;
  if (!user || held(user)) throw bad('The connection was not finished in time. Start again from the editor.', 403);
  const token = createSession(user.id, { ip, agent: g.place, via: g.company ? 'editor-sso' : 'editor' });
  audit('editor.connected', { actor: user.email, target: g.place });
  return { token: PREFIX + token, user: { name: user.name, email: user.email } };
}

/** They have to do something first, and the page is where it is done. */
const held = (user) => hasToEnrol(user) || user.passwordOld;
const tokenIn = (header) => /^Bearer isle_([0-9a-f]{64})$/i.exec(String(header || '').trim())?.[1] ?? null;

/** The person behind `Authorization: Bearer isle_…`, with only what an editor may do. */
export function resolveEditor(header) {
  const token = tokenIn(header);
  const user = token && resolveSession(token, { editor: true });
  if (!user || held(user)) return null;
  return limited(user, { name: 'editor', scope: 'editor', projectId: null });
}

export function leaveEditor(header) {
  const token = tokenIn(header);
  const user = token && resolveSession(token, { editor: true });
  if (!user) return;
  destroySession(token);
  audit('editor.left', { actor: user.email });
}

import { resolveEditor } from './editors.js';
import { resolveKey } from './keys.js';
import { hasRight, rightsOf } from './rights.js';
import { resolveSession } from './users.js';

const SESSION_COOKIE = 'isl_session';
/** Over https: a browser takes a name that begins like this only from this very address, never from a neighbour of the same domain. */
const SAFE_COOKIE = `__Host-${SESSION_COOKIE}`;
export const SESSION_COOKIES = [SESSION_COOKIE, SAFE_COOKIE];
/** Over https the plain name could be anybody's of the domain, and would sign a person in as somebody else. */
const tokenIn = (header, { secure = false } = {}) => { const c = parseCookies(header); return c[SAFE_COOKIE] || (secure ? null : c[SESSION_COOKIE]) || null; };

/** Without the spaces a browser leaves out, and only those: with one more, a name it took for another becomes ours. */
const bare = (s) => s.replace(/^[ \t]+|[ \t]+$/g, '');

/** Parse a Cookie header into a plain object (no external dependency). */
export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = bare(part.slice(0, i));
    const v = bare(part.slice(i + 1));
    if (!k) continue;
    // Any other program on localhost shares its cookies with this one. One that is not written like ours is
    // not a session, and it must not stop the request.
    try { out[k] = decodeURIComponent(v); } catch { /* somebody else's */ }
  }
  return out;
}

/** @param {{secure?:boolean}} options  over https the cookie is never sent on a connection anybody can read */
export function setSessionCookie(res, token, maxAgeMs, { secure = false } = {}) {
  const attrs = [
    `${secure ? SAFE_COOKIE : SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    ...(secure ? ['Secure'] : []),
  ];
  res.append('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', SESSION_COOKIES.map((name) => `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${name === SAFE_COOKIE ? '; Secure' : ''}`));
}

/** Attach req.user (or null) from the session cookie, or from a key or an editor: then `req.key` says what it may do. Never blocks. */
export function attachUser(req, _res, next) {
  const token = tokenIn(req.headers.cookie, { secure: req.secure });
  req.sessionToken = token;
  req.user = token ? resolveSession(token) : null;
  const byKey = req.user ? null : resolveKey(req.headers.authorization, { ip: req.ip }) ?? resolveEditor(req.headers.authorization);
  req.key = byKey?.key ?? null;
  if (byKey) req.user = byKey.user;
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  if (req.key) return res.status(403).json({ error: 'a key cannot do this: sign in' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required' });
  next();
}

/** For what an administrator may leave to somebody else: see `rights.js`. `any` is for who has at least one. */
export const requireRight = (right) => function mayDo(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  if (req.key) return res.status(403).json({ error: 'a key cannot do this: sign in' });
  if (right === 'any' ? !rightsOf(req.user).length : !hasRight(req.user, right)) return res.status(403).json({ error: 'You have not been given the right to do this. An administrator can give it.', right });
  return next();
};

/** Resolve the user behind a raw Cookie header — used to gate the WebSocket. */
export function userFromCookieHeader(header, { secure = false } = {}) {
  const token = tokenIn(header, { secure });
  return token ? resolveSession(token) : null;
}

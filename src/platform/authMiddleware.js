import { resolveKey } from './keys.js';
import { hasRight, rightsOf } from './rights.js';
import { resolveSession } from './users.js';

export const SESSION_COOKIE = 'isl_session';

/** Parse a Cookie header into a plain object (no external dependency). */
export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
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
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    ...(secure ? ['Secure'] : []),
  ];
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

/** Attach req.user (or null) from the session cookie, or from a key: then `req.key` says what it may do. Never blocks. */
export function attachUser(req, _res, next) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  req.sessionToken = token || null;
  req.user = token ? resolveSession(token) : null;
  const byKey = req.user ? null : resolveKey(req.headers.authorization, { ip: req.ip });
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
export function userFromCookieHeader(header) {
  const token = parseCookies(header)[SESSION_COOKIE];
  return token ? resolveSession(token) : null;
}

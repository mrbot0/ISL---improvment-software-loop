import { ACTIVE_PROJECT_ID, authCfg } from '../../config.js';
import { audit } from '../platformDb.js';
import { rightsOf } from '../rights.js';
import { KEY_SCOPES, listKeys, makeKey, removeKey } from '../keys.js';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../authMiddleware.js';
import {
  hasToEnrol, renewRecoveryCodes, secondFactorOf, startSecondFactor, turnOffSecondFactor, turnOnSecondFactor,
} from '../secondFactor.js';
import { authenticate, changePassword, confirmBoth, confirmPassword } from '../signIn.js';
import { createSession, destroySession, endSession, listSessions, proveSession } from '../users.js';

/** What somebody is told about themselves. `mustEnrol`: nothing else works until the second factor is on. */
const asSelf = (user) => ({ ...user, rights: rightsOf(user), mustEnrol: hasToEnrol(user) });

/** Signing in and out, and what everybody does for their own account: password, second factor, keys, open sessions. */
export function mountAuthRoutes(app, { wrap }) {
  app.post('/api/auth/login', wrap(async (req, res) => {
    const { email, password, code, inviteCode } = req.body ?? {};
    const result = await authenticate(email, password, { code, inviteCode, ip: req.ip });
    if (!result.ok) {
      if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
      return res.status(result.status).json({ error: result.error, ...(result.needsCode ? { needsCode: true } : {}) });
    }
    const token = createSession(result.user.id, { ip: req.ip, agent: req.headers['user-agent'] || null });
    setSessionCookie(res, token, authCfg.sessionTtlMs, { secure: req.secure });
    return res.json({ user: asSelf(result.user), claimed: !!result.claimed });
  }));

  app.post('/api/auth/logout', wrap((req, res) => {
    destroySession(req.sessionToken);
    clearSessionCookie(res);
    res.json({ ok: true });
  }));

  app.get('/api/auth/me', wrap((req, res) => (
    req.user ? res.json({ user: asSelf(req.user) }) : res.status(401).json({ error: 'Not authenticated' })
  )));

  app.post('/api/auth/password', requireAuth, wrap(async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    res.json(await changePassword(req.user.id, currentPassword, newPassword, { keepToken: req.sessionToken }));
  }));

  // The password again, for this session: what weighs asks for it when it was typed too long ago (`accessPolicy.js`).
  app.post('/api/auth/confirm', requireAuth, wrap(async (req, res) => {
    if (!req.sessionToken) return res.status(403).json({ error: 'a key cannot do this: sign in' });
    await confirmPassword(req.user.id, req.body?.password);
    proveSession(req.sessionToken);
    return res.json({ ok: true });
  }));

  /* ------------------------ where one is signed in ------------------------- */

  const mySessions = (req) => ({ sessions: listSessions({ userId: req.user.id, current: req.sessionToken }) });
  app.get('/api/auth/sessions', requireAuth, wrap((req, res) => res.json(mySessions(req))));
  app.delete('/api/auth/sessions/:id', requireAuth, wrap((req, res) => {
    endSession(req.user.id, req.params.id);
    audit('user.session_ended', { actor: req.user.email, target: req.user.email });
    res.json(mySessions(req));
  }));

  /* ---------------------------- keys for scripts --------------------------- */

  app.get('/api/auth/keys', requireAuth, wrap((req, res) => res.json({ keys: listKeys(req.user.id), scopes: Object.keys(KEY_SCOPES) })));
  // The password again: a page left open must not be enough to leave with a key that lasts a year.
  app.post('/api/auth/keys', requireAuth, wrap(async (req, res) => {
    const { password, name, scope, days, onlyThisProject } = req.body ?? {};
    await confirmPassword(req.user.id, password);
    res.json(makeKey(req.user, { name, scope, days, projectId: onlyThisProject ? ACTIVE_PROJECT_ID : null }));
  }));
  app.delete('/api/auth/keys/:id', requireAuth, wrap((req, res) => res.json(removeKey(req.user, req.params.id))));

  /* ----------------------------- second factor ----------------------------- */

  app.get('/api/auth/second-factor', requireAuth, wrap((req, res) => res.json(secondFactorOf(req.user.id))));

  // The password again: a page left open must not be enough to put somebody else's phone on the account.
  app.post('/api/auth/second-factor/start', requireAuth, wrap(async (req, res) => {
    if (!hasToEnrol(req.user)) await confirmPassword(req.user.id, req.body?.password);
    res.json(startSecondFactor(req.user.id));
  }));
  app.post('/api/auth/second-factor/on', requireAuth, wrap((req, res) => res.json({ codes: turnOnSecondFactor(req.user.id, req.body?.code) })));
  app.post('/api/auth/second-factor/codes', requireAuth, wrap(async (req, res) => {
    if (!req.user.secondFactor) return res.status(409).json({ error: 'The second factor is not on' });
    await confirmBoth(req.user.id, req.body?.password, req.body?.code);
    return res.json({ codes: renewRecoveryCodes(req.user.id) });
  }));
  app.post('/api/auth/second-factor/off', requireAuth, wrap(async (req, res) => {
    await confirmBoth(req.user.id, req.body?.password, req.body?.code);
    turnOffSecondFactor(req.user.id, req.user.email);
    return res.json(secondFactorOf(req.user.id));
  }));
}

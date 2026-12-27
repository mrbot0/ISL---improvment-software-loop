import { ACTIVE_PROJECT_ID, authCfg } from '../../config.js';
import { audit } from '../platformDb.js';
import { KEY_SCOPES, listKeys, makeKey, removeKey } from '../keys.js';
import { clearSessionCookie, requireAdmin, requireAuth, setSessionCookie } from '../authMiddleware.js';
import {
  hasToEnrol, renewRecoveryCodes, secondFactorOf, setWhoNeedsIt, startSecondFactor, turnOffSecondFactor, turnOnSecondFactor, whoNeedsIt,
} from '../secondFactor.js';
import { authenticate, changePassword, confirmBoth, confirmPassword } from '../signIn.js';
import { createSession, destroySession, destroyUserSessions, getUser, renewInvite } from '../users.js';

/** What somebody is told about themselves. `mustEnrol`: nothing else works until the second factor is on. */
const asSelf = (user) => ({ ...user, mustEnrol: hasToEnrol(user) });

/** Signing in and out, one's own password and second factor, and what an administrator does for an account. */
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

  /* ------------------------------ administrator ---------------------------- */

  app.get('/api/admin/security', requireAdmin, wrap((_req, res) => res.json({ secondFactor: whoNeedsIt() })));
  app.put('/api/admin/security', requireAdmin, wrap((req, res) => res.json({ secondFactor: setWhoNeedsIt(req.body?.secondFactor, req.user.email) })));

  app.post('/api/admin/users/:id/invite', requireAdmin, wrap((req, res) => res.json(renewInvite(req.params.id, req.user.email))));

  // For a phone that was lost together with its codes. Whoever holds the old sessions is signed out too.
  app.delete('/api/admin/users/:id/second-factor', requireAdmin, wrap((req, res) => {
    const target = getUser(req.params.id);
    if (!target) return res.status(404).json({ error: 'Unknown user' });
    if (target.id === req.user.id) return res.status(400).json({ error: 'Turn off your own second factor from your account, with a code' });
    turnOffSecondFactor(target.id, req.user.email);
    destroyUserSessions(target.id);
    return res.json(getUser(target.id));
  }));

  app.post('/api/admin/users/:id/revoke-sessions', requireAdmin, wrap((req, res) => {
    const target = getUser(req.params.id);
    if (!target) return res.status(404).json({ error: 'Unknown user' });
    destroyUserSessions(req.params.id);
    audit('user.sessions_ended', { actor: req.user.email, target: target.email });
    return res.json({ ok: true });
  }));
}

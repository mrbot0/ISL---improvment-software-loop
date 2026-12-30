import { ACTIVE_PROJECT_ID, authCfg } from '../../config.js';
import { audit } from '../platformDb.js';
import { rightsOf } from '../rights.js';
import { KEY_SCOPES, listKeys, makeKey, removeKey } from '../keys.js';
import { allowEditor, connectEditor, leaveEditor } from '../editors.js';
import { clearSessionCookie, requireAuth, setSessionCookie } from '../authMiddleware.js';
import {
  hasToEnrol, renewRecoveryCodes, secondFactorOf, startSecondFactor, turnOffSecondFactor, turnOnSecondFactor,
} from '../secondFactor.js';
import { authenticate, changePassword, confirmBoth, confirmCode, confirmOwner, confirmPassword } from '../signIn.js';
import { ssoOffer } from '../sso.js';
import { createSession, destroySession, endSession, listSessions, proveSession, provedLately, sessionLeft } from '../users.js';

/** What somebody is told about themselves. `mustEnrol`, `mustChangePassword`: nothing else works until it is done. */
const asSelf = (user) => ({ ...user, asRole: user.asRole ?? null, rights: rightsOf(user), mustEnrol: hasToEnrol(user), mustChangePassword: !!user.passwordOld, company: user.via === 'sso' ? ssoOffer()?.name ?? null : null });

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
    // The same person going on from the same page: the session that was about to end is of no more use.
    if (req.user?.id === result.user.id) destroySession(req.sessionToken);
    return res.json({ user: asSelf(result.user), claimed: !!result.claimed, endsIn: sessionLeft(token) });
  }));

  app.post('/api/auth/logout', wrap((req, res) => {
    destroySession(req.sessionToken);
    leaveEditor(req.headers.authorization);
    clearSessionCookie(res);
    res.json({ ok: true });
  }));

  app.get('/api/auth/me', wrap((req, res) => (
    req.user ? res.json({ user: asSelf(req.user), endsIn: sessionLeft(req.sessionToken) }) : res.status(401).json({ error: 'Not authenticated' })
  )));

  app.post('/api/auth/password', requireAuth, wrap(async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    res.json(await changePassword(req.user.id, currentPassword, newPassword, { keepToken: req.sessionToken }));
  }));

  // The password again, for this session: what weighs asks for it when it was typed too long ago (`accessPolicy.js`).
  // Who came in through the company has none: they sign in there again (`/api/auth/sso/start?again=1`), or use a code of their second factor.
  app.post('/api/auth/confirm', requireAuth, wrap(async (req, res) => {
    if (!req.sessionToken) return res.status(403).json({ error: 'a key cannot do this: sign in' });
    if (req.user.via === 'sso' && req.user.secondFactor && req.body?.code) confirmCode(req.user.id, req.body.code);
    else await confirmPassword(req.user.id, req.body?.password);
    proveSession(req.sessionToken);
    return res.json({ ok: true });
  }));
  // The page that waits for them to come back from there asks here.
  app.get('/api/auth/proof', requireAuth, wrap((req, res) => res.json({ fresh: provedLately(req.sessionToken) })));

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
    await confirmOwner(req.user, req.sessionToken, password);
    res.json(makeKey(req.user, { name, scope, days, projectId: onlyThisProject ? ACTIVE_PROJECT_ID : null }));
  }));
  app.delete('/api/auth/keys/:id', requireAuth, wrap((req, res) => res.json(removeKey(req.user, req.params.id))));

  /* ------------------------------- an editor ------------------------------- */

  // From the browser, by who is signed in: the code that connects the editor that asked.
  app.post('/api/auth/editor', requireAuth, wrap((req, res) => res.json(allowEditor(req.user, req.key ? null : req.sessionToken, req.body ?? {}))));
  // From the editor, with that code. It is the only thing it can do before it is connected.
  app.post('/api/auth/editor/token', wrap((req, res) => res.json(connectEditor(req.body ?? {}, { ip: req.ip }))));

  /* ----------------------------- second factor ----------------------------- */

  app.get('/api/auth/second-factor', requireAuth, wrap((req, res) => res.json(secondFactorOf(req.user.id))));

  // The password again: a page left open must not be enough to put somebody else's phone on the account.
  app.post('/api/auth/second-factor/start', requireAuth, wrap(async (req, res) => {
    if (!hasToEnrol(req.user)) await confirmOwner(req.user, req.sessionToken, req.body?.password, { orJustOpened: true });
    res.json(startSecondFactor(req.user.id));
  }));
  app.post('/api/auth/second-factor/on', requireAuth, wrap((req, res) => res.json({ codes: turnOnSecondFactor(req.user.id, req.body?.code) })));
  app.post('/api/auth/second-factor/codes', requireAuth, wrap(async (req, res) => {
    if (!req.user.secondFactor) return res.status(409).json({ error: 'The second factor is not on' });
    await confirmBoth(req.user, req.sessionToken, req.body?.password, req.body?.code);
    return res.json({ codes: renewRecoveryCodes(req.user.id) });
  }));
  app.post('/api/auth/second-factor/off', requireAuth, wrap(async (req, res) => {
    await confirmBoth(req.user, req.sessionToken, req.body?.password, req.body?.code);
    turnOffSecondFactor(req.user.id, req.user.email);
    return res.json(secondFactorOf(req.user.id));
  }));
}

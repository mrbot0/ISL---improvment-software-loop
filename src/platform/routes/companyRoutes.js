import { authCfg } from '../../config.js';
import { parseCookies, requireAdmin, requireAuth, requireRight, setSessionCookie } from '../authMiddleware.js';
import { createGroup, deleteGroup, getGroup, listGroups, setGroupRole, setMember, updateGroup } from '../groups.js';
import { allowedNetworks, setAllowedNetworks, throughAStranger } from '../network.js';
import { passwordRules, setPasswordRules } from '../passwordRules.js';
import { dataAbout, erasePerson } from '../personalData.js';
import { listProjects } from '../projects.js';
import { EVERY_PROJECT, can } from '../rbac.js';
import {
  addResource, asScimError, describeScim, isTheDirectory, listResources, patchResource, removeResource, renewScimKey, replaceResource, scimSettings, setScimRole, showResource, turnOffScim,
} from '../scim.js';
import { setWhoNeedsIt, whoNeedsIt } from '../secondFactor.js';
import { trustedProxies } from '../securityHeaders.js';
import { confirmCode, noteSignIn } from '../signIn.js';
import { comeBack, comeInAtLast, forgetIdentities, goThere, isTied, setSso, ssoOffer, ssoSettings, startsFrom, whoIsHalfWay } from '../sso.js';
import { createSession, getUser, proveSession } from '../users.js';

const GOING = 'isl_sso';
const HALF = 'isl_half';
const PATH = '/api/auth/sso';

/** What makes ISL part of a company: its sign-in, its directory, its groups, its network, and what the law asks about people. */
export function mountCompanyRoutes(app, { wrap }) {
  /* ------------------------ the sign-in of the company --------------------- */

  // For the page to sign in, which nobody has signed in to yet.
  app.get('/api/auth/options', wrap((_req, res) => { const { min, mixed } = passwordRules(); res.json({ sso: ssoOffer(), passwords: { min, mixed } }); }));

  const cookie = (req, name, value, seconds) => `${name}=${encodeURIComponent(value)}; Path=${PATH}; HttpOnly; SameSite=Lax; Max-Age=${seconds}${req.secure ? '; Secure' : ''}`;
  const signIn = (req, res, user, provedAt) => {
    noteSignIn(user, 'sso');
    setSessionCookie(res, createSession(user.id, { ip: req.ip, agent: req.headers['user-agent'] || null, via: 'sso', provedAt }), authCfg.sessionTtlMs, { secure: req.secure });
  };

  app.get('/api/auth/sso/start', wrap(async (req, res) => {
    // The browser must find what it keeps now under the address it will be sent back to.
    const home = startsFrom();
    if (home && new URL(home).host !== req.headers.host) return res.redirect(`${home}${PATH}/start${req.query.again ? '?again=1' : ''}`);
    try {
      const { location, kept } = await goThere({ again: req.query.again && req.user ? req.user.id : null });
      res.append('Set-Cookie', cookie(req, GOING, kept, 600));
      return res.redirect(location);
    } catch { return res.redirect('/?signin=no-answer'); }
  }));

  // Where the service sends the browser back. What went wrong is said with a word: the page has the sentence.
  app.get('/api/auth/sso/callback', wrap(async (req, res) => {
    const r = await comeBack(req.query, parseCookies(req.headers.cookie)[GOING], req.user?.id);
    const forget = cookie(req, GOING, '', 0);
    const to = (word) => { res.append('Set-Cookie', forget); return res.redirect(word ? `/?signin=${word}` : '/'); };
    if (r.no) return to(r.no);
    if (r.tied) return to('tied');
    if (r.again) {
      if (req.user?.id !== r.user.id || !req.sessionToken) return to('not-you');
      proveSession(req.sessionToken, r.provedAt);
      return to('proved');
    }
    if (r.half) { res.append('Set-Cookie', cookie(req, HALF, r.half, 300)); return to('code'); }
    signIn(req, res, r.user, r.provedAt);
    return to(null);
  }));

  app.post('/api/auth/sso/code', wrap((req, res) => {
    const kept = parseCookies(req.headers.cookie)[HALF];
    const again = () => res.status(401).json({ error: 'Too much time has passed: sign in again', startAgain: true });
    const half = whoIsHalfWay(kept);
    if (!half) return again();
    confirmCode(half.id, req.body?.code);
    const user = comeInAtLast(kept);
    if (!user) return again();
    signIn(req, res, user, Date.now()); // the code was typed now
    res.append('Set-Cookie', cookie(req, HALF, '', 0));
    return res.json({ ok: true });
  }));

  const ssoFor = (user) => ({ ...ssoSettings(), youAreTied: isTied(user.id) });
  app.get('/api/admin/sso', requireAdmin, wrap((req, res) => res.json(ssoFor(req.user))));
  app.put('/api/admin/sso', requireAdmin, wrap(async (req, res) => { await setSso(req.body ?? {}, req.user.email); res.json(ssoFor(req.user)); }));
  // An administrator ties their own account to the one they have in the company. Asked for by the page and with a password
  // just typed, never by following a link: a link from outside could tie it to the account of somebody else.
  app.post('/api/admin/sso/me', requireAdmin, wrap(async (req, res) => {
    const home = startsFrom();
    if (home && new URL(home).host !== req.headers.host) return res.status(409).json({ error: `Open ISL at ${home} to do this` });
    const { location, kept } = await goThere({ tie: req.user.id });
    res.append('Set-Cookie', cookie(req, GOING, kept, 600));
    return res.json({ location });
  }));
  app.delete('/api/admin/users/:id/company', requireAdmin, wrap((req, res) => res.json(forgetIdentities(req.params.id, req.user.email, { keepToken: req.sessionToken }))));

  /* ---------------------------- network and passwords ------------------------ */

  const security = (req) => ({ secondFactor: whoNeedsIt(), passwords: passwordRules(), network: allowedNetworks(), from: req.ip });
  app.get('/api/admin/security', requireRight('users.manage'), wrap((req, res) => res.json(security(req))));
  app.put('/api/admin/security', requireAdmin, wrap((req, res) => {
    const { secondFactor, passwords, network } = req.body ?? {};
    if (network !== undefined) {
      if (network?.length && throughAStranger(req, trustedProxies())) return res.status(400).json({ error: 'There is a proxy in front of ISL that it was not told about, so everybody seems to come from the same address: set ISL_TRUST_PROXY first.' });
      setAllowedNetworks(network, { actor: req.user.email, from: req.ip });
    }
    if (secondFactor !== undefined) setWhoNeedsIt(secondFactor, req.user.email);
    if (passwords !== undefined) setPasswordRules(passwords, req.user.email);
    return res.json(security(req));
  }));

  /* ---------------------------------- groups -------------------------------- */

  // The projects somebody may not see are counted, not named.
  const groupsFor = (user) => {
    const seen = listProjects({ includeArchived: true }).filter((p) => can(p.id, user, 'project.read'));
    const names = new Map(seen.map((p) => [p.id, p.name]));
    return {
      groups: listGroups().map((g) => {
        const roles = g.roles.filter((r) => r.projectId === EVERY_PROJECT || names.has(r.projectId)).map((r) => ({ ...r, projectName: names.get(r.projectId) ?? null }));
        return { ...g, roles, others: g.roles.length - roles.length };
      }),
      projects: seen.filter((p) => !p.archived).map((p) => ({ id: p.id, name: p.name, closed: p.closed, mayGive: can(p.id, user, 'roles.write') })),
      everywhere: user.role === 'admin',
    };
  };
  const groups = (work) => wrap((req, res) => { work(req, req.params.id); res.json(groupsFor(req.user)); });
  app.get('/api/admin/groups', requireRight('users.manage'), wrap((req, res) => res.json(groupsFor(req.user))));
  app.post('/api/admin/groups', requireRight('users.manage'), groups((req) => { const { name, description, externalId } = req.body ?? {}; createGroup(req.user, { name, description, externalId }); }));
  app.patch('/api/admin/groups/:id', requireRight('users.manage'), groups((req, id) => { const { name, description, externalId } = req.body ?? {}; updateGroup(req.user, id, { name, description, externalId }); }));
  app.delete('/api/admin/groups/:id', requireRight('users.manage'), groups((req, id) => deleteGroup(req.user, id)));
  app.put('/api/admin/groups/:id/members/:user', requireRight('users.manage'), groups((req, id) => setMember(req.user, id, req.params.user, true)));
  app.delete('/api/admin/groups/:id/members/:user', requireRight('users.manage'), groups((req, id) => setMember(req.user, id, req.params.user, false)));
  app.put('/api/admin/groups/:id/roles/:project', requireRight('users.manage'), groups((req, id) => {
    if (!req.body?.role) throw Object.assign(new Error('Choose a role'), { status: 400 });
    setGroupRole(req.user, id, req.params.project, req.body.role);
  }));
  app.delete('/api/admin/groups/:id/roles/:project', requireRight('users.manage'), groups((req, id) => setGroupRole(req.user, id, req.params.project, null)));

  /* ------------------------------- personal data ------------------------------ */

  const file = (res, data) => { res.setHeader('Content-Disposition', 'attachment; filename="isl-personal-data.json"'); res.type('application/json').send(JSON.stringify(data, null, 2)); };
  app.get('/api/auth/my-data', requireAuth, wrap((req, res) => file(res, dataAbout(req.user.id, { actor: req.user.email }))));
  app.get('/api/admin/users/:id/data', requireAdmin, wrap((req, res) => file(res, dataAbout(req.params.id, { actor: req.user.email }))));
  app.post('/api/admin/users/:id/erase', requireAdmin, wrap((req, res) => {
    if (req.params.id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account' });
    // Typed by whoever does it: this cannot be taken back.
    if (String(req.body?.email ?? '').trim().toLowerCase() !== getUser(req.params.id)?.email) return res.status(400).json({ error: 'Write the address of the account to confirm' });
    return res.json(erasePerson(req.params.id, { actor: req.user.email }));
  }));

  /* ---------------------------- the directory (SCIM) -------------------------- */

  const address = (req) => `${req.protocol}://${req.headers.host}/scim/v2`;
  app.get('/api/admin/scim', requireAdmin, wrap((req, res) => res.json({ ...scimSettings(), address: address(req) })));
  app.post('/api/admin/scim/key', requireAdmin, wrap((req, res) => res.json({ ...renewScimKey(req.user.email), address: address(req) })));
  app.put('/api/admin/scim', requireAdmin, wrap((req, res) => res.json({ ...setScimRole(req.body?.role, req.user.email), address: address(req) })));
  app.delete('/api/admin/scim', requireAdmin, wrap((req, res) => res.json({ ...turnOffScim(req.user.email), address: address(req) })));

  // Not under /api: whoever calls here has no session, only the key of the directory.
  const scim = (status, work) => (req, res) => {
    res.type('application/scim+json');
    res.setHeader('Cache-Control', 'no-store');
    try {
      isTheDirectory(req.headers.authorization, req.ip);
      const said = work(req, address(req));
      if (said === undefined) return res.status(204).end();
      if (status === 201) res.setHeader('Location', said.meta.location);
      return res.status(status).send(JSON.stringify(said));
    } catch (err) { return res.status(err.status ?? 500).send(JSON.stringify(asScimError(err))); }
  };
  app.get(/^\/scim\/v2\/(ServiceProviderConfig|ResourceTypes|Schemas)$/, scim(200, (req, base) => describeScim(req.params[0], base)));
  app.get('/scim/v2/:kind', scim(200, (req, base) => listResources(req.params.kind, req.query, base)));
  app.post('/scim/v2/:kind', scim(201, (req, base) => addResource(req.params.kind, req.body, base)));
  app.get('/scim/v2/:kind/:id', scim(200, (req, base) => showResource(req.params.kind, req.params.id, base)));
  app.put('/scim/v2/:kind/:id', scim(200, (req, base) => replaceResource(req.params.kind, req.params.id, req.body, base)));
  app.patch('/scim/v2/:kind/:id', scim(200, (req, base) => patchResource(req.params.kind, req.params.id, req.body, base)));
  app.delete('/scim/v2/:kind/:id', scim(204, (req) => { removeResource(req.params.kind, req.params.id); }));
}

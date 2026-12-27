import { CAPABILITY_GROUPS, NEEDS } from '../capabilities.js';
import { requireAdmin, requireAuth, requireRight } from '../authMiddleware.js';
import { listKeys, removeKey } from '../keys.js';
import { aboutPerson, changePerson, invitePerson, mayTouch, removePerson } from '../people.js';
import { audit } from '../platformDb.js';
import { getProject } from '../projects.js';
import { closeProject, createRole, deleteRole, giveRole, listRoles, takeRole, updateRole } from '../rbac.js';
import { RIGHTS } from '../rights.js';
import { setWhoNeedsIt, turnOffSecondFactor, whoNeedsIt } from '../secondFactor.js';
import { destroyUserSessions, endSession, getUser, listSessions, listUsers, renewInvite } from '../users.js';

/**
 * The people who use ISL, and the roles they can be given.
 *
 * Whoever has the right to manage people does most of it, and never on who may do more than them (`people.js`). What a
 * role allows, and who must have a second factor, is decided by an administrator: it changes what everybody else may do.
 */
export function mountPeopleRoutes(app, { wrap }) {
  const known = (id) => { const p = getUser(id); if (!p) throw Object.assign(new Error('Unknown user'), { status: 404 }); return p; };

  app.get('/api/admin/users', requireRight('users.manage'), wrap((_req, res) => res.json(listUsers())));
  // Without a password the answer has the code to give to this person, this time only.
  app.post('/api/admin/users', requireRight('users.manage'), wrap((req, res) => {
    const { email, name, role, rights, password } = req.body ?? {};
    res.json(invitePerson(req.user, { email, name, role, rights, password }));
  }));
  // One account: what it opens in each project, where it is signed in, its keys, and what it did last.
  app.get('/api/admin/users/:id', requireRight('users.manage'), wrap((req, res) => res.json(aboutPerson(req.user, req.params.id, { session: req.sessionToken }))));
  app.patch('/api/admin/users/:id', requireRight('users.manage'), wrap((req, res) => res.json(changePerson(req.user, req.params.id, req.body ?? {}, { keepToken: req.sessionToken }))));
  app.delete('/api/admin/users/:id', requireRight('users.manage'), wrap((req, res) => res.json({ deleted: removePerson(req.user, req.params.id) })));

  app.post('/api/admin/users/:id/invite', requireRight('users.manage'), wrap((req, res) => {
    mayTouch(req.user, known(req.params.id), { takesOver: true });
    res.json(renewInvite(req.params.id, req.user.email));
  }));

  // For a phone that was lost together with its codes. Whoever holds the old sessions is signed out too.
  app.delete('/api/admin/users/:id/second-factor', requireRight('users.manage'), wrap((req, res) => {
    const target = known(req.params.id);
    if (target.id === req.user.id) return res.status(400).json({ error: 'Turn off your own second factor from your account, with a code' });
    mayTouch(req.user, target, { takesOver: true });
    turnOffSecondFactor(target.id, req.user.email);
    destroyUserSessions(target.id);
    return res.json(getUser(target.id));
  }));

  app.post('/api/admin/users/:id/revoke-sessions', requireRight('users.manage'), wrap((req, res) => {
    const target = known(req.params.id);
    mayTouch(req.user, target);
    destroyUserSessions(target.id);
    audit('user.sessions_ended', { actor: req.user.email, target: target.email });
    res.json({ ok: true });
  }));
  app.delete('/api/admin/users/:id/sessions/:session', requireRight('users.manage'), wrap((req, res) => {
    const target = known(req.params.id);
    mayTouch(req.user, target);
    endSession(target.id, req.params.session);
    audit('user.session_ended', { actor: req.user.email, target: target.email });
    res.json({ sessions: listSessions({ userId: target.id, current: req.sessionToken }) });
  }));
  app.delete('/api/admin/users/:id/keys/:key', requireRight('users.manage'), wrap((req, res) => {
    const target = known(req.params.id);
    mayTouch(req.user, target);
    removeKey(target, req.params.key, req.user.email);
    res.json({ keys: listKeys(target.id) });
  }));

  /* --------------------------- roles in the projects --------------------------- */

  const project = (id) => { const p = getProject(id); if (!p) throw Object.assign(new Error(`Unknown project: ${id}`), { status: 404 }); return p; };
  // The role of a person in one project, also one that is not open now.
  app.put('/api/admin/users/:id/roles/:project', requireRight('users.manage'), wrap((req, res) => res.json(giveRole(project(req.params.project).id, req.user, known(req.params.id), req.body?.role, { until: req.body?.until }))));
  app.delete('/api/admin/users/:id/roles/:project', requireRight('users.manage'), wrap((req, res) => res.json(takeRole(project(req.params.project).id, req.user, known(req.params.id)))));
  // Closed: only who was given a role in it sees the project.
  app.put('/api/projects/:id/closed', requireAuth, wrap((req, res) => res.json(closeProject(project(req.params.id).id, req.user, req.body?.closed === true))));

  /* -------------------------------- the roles -------------------------------- */

  // Every role with what it allows, how many hold it, and every single thing that can be allowed.
  app.get('/api/admin/roles', requireRight('users.manage'), wrap((_req, res) => res.json({ roles: listRoles(), groups: CAPABILITY_GROUPS, needs: NEEDS, rights: RIGHTS })));
  app.post('/api/admin/roles', requireAdmin, wrap((req, res) => {
    const { name, description, capabilities } = req.body ?? {};
    res.json(createRole({ name, description, capabilities }, req.user.email));
  }));
  app.patch('/api/admin/roles/:id', requireAdmin, wrap((req, res) => {
    const { name, description, capabilities } = req.body ?? {};
    const asked = Object.fromEntries(Object.entries({ name, description, capabilities }).filter(([, v]) => v !== undefined));
    res.json(updateRole(req.params.id, asked, req.user.email));
  }));
  app.delete('/api/admin/roles/:id', requireAdmin, wrap((req, res) => res.json(deleteRole(req.params.id, req.user.email))));

  app.get('/api/admin/security', requireRight('users.manage'), wrap((_req, res) => res.json({ secondFactor: whoNeedsIt() })));
  app.put('/api/admin/security', requireAdmin, wrap((req, res) => res.json({ secondFactor: setWhoNeedsIt(req.body?.secondFactor, req.user.email) })));
}

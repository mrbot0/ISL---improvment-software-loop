import { pdb } from './platformDb.js';
import { groupsOf } from './groups.js';
import { listKeys } from './keys.js';
import { listProjects } from './projects.js';
import { accessOf, beneath, covers, can, lentUntil, whyRole } from './rbac.js';
import { hasRight, rightsOf } from './rights.js';
import { identitiesOf } from './sso.js';
import { createUser, deleteUser, getUser, listSessions, updateUser } from './users.js';

/**
 * LOOKING AFTER THE ACCOUNTS WITHOUT BEING AN ADMINISTRATOR.
 *
 * Whoever has the right `users.manage` invites people, changes them and signs them out. The rule that keeps it from being
 * the right to everything: nobody touches who may do more than them. A new password, or a new invitation, is a way to
 * become that person, so there the projects count too, one by one.
 */
const no = (message, status = 403) => Object.assign(new Error(message), { status });
const ONLY_AN_ADMINISTRATOR = 'Only an administrator can do this.';
const TOO_MUCH = 'Nobody can give more than they may do themselves.';
const MORE_THAN_YOU = 'This person may do more than you: ask an administrator.';

const all = () => listProjects({ includeArchived: true });
/** Can `actor` do, in every project and with no day on which it ends, all that this person can, or will once a role of theirs ends? */
const coversAll = (actor, person) => all().every((p) => [accessOf(p.id, person).capabilities, beneath(p.id, person)].every((may) => covers(p.id, actor, may) && !lentUntil(p.id, actor, may)));

export function mayTouch(actor, person, { takesOver = false } = {}) {
  if (!person) throw no('Unknown user', 404);
  if (actor.role === 'admin') return;
  if (!hasRight(actor, 'users.manage')) throw no(ONLY_AN_ADMINISTRATOR);
  if (person.role === 'admin' || rightsOf(person).some((r) => !hasRight(actor, r))) throw no(MORE_THAN_YOU);
  if (takesOver && person.id !== actor.id && !coversAll(actor, person)) throw no(MORE_THAN_YOU);
}

/** What an account would be once changed: it must not be more than who changes it. */
function mayMake(actor, person) {
  if (actor.role === 'admin') return;
  if (person.role === 'admin') throw no(ONLY_AN_ADMINISTRATOR);
  if ((person.rights ?? []).some((r) => !hasRight(actor, r)) || !coversAll(actor, person)) throw no(TOO_MUCH);
}

export function invitePerson(actor, { email, name, role = 'user', rights = [], password = null } = {}) {
  mayMake(actor, { id: '', role, rights });
  return createUser({ email, name, role, rights, password: password || null, createdBy: actor.email });
}

export function changePerson(actor, id, patch, options) {
  const person = getUser(id);
  mayTouch(actor, person, { takesOver: patch.password != null });
  const { name, role, status, rights, password } = patch;
  const asked = Object.fromEntries(Object.entries({ name, role, status, rights, password }).filter(([, v]) => v !== undefined));
  if ((role !== undefined && role !== person.role) || rights !== undefined) mayMake(actor, { ...person, ...(role !== undefined ? { role } : {}), ...(rights !== undefined ? { rights } : {}) });
  if (status === 'disabled' && person.id === actor.id) throw no('You cannot suspend your own account', 400);
  return updateUser(id, asked, actor.email, options);
}

/** For ever, with their roles in every project: somebody who may do more in one of them is suspended instead. */
export function removePerson(actor, id) {
  const person = getUser(id);
  mayTouch(actor, person, { takesOver: true });
  if (person.id === actor.id) throw no('You cannot delete your own account', 400);
  return deleteUser(id, actor.email);
}

/** Everything there is to know about an account in one page: what it opens, where it is signed in, what it did. */
export function aboutPerson(actor, id, { session = null } = {}) {
  const person = getUser(id);
  if (!person) throw no('Unknown user', 404);
  const may = (more) => { try { mayTouch(actor, person, more); return true; } catch { return false; } };
  const projects = listProjects().filter((p) => can(p.id, actor, 'project.read')).map((p) => {
    const { role, roleName, capabilities, from, until, groups, usual } = whyRole(p.id, person);
    return {
      id: p.id, name: p.name, closed: p.closed, role, roleName, from, until, groups, capabilities, usual: usual.role, usualName: usual.roleName, usualGroups: usual.groups,
      mayChange: person.role !== 'admin' && can(p.id, actor, 'roles.write') && covers(p.id, actor, capabilities),
    };
  });
  return {
    user: { ...person, rights: rightsOf(person) },
    projects,
    groups: groupsOf(id).map(({ id: g, name, source }) => ({ id: g, name, source })),
    company: identitiesOf(id),
    sessions: listSessions({ userId: id, current: session }),
    keys: listKeys(id),
    activity: pdb.prepare('SELECT id, ts, action, target FROM audit WHERE actor = ? ORDER BY id DESC LIMIT 30').all(person.email),
    may: { change: may(), takeOver: may({ takesOver: true }), administer: actor.role === 'admin', rights: rightsOf(actor) },
  };
}

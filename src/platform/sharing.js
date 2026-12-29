import { getGroup, groupsOf, listGroups } from './groups.js';
import { getRole, listRoles, rolesIn } from './rbac.js';
import { hasRight } from './rights.js';

/**
 * WHO A THING IS SHARED WITH: everybody, who has a role in the open project, or who is in a group.
 *
 * What is shared here is an arrangement (which panels, which filters), never the figures inside: those are asked by the
 * page of whoever looks, with their own rights. So anybody may share what they made, but only with the groups they can
 * know of: the names of the others are not told.
 */
const MOST = 40;
const wrong = (message) => Object.assign(new Error(message), { status: 400 });
const names = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x))].slice(0, MOST) : []);

export const NOBODY = Object.freeze({ everyone: false, roles: [], groups: [] });
export const isShared = (s) => !!(s?.everyone || s?.roles?.length || s?.groups?.length);

const groupsKnownTo = (user) => (hasRight(user, 'users.manage') ? listGroups() : groupsOf(user.id)).map(({ id, name }) => ({ id, name }));

/** The choices of this person. */
export const mayShareWith = (user) => ({ roles: listRoles().map(({ id, name, builtIn }) => ({ id, name, builtIn: !!builtIn })), groups: groupsKnownTo(user) });

/** What was asked, made of roles and groups that exist. A group that was already there stays, also when who writes is not in it. */
export function checkedShare(user, asked, was = NOBODY) {
  const share = { everyone: asked?.everyone === true, roles: names(asked?.roles), groups: names(asked?.groups) };
  if (share.roles.some((r) => !getRole(r))) throw wrong('One of these roles is no longer there.');
  const mine = new Set([...groupsKnownTo(user).map((g) => g.id), ...was.groups]);
  if (share.groups.some((g) => !mine.has(g))) throw wrong('One of these groups is no longer there.');
  share.groups = share.groups.filter(getGroup); // taken away since it was shared with them
  return share;
}

/** @returns {(share: object) => boolean} whether something shared like this is shared with this person, here */
export function reaches(user, projectId) {
  const inGroups = new Set(groupsOf(user.id).map((g) => g.id));
  const roles = projectId ? rolesIn(projectId, user) : [];
  return (share) => share.everyone || share.roles.some((r) => roles.includes(r)) || share.groups.some((g) => inGroups.has(g));
}

/** The same in words, for whoever reads the list. The groups are named only to who can know of them. */
export function inWords(user, share) {
  const known = new Map(groupsKnownTo(user).map((g) => [g.id, g.name]));
  return { ...share, roleNames: share.roles.map((r) => getRole(r)?.name ?? r), groupNames: share.groups.map((g) => known.get(g)).filter(Boolean) };
}

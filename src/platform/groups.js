import crypto from 'node:crypto';
import { audit, pdb } from './platformDb.js';
import { listProjects } from './projects.js';
import { EVERY_PROJECT, accessOf, beneath, can, covers, getRole, lentUntil } from './rbac.js';
import { DIRECTORY, getUser } from './users.js';
import { ofField } from '../core/ofField.js';

/**
 * GROUPS OF PEOPLE, WITH ROLES GIVEN TO THE GROUP.
 *
 * In a company nobody hands out roles to eighty people one by one. A group has a role in a project, or in every project
 * that is not closed, and whoever is in it has that role. A role given to one person counts more than the ones of their
 * groups; the roles of several groups add up.
 *
 * The rule of `rbac.js` holds here too: nobody gives, or takes away, more than they may do. Changing a group touches many
 * people at once, so it is checked on what really happened: the change is made, what everybody may do before and after is
 * compared, and if it is too much for whoever asked, nothing of it stays.
 *
 * Who is in a group is decided here, or by the directory of the company (`sso.js`, `scim.js`): never by both, or
 * whoever was taken out there would be back here.
 */
const no = (message, status = 403) => Object.assign(new Error(message), { status });
const TOO_MUCH = 'Nobody can give more than they may do themselves.';
const FROM_THE_COMPANY = 'Who is in this group is decided by the directory of the company.';

const rowToGroup = (r) => r && { id: r.id, name: r.name, description: r.description, source: r.source, externalId: r.external_id, createdAt: r.created_at, updatedAt: r.updated_at };
export const getGroup = (id) => rowToGroup(pdb.prepare('SELECT * FROM people_groups WHERE id = ?').get(String(id ?? '')));
const known = (id) => { const g = getGroup(id); if (!g) throw no('This group is no longer there.', 404); return g; };

export const membersOf = (id) => pdb.prepare('SELECT u.id, u.email, u.name, u.role, u.status FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.email').all(id);
export const rolesOfGroup = (id) => pdb.prepare('SELECT project_id AS projectId, role FROM group_roles WHERE group_id = ? ORDER BY project_id').all(id).map((r) => ({ ...r, roleName: getRole(r.role)?.name ?? r.role }));
export const groupsOf = (userId) => pdb.prepare('SELECT g.* FROM group_members m JOIN people_groups g ON g.id = m.group_id WHERE m.user_id = ? ORDER BY g.name').all(userId).map(rowToGroup);
export const listGroups = () => pdb.prepare('SELECT * FROM people_groups ORDER BY name').all().map(rowToGroup).map((g) => ({ ...g, members: membersOf(g.id), roles: rolesOfGroup(g.id) }));

/* --------------------------------- changing one -------------------------------- */

/**
 * Do a change that touches what these people may do, if whoever asks may do all of it themselves. It is made, looked at
 * and taken back, and only then judged: with the change in place, whoever puts themselves in a group already has what it
 * gives, and would be told that they may give it.
 * @param {object|null} actor  null for the directory of the company, which an administrator connected
 */
function asFarAs(actor, people, change) {
  if (!actor || actor.role === 'admin') return change();
  const projects = listProjects({ includeArchived: true }).map((p) => p.id);
  const seen = () => people.map(getUser).filter(Boolean).flatMap((u) => projects.flatMap((p) => [[p, accessOf(p, u).capabilities], [p, beneath(p, u)]]));
  const before = seen();
  let after;
  pdb.exec('BEGIN IMMEDIATE');
  try { change(); after = seen(); } finally { pdb.exec('ROLLBACK'); }
  after.forEach(([p, now], i) => {
    const [, was] = before[i];
    if (was.join() === now.join()) return;
    for (const may of [was, now]) if (!covers(p, actor, may) || lentUntil(p, actor, may)) throw no(TOO_MUCH);
  });
  pdb.exec('BEGIN IMMEDIATE');
  try { const result = change(); pdb.exec('COMMIT'); return result; } catch (err) { pdb.exec('ROLLBACK'); throw err; }
}

/**
 * All that the group gives, whatever these people have today: a role of their own hides it only until it ends, and a
 * project that is not there yet has nobody to compare.
 */
function mayGiveAllOf(actor, id) {
  if (!actor || actor.role === 'admin') return;
  for (const { projectId, role } of rolesOfGroup(id)) {
    if (projectId === EVERY_PROJECT) throw no('Only an administrator can do this.');
    const all = getRole(role)?.capabilities ?? [];
    if (!covers(projectId, actor, all) || lentUntil(projectId, actor, all)) throw no(TOO_MUCH);
  }
}

function checkedName(name, id = null) {
  const called = String(name ?? '').trim().slice(0, 120);
  if (!called) throw ofField('name', no('Give the group a name.', 400));
  if (pdb.prepare('SELECT 1 FROM people_groups WHERE name = ? COLLATE NOCASE AND id <> ?').get(called, id ?? '')) throw ofField('name', no('There is already a group with this name.', 409));
  return called;
}
const who = (actor) => actor?.email ?? DIRECTORY;
/** What the directory of the company calls this group. Whoever writes it decides who will be in it. */
function checkedOutside(actor, externalId) {
  if (actor && actor.role !== 'admin') throw no('Only an administrator can do this.');
  return String(externalId ?? '').trim().slice(0, 300) || null;
}

export function createGroup(actor, { name, description = '', externalId, source } = {}) {
  const called = checkedName(name);
  const outside = externalId === undefined || externalId === '' ? null : checkedOutside(actor, externalId);
  const id = crypto.randomBytes(9).toString('hex');
  const from = source ?? (outside ? 'sso' : 'here');
  pdb.prepare('INSERT INTO people_groups (id, name, description, source, external_id, created_at, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, called, String(description ?? '').trim().slice(0, 300), from, outside, Date.now(), who(actor), Date.now());
  audit('group.created', { actor: who(actor), target: called, detail: { from } });
  return getGroup(id);
}

export function updateGroup(actor, id, patch = {}) {
  const cur = known(id);
  if (cur.source === 'scim' && actor && (patch.name !== undefined || patch.externalId !== undefined)) throw no(FROM_THE_COMPANY, 409);
  const name = patch.name === undefined ? cur.name : checkedName(patch.name, id);
  const outside = patch.externalId === undefined ? cur.externalId : checkedOutside(actor, patch.externalId);
  const source = cur.source === 'scim' ? 'scim' : outside ? 'sso' : 'here';
  const description = patch.description === undefined ? cur.description : String(patch.description ?? '').trim().slice(0, 300);
  pdb.prepare('UPDATE people_groups SET name = ?, description = ?, source = ?, external_id = ?, updated_at = ? WHERE id = ?').run(name, description, source, outside, Date.now(), id);
  audit('group.changed', { actor: who(actor), target: name, detail: { ...(name !== cur.name ? { was: cur.name } : {}), from: source } });
  return getGroup(id);
}

export function deleteGroup(actor, id) {
  const group = known(id);
  if (membersOf(id).length) mayGiveAllOf(actor, id);
  asFarAs(actor, membersOf(id).map((m) => m.id), () => {
    for (const table of ['group_members', 'group_roles']) pdb.prepare(`DELETE FROM ${table} WHERE group_id = ?`).run(id);
    pdb.prepare('DELETE FROM people_groups WHERE id = ?').run(id);
  });
  audit('group.deleted', { actor: who(actor), target: group.name });
  return { deleted: true };
}

/** @param {boolean} inside  true to put this person in the group, false to take them out */
export function setMember(actor, id, userId, inside) {
  const group = known(id);
  const person = getUser(userId);
  if (!person) throw no('Unknown user', 404);
  if (actor && group.source !== 'here') throw no(FROM_THE_COMPANY, 409);
  mayGiveAllOf(actor, id);
  const changed = asFarAs(actor, [userId], () => (inside
    ? pdb.prepare('INSERT OR IGNORE INTO group_members (group_id, user_id, added_at, added_by) VALUES (?, ?, ?, ?)').run(id, userId, Date.now(), who(actor))
    : pdb.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(id, userId)).changes);
  if (changed) audit(inside ? 'group.member_added' : 'group.member_removed', { actor: who(actor), target: person.email, detail: { group: group.name } });
  return getGroup(id);
}

/** @param {string|null} role  null takes the role away. In every project at once only an administrator gives one. */
export function setGroupRole(actor, id, projectId, role) {
  const group = known(id);
  const wanted = role ? getRole(role) : null;
  if (role && !wanted) throw no(`unknown role: ${role}`, 400);
  if (projectId === EVERY_PROJECT) {
    if (actor.role !== 'admin') throw no('Only an administrator can do this.');
  } else {
    if (!listProjects({ includeArchived: true }).some((p) => p.id === projectId)) throw no(`Unknown project: ${projectId}`, 404);
    if (!can(projectId, actor, 'roles.write')) throw no('your role in this project cannot grant roles');
    const had = getRole(rolesOfGroup(id).find((r) => r.projectId === projectId)?.role)?.capabilities ?? [];
    for (const all of [had, wanted?.capabilities ?? []]) if (!covers(projectId, actor, all) || lentUntil(projectId, actor, all)) throw no(TOO_MUCH);
  }
  asFarAs(actor, membersOf(id).map((m) => m.id), () => (role
    ? pdb.prepare(`INSERT INTO group_roles (group_id, project_id, role, granted_at, granted_by) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(group_id, project_id) DO UPDATE SET role = excluded.role, granted_at = excluded.granted_at, granted_by = excluded.granted_by`).run(id, projectId, role, Date.now(), who(actor))
    : pdb.prepare('DELETE FROM group_roles WHERE group_id = ? AND project_id = ?').run(id, projectId)));
  audit(role ? 'group.role_given' : 'group.role_taken', { actor: who(actor), target: group.name, detail: { projectId, ...(wanted ? { role: wanted.name } : {}) } });
  return { ...getGroup(id), roles: rolesOfGroup(id) };
}

const fromTheSignIn = () => pdb.prepare("SELECT * FROM people_groups WHERE source = 'sso'").all().map(rowToGroup);
/** The groups here that an administrator tied to one of these names. */
export const groupsCalled = (names) => { const said = new Set([names ?? []].flat().map(String)); return fromTheSignIn().filter((g) => said.has(g.externalId)).map((g) => g.id); };

/**
 * The groups somebody has in the directory of the company, as their sign-in says. Only the groups an administrator tied
 * to a name of the directory move: the ones made here stay as they are.
 */
export function followTheDirectory(userId, ids) {
  const theirs = new Set(ids);
  const now = new Set(groupsOf(userId).map((g) => g.id));
  for (const g of fromTheSignIn()) {
    const inside = theirs.has(g.id);
    if (inside !== now.has(g.id)) setMember(null, g.id, userId, inside);
  }
}

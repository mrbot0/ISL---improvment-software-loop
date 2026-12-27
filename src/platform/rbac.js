import { pdb, audit } from './platformDb.js';
import { checkpointDDL } from './hashChain.js';
import { CAPABILITIES, ROLE_CAPS, withWhatTheyNeed } from './capabilities.js';

/**
 * WHO MAY DO WHAT IN EACH PROJECT, AND WHO DECIDES IT.
 *
 * Two mechanisms, deliberately separate:
 *
 *   - **Capabilities per role**, per project. A role is a list of things somebody may do, asked at the point of action.
 *     Five come with ISL; a company makes others by copying one and ticking what it wants. A role can be given until a
 *     date, and a project can be closed to who has none.
 *   - **Segregation of duties**, which is NOT a capability. Having `review.decide` says you may approve changes; it
 *     never says you may approve *this* change. Authorship is compared at the moment of the decision, so no combination
 *     of roles can be assembled into self-approval.
 *
 * And one rule about giving roles: nobody gives, or takes from somebody, more than they may do themselves. Without it
 * whoever may hand out roles is an owner with one more click.
 */
pdb.exec(checkpointDDL('audit_checkpoints')); // idempotent; keeps this module loadable standalone

const no = (status, message) => Object.assign(new Error(message), { status });

/* -------------------------------- the roles ------------------------------- */

const fromRow = (r) => ({ id: r.id, name: r.name, description: r.description, capabilities: withWhatTheyNeed(JSON.parse(r.capabilities)), builtIn: false, updatedAt: r.updated_at });
const custom = (id) => { const r = pdb.prepare('SELECT * FROM custom_roles WHERE id = ?').get(String(id)); return r ? fromRow(r) : null; };
export const getRole = (id) => (Object.hasOwn(ROLE_CAPS, id) ? { id, name: id, description: '', capabilities: ROLE_CAPS[id], builtIn: true } : custom(id));

/** Every role that can be given, the ones that come with ISL first, with how many people hold it now. */
export function listRoles() {
  const held = Object.fromEntries(pdb.prepare('SELECT role, COUNT(*) AS n FROM project_roles WHERE expires_at IS NULL OR expires_at > ? GROUP BY role').all(Date.now()).map((r) => [r.role, r.n]));
  return [...Object.keys(ROLE_CAPS).map(getRole), ...pdb.prepare('SELECT * FROM custom_roles ORDER BY name').all().map(fromRow)].map((r) => ({ ...r, held: held[r.id] ?? 0 }));
}

const slug = (name) => String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'role';

function checked({ name, description = '', capabilities }, id = null) {
  const called = String(name ?? '').trim().slice(0, 60);
  if (!called) throw no(400, 'Give the role a name.');
  const taken = listRoles().some((r) => r.id !== id && (r.name.toLowerCase() === called.toLowerCase()));
  if (taken) throw no(409, 'There is already a role with this name.');
  if (!Array.isArray(capabilities)) throw no(400, 'Choose what the role may do.');
  const unknown = capabilities.find((c) => !CAPABILITIES.includes(c));
  if (unknown) throw no(400, `Unknown capability: ${unknown}`);
  return { called, about: String(description ?? '').trim().slice(0, 300), caps: withWhatTheyNeed(capabilities) };
}

export function createRole(body, actor = 'system') {
  const { called, about, caps } = checked(body);
  let id = slug(called);
  for (let n = 2; getRole(id); n++) id = `${slug(called)}-${n}`;
  pdb.prepare('INSERT INTO custom_roles (id, name, description, capabilities, created_at, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, called, about, JSON.stringify(caps), Date.now(), actor, Date.now());
  audit('role.created', { actor, target: called, detail: { capabilities: caps } });
  return getRole(id);
}

export function updateRole(id, body, actor = 'system') {
  const cur = mine(id);
  const { called, about, caps } = checked({ ...cur, ...body }, id);
  pdb.prepare('UPDATE custom_roles SET name = ?, description = ?, capabilities = ?, updated_at = ? WHERE id = ?').run(called, about, JSON.stringify(caps), Date.now(), id);
  const added = caps.filter((c) => !cur.capabilities.includes(c));
  const removed = cur.capabilities.filter((c) => !caps.includes(c));
  audit('role.changed', { actor, target: called, detail: { ...(called !== cur.name ? { was: cur.name } : {}), added, removed } });
  return getRole(id);
}

export function deleteRole(id, actor = 'system') {
  const cur = mine(id);
  // Also the grants that ended: a new role with the same name must not find people in it.
  const people = pdb.prepare('SELECT COUNT(*) AS n FROM project_roles WHERE role = ? AND (expires_at IS NULL OR expires_at > ?)').get(id, Date.now()).n;
  if (people) throw no(409, `Somebody still has this role (${people}). Give them another one first.`);
  pdb.prepare('DELETE FROM project_roles WHERE role = ?').run(id);
  pdb.prepare('DELETE FROM custom_roles WHERE id = ?').run(id);
  audit('role.deleted', { actor, target: cur.name });
  return { deleted: true };
}

function mine(id) {
  const role = getRole(id);
  if (!role) throw no(404, 'This role is no longer there.');
  if (role.builtIn) throw no(400, 'The roles that come with ISL do not change. Copy one, and change the copy.');
  return role;
}

/* --------------------------- who holds which one --------------------------- */

const isClosed = (projectId) => !!pdb.prepare('SELECT closed FROM projects WHERE id = ?').get(String(projectId))?.closed;
const grantOf = (projectId, userId) => pdb.prepare('SELECT role, expires_at FROM project_roles WHERE project_id = ? AND user_id = ? AND (expires_at IS NULL OR expires_at > ?)').get(String(projectId), userId, Date.now());

/** What somebody without a role of their own is here: nobody, in a closed project. Never who approves: that is given on purpose. */
export const usualRole = (projectId, user) => (isClosed(projectId) ? null : user.role === 'viewer' ? 'viewer' : 'operator');

/**
 * The role a user holds in a project, or null.
 *
 * A platform `admin` is an `owner` everywhere — an escape hatch a single-operator install depends on, and the reason
 * segregation of duties is enforced separately: being owner must not imply being allowed to approve your own work.
 */
export function roleFor(projectId, user) {
  if (!user) return null;
  if (user.role === 'admin' || user.limits?.owner) return 'owner';
  const given = grantOf(projectId, user.id);
  if (!given) return usualRole(projectId, user);
  // A role that is not there any more opens nothing: the usual one could be more than what was given.
  return getRole(given.role) ? given.role : null;
}

const allOf = (role) => (role && getRole(role)?.capabilities) || [];

/** With a key (`user.limits`, see `keys.js`) the answer is what the person AND the key may do. */
export function can(projectId, user, capability) {
  if (!allOf(roleFor(projectId, user)).includes(capability)) return false;
  const l = user.limits;
  return !l || (l.capabilities.has(capability) && (!l.projectId || l.projectId === String(projectId)));
}

/** What a user may do in a project, for an interface that shows it instead of letting them find out. */
export function accessOf(projectId, user) {
  const role = roleFor(projectId, user);
  return { role, roleName: role ? getRole(role).name : null, capabilities: allOf(role).filter((c) => can(projectId, user, c)).sort() };
}

/** Where the role of somebody comes from, and until when. */
export function whyRole(projectId, user) {
  const given = user.role === 'admin' ? null : grantOf(projectId, user.id);
  return { ...accessOf(projectId, user), from: user.role === 'admin' ? 'administrator' : given ? 'given' : isClosed(projectId) ? 'closed' : 'usual', until: given?.expires_at ?? null };
}

/** May this person hand out all of this here? What somebody may not do, they cannot give either. */
export const covers = (projectId, user, capabilities) => capabilities.every((c) => can(projectId, user, c));

/**
 * The day on which somebody stops being able to do all of this here, or null when no day is written. Whoever has a role
 * for a week must not leave themselves, or a friend, one that has no end; nor sign in as somebody who has it for good.
 */
export function lentUntil(projectId, user, capabilities) {
  const ends = user.role === 'admin' ? null : grantOf(projectId, user.id)?.expires_at;
  return !ends || capabilities.every((c) => allOf(usualRole(projectId, user)).includes(c)) ? null : ends;
}

/* ------------------------------ giving a role ------------------------------ */

const FURTHEST = 5 * 366 * 86_400_000;
function endOf(until) {
  if (until === null || until === undefined || until === '') return null;
  // A day means the whole of it.
  const at = /^\d{4}-\d\d-\d\d$/.test(until) ? new Date(`${until}T23:59:59.999`).getTime() : Number(until);
  if (!Number.isFinite(at) || at <= Date.now() || at > Date.now() + FURTHEST) throw no(400, 'Choose a day that is still to come, within five years.');
  return at;
}

export function grantRole(projectId, userId, role, actor = 'system', { until = null } = {}) {
  const wanted = getRole(role);
  if (!wanted) throw no(400, `unknown role: ${role}`);
  const ends = endOf(until);
  pdb.prepare(
    `INSERT INTO project_roles (project_id, user_id, role, granted_at, granted_by, expires_at) VALUES (?,?,?,?,?,?)
     ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role, granted_at = excluded.granted_at, granted_by = excluded.granted_by, expires_at = excluded.expires_at`,
  ).run(String(projectId), userId, role, Date.now(), actor, ends);
  audit('rbac.granted', { actor, target: userId, detail: { projectId: String(projectId), role: wanted.name, ...(ends ? { until: new Date(ends).toISOString() } : {}) } });
  return { projectId: String(projectId), userId, role, until: ends };
}

export function revokeRole(projectId, userId, actor = 'system') {
  const n = pdb.prepare('DELETE FROM project_roles WHERE project_id = ? AND user_id = ?').run(String(projectId), userId).changes;
  if (n) audit('rbac.revoked', { actor, target: userId, detail: { projectId: String(projectId) } });
  return { removed: Number(n) };
}

/** @param {object} giver who asks  @param {object} person who gets it, as `getUser` returns them */
function mayChange(projectId, giver, person) {
  if (!can(projectId, giver, 'roles.write')) throw no(403, 'your role in this project cannot grant roles');
  if (!person) throw no(404, 'Unknown user');
  if (person.role === 'admin') throw no(400, 'An administrator can already do everything, in every project.');
  if (!covers(projectId, giver, accessOf(projectId, person).capabilities)) throw no(403, 'This person may do more than you in this project: ask an administrator.');
}
const TOO_MUCH = 'Nobody can give more than they may do themselves.';

export function giveRole(projectId, giver, person, role, { until = null } = {}) {
  mayChange(projectId, giver, person);
  const wanted = getRole(role);
  if (!wanted) throw no(400, `unknown role: ${role}`);
  if (!covers(projectId, giver, wanted.capabilities)) throw no(403, TOO_MUCH);
  // A role that ends gives the usual one back on that day, which is a way to give that one too.
  const ends = endOf(until);
  if (ends && !covers(projectId, giver, allOf(usualRole(projectId, person)))) throw no(403, TOO_MUCH);
  const mine = lentUntil(projectId, giver, wanted.capabilities);
  if (mine && (!ends || ends > mine)) throw no(403, 'Your own role here ends before that: nobody gives one that lasts longer than theirs.');
  return grantRole(projectId, person.id, role, giver.email, { until });
}

export function takeRole(projectId, giver, person) {
  mayChange(projectId, giver, person);
  // Without it they go back to the usual one, which may be more than what is being taken away.
  if (!covers(projectId, giver, allOf(usualRole(projectId, person)))) throw no(403, TOO_MUCH);
  return revokeRole(projectId, person.id, giver.email);
}

/** Closed: only who was given a role, and the administrators, sees the project at all. */
export function closeProject(projectId, giver, closed) {
  if (!can(projectId, giver, 'roles.write')) throw no(403, 'your role in this project cannot grant roles');
  if (!closed && !covers(projectId, giver, ROLE_CAPS.operator)) throw no(403, TOO_MUCH);
  if (!pdb.prepare('UPDATE projects SET closed = ?, updated_at = ? WHERE id = ?').run(closed ? 1 : 0, Date.now(), String(projectId)).changes) throw no(404, `Unknown project: ${projectId}`);
  audit(closed ? 'project.closed' : 'project.opened', { actor: giver.email, target: String(projectId) });
  return { closed: !!closed };
}
export const projectIsClosed = isClosed;

export const listProjectRoles = (projectId) =>
  pdb.prepare(
    `SELECT pr.user_id AS userId, pr.role, pr.granted_at AS grantedAt, pr.granted_by AS grantedBy, pr.expires_at AS until, u.email, u.name
     FROM project_roles pr JOIN users u ON u.id = pr.user_id
     WHERE pr.project_id = ? ORDER BY pr.granted_at DESC`,
  ).all(String(projectId)).map((g) => ({ ...g, ended: g.until !== null && g.until <= Date.now() }));

/* ------------------------- segregation of duties -------------------------- */

/**
 * May THIS identity decide on THIS change?
 *
 * Separate from capabilities on purpose. `review.decide` says you may approve changes; it never says
 * you may approve *this* one. Authorship is compared here, at the moment of the decision, so no
 * combination of role grants can be assembled into self-approval.
 *
 * A change with no human author (the autonomous loop) has no conflict: the approver is not
 * reviewing their own work, they are reviewing the fleet's.
 *
 * @returns {{allowed:boolean, reason?:string}}
 */
export function sodCheck({ authoredBy, decidedBy }) {
  const author = norm(authoredBy);
  const approver = norm(decidedBy);
  if (!approver) return { allowed: false, reason: 'an approval must be attributable to an identified person' };
  if (!author) return { allowed: true }; // authored by the autonomous loop — no conflict
  if (author === approver) {
    return { allowed: false, reason: 'segregation of duties: the identity that authored this change cannot approve it' };
  }
  return { allowed: true };
}

const norm = (v) => (v == null ? null : String(v).trim().toLowerCase() || null);

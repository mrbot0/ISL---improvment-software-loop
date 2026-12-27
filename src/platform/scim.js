import crypto from 'node:crypto';
import { attempt, justStopped, succeeded } from './loginGuard.js';
import { createGroup, deleteGroup, getGroup, groupsOf, membersOf, setMember, updateGroup } from './groups.js';
import { audit, getPlatformSetting, pdb, setPlatformSetting } from './platformDb.js';
import { DIRECTORY as BY, createUser, deleteUser, getUser, getUserByEmail, suspendedHere, updateUser } from './users.js';

/**
 * THE DIRECTORY OF THE COMPANY LOOKS AFTER THE ACCOUNTS (SCIM 2.0, RFC 7643 and 7644).
 *
 * Who is hired has an account here, who leaves loses it the same hour, without anybody remembering. The directory calls
 * these addresses with a key of its own, shown once. That key can do only this: it makes ordinary accounts, suspends
 * them, deletes the ones it made, and says who is in the groups it brought. It never touches an administrator, and never
 * gives a role: what a group opens is decided here.
 */
const KEY = 'security.scim';
const PREFIX = 'scim_';
const USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
const GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group';
const LIST = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
const ERROR = 'urn:ietf:params:scim:api:messages:2.0:Error';
const MOST = 200;
const no = (status, detail, scimType) => Object.assign(new Error(detail), { status, scimType });
const stored = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
const settings = () => getPlatformSetting(KEY, null) || {};

/* ------------------------------------- the key --------------------------------- */

export const scimSettings = () => { const { hash, ...s } = settings(); return { on: !!hash, role: 'viewer', endsWith: null, createdAt: null, usedAt: null, ...s }; };

/** A new key makes the one before useless. @returns the settings, and `key`: the only time it can be read */
export function renewScimKey(actor) {
  const key = PREFIX + crypto.randomBytes(32).toString('base64url');
  setPlatformSetting(KEY, { role: 'viewer', ...settings(), hash: stored(key), endsWith: key.slice(-4), createdAt: Date.now(), usedAt: null });
  audit('security.scim_on', { actor });
  return { ...scimSettings(), key };
}
export function setScimRole(role, actor) {
  if (!['user', 'viewer'].includes(role)) throw no(400, 'The accounts it makes are either user or viewer');
  setPlatformSetting(KEY, { ...settings(), role });
  audit('security.scim_role', { actor, detail: { role } });
  return scimSettings();
}
export function turnOffScim(actor) {
  setPlatformSetting(KEY, { role: scimSettings().role });
  audit('security.scim_off', { actor });
  return scimSettings();
}

/** Is it the directory that is asking? Wrong keys are counted like wrong passwords. */
export function isTheDirectory(header, ip) {
  const s = settings();
  if (!s.hash) throw no(404, 'Not found');
  const key = [`address:${ip}`];
  if (attempt(key)) throw no(429, 'Too many attempts');
  const given = /^Bearer (scim_[\w-]{20,100})$/i.exec(String(header || '').trim())?.[1] ?? '';
  if (!crypto.timingSafeEqual(Buffer.from(stored(given)), Buffer.from(s.hash))) {
    if (justStopped(key[0])) audit('security.scim_stopped', { actor: 'system', detail: { ip } });
    throw no(401, 'This key is not the one of the directory');
  }
  succeeded(key);
  if (!s.usedAt || Date.now() - s.usedAt > 60_000) setPlatformSetting(KEY, { ...s, usedAt: Date.now() });
}

/* ------------------------------------ the people ------------------------------- */

const outside = (id) => pdb.prepare('SELECT external_id FROM users WHERE id = ?').get(id)?.external_id ?? undefined;
const when = (ms) => new Date(ms).toISOString();
const asUser = (u, base) => ({
  schemas: [USER], id: u.id, externalId: outside(u.id), userName: u.email, displayName: u.name || u.email, name: { formatted: u.name || u.email },
  active: u.status !== 'disabled', emails: [{ value: u.email, type: 'work', primary: true }],
  groups: groupsOf(u.id).filter((g) => g.source === 'scim').map((g) => ({ value: g.id, display: g.name })),
  meta: { resourceType: 'User', created: when(u.createdAt), lastModified: when(u.updatedAt), location: `${base}/Users/${u.id}` },
});

const truth = (v) => (typeof v === 'boolean' ? v : /^true$/i.test(v) ? true : /^false$/i.test(v) ? false : undefined);
const nameIn = (b) => b.displayName ?? b.name?.formatted ?? ([b.name?.givenName, b.name?.familyName].filter(Boolean).join(' ') || undefined);

function person(id) {
  const u = getUser(id);
  if (!u) throw no(404, `Resource ${String(id).slice(0, 60)} not found`);
  return u;
}
/** Nobody becomes, or stops being, an administrator from outside. */
function ofTheirs(id) {
  const u = person(id);
  if (u.role === 'admin') throw no(403, 'This account is an administrator of ISL: it is changed only there', 'mutability');
  return u;
}

function changeUser(id, { userName, active, name, externalId }, base) {
  const u = ofTheirs(id);
  // The address is what approvals and changes are signed with: with another one, somebody could approve their own work.
  if (userName !== undefined && String(userName).trim().toLowerCase() !== u.email) throw no(400, 'The address of an account does not change: make a new one', 'mutability');
  if (externalId !== undefined) pdb.prepare('UPDATE users SET external_id = ? WHERE id = ?').run(String(externalId ?? '').slice(0, 300) || null, id);
  const patch = {
    ...(typeof name === 'string' && name.trim() !== u.name ? { name } : {}),
    // Who was suspended by somebody of ISL stays so: a directory says again every hour that everybody is active.
    ...(active === true && u.status === 'disabled' && !suspendedHere(id) ? { status: 'active' } : {}),
    ...(active === false && u.status !== 'disabled' ? { status: 'disabled' } : {}),
  };
  if (Object.keys(patch).length) updateUser(id, patch, BY);
  return asUser(person(id), base);
}

const users = {
  list: () => pdb.prepare('SELECT id FROM users ORDER BY created_at, id').all().map((r) => r.id),
  find: { username: (v) => getUserByEmail(v)?.id, 'emails.value': (v) => getUserByEmail(v)?.id, id: (v) => getUser(v)?.id, externalid: (v) => pdb.prepare('SELECT id FROM users WHERE external_id = ?').get(v)?.id },
  show: (id, base) => asUser(person(id), base),
  add(b, base) {
    const email = String(b.userName ?? '').trim().toLowerCase();
    const at = email.includes('@') ? email : String((b.emails ?? []).find((e) => e?.primary)?.value ?? b.emails?.[0]?.value ?? '').trim().toLowerCase();
    if (getUserByEmail(at)) throw no(409, 'There is already an account with this address', 'uniqueness');
    let u;
    try { u = createUser({ email: at, name: String(nameIn(b) ?? '').slice(0, 120), role: scimSettings().role, status: truth(b.active) === false ? 'disabled' : 'active', source: 'scim', createdBy: BY }); } catch (e) { throw no(400, e.message, 'invalidValue'); }
    if (b.externalId) pdb.prepare('UPDATE users SET external_id = ? WHERE id = ?').run(String(b.externalId).slice(0, 300), u.id);
    return asUser(person(u.id), base);
  },
  put: (id, b, base) => changeUser(id, { userName: b.userName, active: truth(b.active), name: nameIn(b), externalId: b.externalId }, base),
  patch(id, ops, base) {
    const want = {};
    const take = (path, value) => {
      const p = path.toLowerCase();
      if (p === 'active') want.active = truth(value);
      else if (p === 'username' || /^emails\[.*\]\.value$/.test(p)) want.userName = value;
      else if (p === 'displayname' || p === 'name.formatted') want.name = String(value ?? '');
      else if (p === 'externalid') want.externalId = value;
      // What ISL does not keep (a title, a telephone) is no reason to refuse the rest.
    };
    for (const { op, path, value } of ops) {
      if (op === 'remove') { if (/^externalid$/i.test(path ?? '')) want.externalId = null; continue; }
      if (path) take(path, value);
      else if (value && typeof value === 'object') { for (const [k, v] of Object.entries(value)) take(k, v); if (value.name) want.name = nameIn(value); }
    }
    return changeUser(id, want, base);
  },
  /**
   * One it made is deleted. One that was here before is only suspended: it has a history that is not the directory's. The
   * same for one somebody of ISL suspended, or it would be enough to make it again.
   */
  remove(id) {
    ofTheirs(id);
    if (pdb.prepare('SELECT source FROM users WHERE id = ?').get(id).source === 'scim' && !suspendedHere(id)) deleteUser(id, BY);
    else { updateUser(id, { status: 'disabled' }, BY); pdb.prepare('UPDATE users SET external_id = NULL WHERE id = ?').run(id); }
  },
};

/* ------------------------------------ the groups ------------------------------- */

const theirs = (id) => { const g = getGroup(id); if (g?.source !== 'scim') throw no(404, `Resource ${String(id).slice(0, 60)} not found`); return g; };
const asGroup = (g, base) => ({
  schemas: [GROUP], id: g.id, externalId: g.externalId ?? undefined, displayName: g.name,
  members: membersOf(g.id).map((m) => ({ value: m.id, display: m.email, $ref: `${base}/Users/${m.id}` })),
  meta: { resourceType: 'Group', created: when(g.createdAt), lastModified: when(g.updatedAt), location: `${base}/Groups/${g.id}` },
});
/** Everybody is looked for first: half a list is worse than none. */
const idsIn = (list) => [list ?? []].flat().map((m) => person(typeof m === 'string' ? m : m?.value).id);
function onlyThese(id, wanted) {
  const now = membersOf(id).map((m) => m.id);
  for (const m of now) if (!wanted.includes(m)) setMember(null, id, m, false);
  for (const m of wanted) if (!now.includes(m)) setMember(null, id, m, true);
}
const said = (work) => { try { return work(); } catch (e) { throw no(e.status ?? 400, e.message, e.scimType ?? (e.status === 409 ? 'uniqueness' : 'invalidValue')); } };

const groups = {
  list: () => pdb.prepare("SELECT id FROM people_groups WHERE source = 'scim' ORDER BY created_at, id").all().map((r) => r.id),
  find: {
    displayname: (v) => pdb.prepare("SELECT id FROM people_groups WHERE source = 'scim' AND name = ? COLLATE NOCASE").get(v)?.id,
    externalid: (v) => pdb.prepare("SELECT id FROM people_groups WHERE source = 'scim' AND external_id = ?").get(v)?.id,
    id: (v) => (getGroup(v)?.source === 'scim' ? v : undefined),
  },
  show: (id, base) => asGroup(theirs(id), base),
  add: (b, base) => said(() => {
    const members = idsIn(b.members);
    const g = createGroup(null, { name: b.displayName, externalId: b.externalId, source: 'scim' });
    onlyThese(g.id, members);
    return asGroup(getGroup(g.id), base);
  }),
  put: (id, b, base) => said(() => {
    theirs(id);
    const members = idsIn(b.members);
    updateGroup(null, id, { ...(b.displayName !== undefined ? { name: b.displayName } : {}), ...(b.externalId !== undefined ? { externalId: b.externalId } : {}) });
    onlyThese(id, members);
    return asGroup(getGroup(id), base);
  }),
  patch: (id, ops, base) => said(() => {
    theirs(id);
    let members = membersOf(id).map((m) => m.id);
    const patch = {};
    for (const { op, path = '', value } of ops) {
      const one = /^members\[value eq "([^"]+)"\]$/i.exec(path)?.[1];
      if (one) { if (op === 'remove') members = members.filter((m) => m !== one); continue; }
      if (/^members$/i.test(path) || (!path && value?.members)) {
        const list = path ? value : value.members;
        // Taking away whoever is no longer an account must not stop the rest.
        if (op === 'remove') { const out = new Set([list ?? []].flat().map((m) => m?.value ?? m)); members = list === undefined ? [] : members.filter((m) => !out.has(m)); }
        else members = op === 'replace' ? idsIn(list) : [...members, ...idsIn(list)];
      }
      if (/^displayname$/i.test(path)) patch.name = value;
      else if (/^externalid$/i.test(path)) patch.externalId = value;
      else if (!path && value) { if (value.displayName !== undefined) patch.name = value.displayName; if (value.externalId !== undefined) patch.externalId = value.externalId; }
    }
    if (Object.keys(patch).length) updateGroup(null, id, patch);
    onlyThese(id, [...new Set(members)]);
    return asGroup(getGroup(id), base);
  }),
  remove(id) { theirs(id); deleteGroup(null, id); },
};

/* ----------------------------------- the requests ------------------------------ */

const KINDS = { Users: users, Groups: groups };
const kindOf = (name) => { if (!Object.hasOwn(KINDS, name)) throw no(404, 'Not found'); return KINDS[name]; };

function opsOf(body) {
  const ops = body?.Operations;
  if (!Array.isArray(ops) || !ops.length || ops.length > 1000) throw no(400, 'Operations must be a list', 'invalidSyntax');
  return ops.map((o) => {
    const op = String(o?.op ?? '').toLowerCase();
    if (!['add', 'replace', 'remove'].includes(op)) throw no(400, `Unknown operation: ${op.slice(0, 20)}`, 'invalidSyntax');
    return { op, path: typeof o.path === 'string' ? o.path.replace(/^urn:ietf:params:scim:schemas:core:2\.0:(?:User|Group):/i, '') : undefined, value: o.value };
  });
}

export function listResources(name, { filter, startIndex, count, excludedAttributes } = {}, base) {
  const kind = kindOf(name);
  let ids;
  if (filter) {
    const [, by, value] = /^\s*([\w.]+(?:\[type eq "work"\])?(?:\.value)?)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(String(filter)) ?? [];
    const find = by && kind.find[by.toLowerCase().replace('[type eq "work"]', '')];
    if (!find) throw no(400, 'This filter is not supported: only attribute eq "value"', 'invalidFilter');
    ids = [find(value.replace(/\\(.)/g, '$1'))].filter(Boolean);
  } else ids = kind.list();
  const from = Math.max(1, Math.trunc(Number(startIndex)) || 1);
  const most = count === undefined ? MOST : Math.min(MOST, Math.max(0, Math.trunc(Number(count)) || 0));
  const page = ids.slice(from - 1, from - 1 + most).map((id) => kind.show(id, base));
  if (/\bmembers\b/i.test(excludedAttributes ?? '')) for (const g of page) delete g.members;
  return { schemas: [LIST], totalResults: ids.length, startIndex: from, itemsPerPage: page.length, Resources: page };
}
export const showResource = (name, id, base) => kindOf(name).show(id, base);
export const addResource = (name, body, base) => kindOf(name).add(body ?? {}, base);
export const replaceResource = (name, id, body, base) => kindOf(name).put(id, body ?? {}, base);
export const patchResource = (name, id, body, base) => kindOf(name).patch(id, opsOf(body), base);
export const removeResource = (name, id) => kindOf(name).remove(id);

const can = (supported, more = {}) => ({ supported, ...more });
export const describeScim = (what, base) => {
  if (what === 'ServiceProviderConfig') {
    return {
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'], patch: can(true), bulk: can(false, { maxOperations: 0, maxPayloadSize: 0 }), filter: can(true, { maxResults: MOST }),
      changePassword: can(false), sort: can(false), etag: can(false),
      authenticationSchemes: [{ type: 'oauthbearertoken', name: 'Bearer token', description: 'The key made in ISL, under Administration', primary: true }],
      meta: { resourceType: 'ServiceProviderConfig', location: `${base}/ServiceProviderConfig` },
    };
  }
  const types = [['User', '/Users', USER], ['Group', '/Groups', GROUP]];
  const attribute = (name, more = {}) => ({ name, type: 'string', multiValued: false, required: false, caseExact: false, mutability: 'readWrite', returned: 'default', uniqueness: 'none', ...more });
  const lists = {
    ResourceTypes: () => types.map(([id, endpoint, schema]) => ({ schemas: ['urn:ietf:params:scim:schemas:core:2.0:ResourceType'], id, name: id, endpoint, schema, meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/${id}` } })),
    Schemas: () => [
      { id: USER, name: 'User', attributes: [attribute('userName', { required: true, mutability: 'immutable', uniqueness: 'server' }), attribute('displayName'), attribute('externalId', { caseExact: true }), attribute('active', { type: 'boolean' })] },
      { id: GROUP, name: 'Group', attributes: [attribute('displayName', { required: true }), attribute('externalId', { caseExact: true }), attribute('members', { type: 'complex', multiValued: true, subAttributes: [attribute('value', { mutability: 'immutable' })] })] },
    ].map((s) => ({ schemas: ['urn:ietf:params:scim:schemas:core:2.0:Schema'], ...s, meta: { resourceType: 'Schema', location: `${base}/Schemas/${s.id}` } })),
  };
  if (!Object.hasOwn(lists, what)) throw no(404, 'Not found');
  const all = lists[what]();
  return { schemas: [LIST], totalResults: all.length, startIndex: 1, itemsPerPage: all.length, Resources: all };
};
export const asScimError = (err) => ({ schemas: [ERROR], status: String(err.status ?? 500), ...(err.scimType ? { scimType: err.scimType } : {}), detail: err.status ? err.message : 'Something went wrong in ISL' });

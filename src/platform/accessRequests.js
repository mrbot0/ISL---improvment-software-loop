import { emit } from '../bus.js';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { notify } from '../db_iteration.js';
import { CAPABILITIES } from './capabilities.js';
import { called } from './comments.js';
import { audit, pdb } from './platformDb.js';
import { accessOf, can, covers, giveRole, listRoles } from './rbac.js';
import { getUser, listUsers } from './users.js';

/**
 * ASKING FOR A PAGE THAT ONE'S ROLE DOES NOT OPEN.
 *
 * "Ask whoever manages it" is no help to somebody who does not know who that is. The request says who, which page and
 * why, and goes to the people who can say yes: they find it among what waits for them, with the roles that would open
 * that page. Asking gives nothing by itself, and the answer goes through the same rule as any other role (`giveRole`).
 */
pdb.exec(`
CREATE TABLE IF NOT EXISTS access_requests (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  page       TEXT NOT NULL,             -- a tab of pages.js
  need       TEXT NOT NULL,             -- the capability it takes, or 'admin' for the page of who looks after ISL
  why        TEXT,
  ts         INTEGER NOT NULL,
  status     TEXT NOT NULL DEFAULT 'waiting', -- waiting | given | refused
  decided_by TEXT,
  decided_at INTEGER,
  answer     TEXT
);
CREATE INDEX IF NOT EXISTS idx_access_requests ON access_requests(project_id, status);
`);

const ADMIN = 'admin';
const MOST_WAITING = 10; // of one person
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const line = (v, most) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, most) || null;

const has = (user, need) => (need === ADMIN ? user.role === ADMIN : can(ACTIVE_PROJECT_ID, user, need));
/** May this person say yes? What somebody may not do themselves, they cannot give. */
const decides = (user, need) => (need === ADMIN ? user.role === ADMIN : can(ACTIVE_PROJECT_ID, user, 'roles.write') && can(ACTIVE_PROJECT_ID, user, need));

const waitingHere = () => pdb.prepare("SELECT * FROM access_requests WHERE project_id = ? AND status = 'waiting' ORDER BY id").all(ACTIVE_PROJECT_ID);
const settle = (id, status, by, answer = null) => pdb.prepare("UPDATE access_requests SET status = ?, decided_by = ?, decided_at = ?, answer = ? WHERE id = ? AND status = 'waiting'").run(status, by, Date.now(), answer, id).changes;
const forTheAsker = (r) => ({ id: r.id, page: r.page, need: r.need, at: r.ts, status: r.status, answer: r.answer, decidedAt: r.decided_at });

export function askForAccess(user, { page, need, why } = {}) {
  if (!/^[a-z][a-z-]{0,39}$/.test(String(page ?? ''))) throw fail('Say which page.');
  if (need !== ADMIN && !CAPABILITIES.includes(need)) throw fail('Say which page.');
  if (has(user, need)) throw fail('You can open this page already: load it again.', 409);
  const mine = waitingHere().filter((r) => r.user_id === user.id);
  const same = mine.find((r) => r.need === need);
  if (same) return forTheAsker(same);
  if (mine.length >= MOST_WAITING) throw fail('Ten of your requests are waiting for an answer already.', 409);
  const said = line(why, 500);
  const { lastInsertRowid } = pdb.prepare('INSERT INTO access_requests (user_id, project_id, page, need, why, ts) VALUES (?, ?, ?, ?, ?, ?)').run(user.id, ACTIVE_PROJECT_ID, page, need, said, Date.now());
  audit('access.asked', { actor: user.email, target: page, detail: { needs: need, projectId: ACTIVE_PROJECT_ID } });
  for (const u of listUsers()) if (u.status === 'active' && u.id !== user.id && decides(u, need)) notify({ kind: 'access', severity: 'info', title: `${called(user)} asks to open a page`, body: said, link: 'inbox', forUser: u.id });
  emit('inbox.changed', {});
  return forTheAsker(pdb.prepare('SELECT * FROM access_requests WHERE id = ?').get(lastInsertRowid));
}

/** The last thing this person asked here for each page, and how it ended. */
export function myRequests(user) {
  const last = new Map(pdb.prepare('SELECT * FROM access_requests WHERE project_id = ? AND user_id = ? ORDER BY id').all(ACTIVE_PROJECT_ID, user.id).map((r) => [r.need, forTheAsker(r)]));
  return [...last.values()];
}

/** Which roles would open it, among the ones this person may give: first the one that allows least. `loses` is how much of what they can do now would go. */
function rolesThatOpen(decider, asker, need) {
  const now = accessOf(ACTIVE_PROJECT_ID, asker).capabilities;
  return listRoles().filter((r) => r.capabilities.includes(need) && covers(ACTIVE_PROJECT_ID, decider, r.capabilities))
    .map((r) => ({ id: r.id, name: r.name, builtIn: !!r.builtIn, much: r.capabilities.length, loses: now.filter((c) => !r.capabilities.includes(c)).length }))
    .sort((a, b) => a.much - b.much)
    .map(({ id, name, builtIn, loses }) => ({ id, name, builtIn, loses }));
}

/** The requests this person can answer, as entries of what waits for them. One that was satisfied elsewhere is over. */
export function requestsFor(user) {
  return waitingHere().flatMap((r) => {
    const who = getUser(r.user_id);
    if (!who || who.status !== 'active') return [];
    if (has(who, r.need)) { settle(r.id, 'given', null); return []; }
    if (who.id === user.id || !decides(user, r.need)) return [];
    const name = called(who);
    return [{
      id: `access:${r.id}`, kind: 'access', level: 'soon', title: `${name} asks to open a page`, key: '{name} asks to open a page', vars: { name }, detail: r.why, at: r.ts, to: 'inbox', forUser: null,
      request: { id: r.id, page: r.page, need: r.need, person: { id: who.id, name }, roles: r.need === ADMIN ? [] : rolesThatOpen(user, who, r.need) },
    }];
  });
}

/** @param {string|null} answer.role  the role to give, or null to say no */
export function answerRequest(user, id, { role = null, until = null, answer = '' } = {}) {
  const r = pdb.prepare('SELECT * FROM access_requests WHERE id = ? AND project_id = ?').get(Number(id), ACTIVE_PROJECT_ID);
  const who = r && getUser(r.user_id);
  if (!who || who.id === user.id || !decides(user, r.need)) throw fail('This request is no longer there.', 404);
  if (r.status !== 'waiting') throw fail('Somebody has already answered this request.', 409);
  const said = line(answer, 500);
  if (role !== null) {
    if (r.need === ADMIN) throw fail('This page is opened from the account of this person, in the administration.');
    if (!rolesThatOpen(user, who, r.need).some((x) => x.id === role)) throw fail('This role does not open that page, or you cannot give it.');
    giveRole(ACTIVE_PROJECT_ID, user, who, role, { until });
  }
  settle(r.id, role === null ? 'refused' : 'given', user.email, said);
  audit(role === null ? 'access.refused' : 'access.given', { actor: user.email, target: who.email, detail: { page: r.page, needs: r.need, ...(role ? { role } : {}) } });
  notify({ kind: 'access', severity: 'info', title: role === null ? 'Your request to open a page was refused' : 'You can open the page you asked for', body: said, link: r.page, forUser: who.id });
  emit('access.changed', { forUser: who.id });
  emit('inbox.changed', {});
  return { answered: true };
}

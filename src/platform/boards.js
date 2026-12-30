import crypto from 'node:crypto';
import { audit, pdb } from './platformDb.js';
import { NOBODY, checkedShare, inWords, isShared, reaches } from './sharing.js';
import { getUser, whenSomebodyLeaves } from './users.js';
import { ofField } from '../core/ofField.js';

/**
 * THE DASHBOARDS PEOPLE PUT TOGETHER.
 *
 * One is a name and a list of panels in an order. It belongs to who made it, who alone changes it; whoever else sees it
 * can make a copy of their own. An administrator looks after the shared ones too, so that one does not stay as it is for
 * ever when its author leaves. One that was never shared is nobody else's business, and goes away with its author.
 */
pdb.exec(`
CREATE TABLE IF NOT EXISTS boards (
  id         TEXT PRIMARY KEY,
  owner_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  name       TEXT NOT NULL,
  panels     TEXT NOT NULL DEFAULT '[]',
  shared     TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_boards_owner ON boards(owner_id);
`);

const MOST_BOARDS = 50; // for one person
const MOST_PANELS = 24;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const read = (text, usual) => { try { return JSON.parse(text) ?? usual; } catch { return usual; } };
const PANEL = /^[a-z][a-z0-9-]{0,30}$/;

/** Which panels exist is known by the pages: here a name only has to look like one. The same panel twice says nothing more. */
function checkedPanels(asked) {
  if (!Array.isArray(asked)) throw fail('A dashboard needs its panels.');
  const seen = new Set();
  const panels = asked.filter((p) => typeof p?.id === 'string' && PANEL.test(p.id) && !seen.has(p.id) && seen.add(p.id)).map((p) => ({ id: p.id, wide: p.wide === true }));
  if (!panels.length) throw fail('Choose at least one panel.');
  if (panels.length > MOST_PANELS) throw fail('A dashboard holds 24 panels at most.');
  return panels;
}
function checkedName(asked) {
  const name = String(asked ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) throw ofField('name', fail('Give the dashboard a name.'));
  return name;
}

const rowTo = (r) => r && { id: r.id, ownerId: r.owner_id, name: r.name, panels: read(r.panels, []), shared: { ...NOBODY, ...read(r.shared, {}) }, createdAt: r.created_at, updatedAt: r.updated_at, updatedBy: r.updated_by };
const mayChange = (user, b) => b.ownerId === user.id || (user.role === 'admin' && isShared(b.shared));
const sees = (user, projectId) => { const reached = reaches(user, projectId); return (b) => mayChange(user, b) || reached(b.shared); };
const seenBy = (user, b) => {
  const owner = b.ownerId === user.id ? null : getUser(b.ownerId);
  return { id: b.id, name: b.name, panels: b.panels, updatedAt: b.updatedAt, mine: b.ownerId === user.id, owner: owner ? owner.name || owner.email : null, mayChange: mayChange(user, b), shared: mayChange(user, b) ? inWords(user, b.shared) : { ...NOBODY, everyone: b.shared.everyone } };
};

const get = (id) => rowTo(pdb.prepare('SELECT * FROM boards WHERE id = ?').get(String(id ?? '')));
/** One that is not for this person is, for them, one that is not there. */
function known(user, id, projectId) {
  const b = get(id);
  if (!b || !sees(user, projectId)(b)) throw fail('This dashboard is no longer there.', 404);
  return b;
}
function toChange(user, id, projectId) {
  const b = known(user, id, projectId);
  if (!mayChange(user, b)) throw fail('Only who made this dashboard can change it. You can make a copy of your own.', 403);
  return b;
}

/** Their own first, then the ones shared with them, by name. */
export function listBoards(user, projectId) {
  return pdb.prepare('SELECT * FROM boards ORDER BY name COLLATE NOCASE').all().map(rowTo).filter(sees(user, projectId)).map((b) => seenBy(user, b)).sort((a, b) => b.mine - a.mine);
}

export function createBoard(user, { name, panels, shared } = {}, projectId) {
  if (pdb.prepare('SELECT COUNT(*) AS n FROM boards WHERE owner_id = ?').get(user.id).n >= MOST_BOARDS) throw fail('You have 50 dashboards already: delete one you no longer use.', 409);
  const id = crypto.randomBytes(9).toString('hex');
  const share = checkedShare(user, shared);
  pdb.prepare('INSERT INTO boards (id, owner_id, name, panels, shared, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, user.id, checkedName(name), JSON.stringify(checkedPanels(panels)), JSON.stringify(share), Date.now(), Date.now(), user.email);
  if (isShared(share)) audit('board.shared', { actor: user.email, target: checkedName(name), detail: share });
  return seenBy(user, known(user, id, projectId));
}

/** @param {number} [patch.updatedAt] the one that was read: if somebody changed it since, nothing is written over their work */
export function updateBoard(user, id, patch = {}, projectId) {
  const b = toChange(user, id, projectId);
  if (patch.updatedAt !== undefined && patch.updatedAt !== b.updatedAt) throw fail('Somebody changed this dashboard in the meantime. Open it again to see how it is now.', 409);
  const name = patch.name === undefined ? b.name : checkedName(patch.name);
  const panels = patch.panels === undefined ? b.panels : checkedPanels(patch.panels);
  const shared = patch.shared === undefined ? b.shared : checkedShare(user, patch.shared, b.shared);
  pdb.prepare('UPDATE boards SET name = ?, panels = ?, shared = ?, updated_at = ?, updated_by = ? WHERE id = ?').run(name, JSON.stringify(panels), JSON.stringify(shared), Math.max(Date.now(), b.updatedAt + 1), user.email, b.id);
  if (JSON.stringify(shared) !== JSON.stringify(b.shared)) audit('board.shared', { actor: user.email, target: name, detail: shared });
  return seenBy(user, get(b.id));
}

export function deleteBoard(user, id, projectId) {
  const b = toChange(user, id, projectId);
  pdb.prepare('DELETE FROM boards WHERE id = ?').run(b.id);
  if (isShared(b.shared)) audit('board.deleted', { actor: user.email, target: b.name });
  return { deleted: true };
}

// The ones they kept for themselves go with them. The shared ones stay, and an administrator looks after them.
whenSomebodyLeaves((uid) => pdb.prepare('SELECT * FROM boards WHERE owner_id = ?').all(uid).map(rowTo).filter((b) => !isShared(b.shared)).forEach((b) => pdb.prepare('DELETE FROM boards WHERE id = ?').run(b.id)));

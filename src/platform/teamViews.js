import crypto from 'node:crypto';
import { audit, pdb } from './platformDb.js';
import { checkedShare, inWords, isShared, NOBODY, reaches } from './sharing.js';
import { getUser } from './users.js';
import { ofField } from '../core/ofField.js';

/**
 * PAGES WITH THEIR FILTERS, UNDER A NAME, FOR MORE THAN ONE PERSON.
 *
 * The ones somebody keeps for themselves are in their preferences. These are given to everybody, to a role or to a
 * group: "the reviews of the payments" is the same list for the whole team, and is written once. What is shared is the
 * address and not what is in the page: whoever opens it sees what their role lets them see. When who shared one leaves,
 * the others go on using it, and an administrator looks after it.
 */
pdb.exec(`
CREATE TABLE IF NOT EXISTS team_views (
  id         TEXT PRIMARY KEY,
  owner_id   TEXT REFERENCES users(id) ON DELETE SET NULL,
  name       TEXT NOT NULL,
  address    TEXT NOT NULL,
  shared     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_team_views_owner ON team_views(owner_id);
`);

const MOST = 50; // for one person
/** A page of ISL and its filters: never an address of somewhere else. */
const ADDRESS = /^[a-z][a-z0-9-]{0,39}(\/[a-z0-9-]{1,40})?(\?[^\s#<>"'\\]{0,800})?$/i;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const share = (r) => ({ ...NOBODY, ...JSON.parse(r.shared) });
const mayChange = (user, r) => r.owner_id === user.id || user.role === 'admin';
function seenBy(user, r) {
  const owner = r.owner_id === user.id ? null : getUser(r.owner_id);
  const s = share(r);
  return { id: r.id, name: r.name, to: r.address, mine: r.owner_id === user.id, owner: owner ? owner.name || owner.email : null, mayChange: mayChange(user, r), shared: mayChange(user, r) ? inWords(user, s) : { ...NOBODY, everyone: s.everyone } };
}

export function listTeamViews(user, projectId) {
  const reached = reaches(user, projectId);
  return pdb.prepare('SELECT * FROM team_views ORDER BY name COLLATE NOCASE').all().filter((r) => r.owner_id === user.id || reached(share(r)) || user.role === 'admin').map((r) => seenBy(user, r));
}

/** The same name again, from the same person, is the same view put right. */
export function saveTeamView(user, { name: asked, to, shared } = {}) {
  const name = String(asked ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) throw ofField('name', fail('Give this view a name.'));
  if (!ADDRESS.test(String(to ?? ''))) throw fail('This is not the address of a page.');
  const was = pdb.prepare('SELECT * FROM team_views WHERE owner_id = ? AND name = ? COLLATE NOCASE').get(user.id, name);
  const s = checkedShare(user, shared, was ? share(was) : undefined);
  if (!isShared(s)) throw fail('Choose who sees it.');
  if (!was && pdb.prepare('SELECT COUNT(*) AS n FROM team_views WHERE owner_id = ?').get(user.id).n >= MOST) throw fail('You have shared 50 views already: take away one that is not used.', 409);
  const id = was?.id ?? crypto.randomBytes(9).toString('hex');
  pdb.prepare('INSERT INTO team_views (id, owner_id, name, address, shared, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, address = excluded.address, shared = excluded.shared').run(id, user.id, name, String(to), JSON.stringify(s), Date.now());
  audit('view.shared', { actor: user.email, target: name, detail: s });
  return seenBy(user, pdb.prepare('SELECT * FROM team_views WHERE id = ?').get(id));
}

export function removeTeamView(user, id, projectId) {
  const r = pdb.prepare('SELECT * FROM team_views WHERE id = ?').get(String(id));
  if (!r || !(mayChange(user, r) || reaches(user, projectId)(share(r)))) throw fail('This view is no longer there.', 404);
  if (!mayChange(user, r)) throw fail('Only who shared this view can take it away.', 403);
  pdb.prepare('DELETE FROM team_views WHERE id = ?').run(r.id);
  audit('view.removed', { actor: user.email, target: r.name });
  return { removed: true };
}

import fs from 'node:fs';
import { projectDbPath } from '../config.js';
import { db } from '../db.js';
import { bus } from '../bus.js';
import { log } from '../logger.js';
import { openDatabase } from '../sqlite.js';
import { databasesNow } from './closeDatabases.js';
import { environmentInVault, refresh, troubleOf, vaultStatus } from '../core/vault.js';
import { audit, getPlatformSetting, pdb } from './platformDb.js';
import { listProjects } from './projects.js';
import { aboutTheKey, doneWithTheKeysBefore, isInVault, isLost, referenceIn, withTheNewKey } from './secretBox.js';

/**
 * EVERY SECRET ISL KEEPS: where it is, and what is done to all of them together.
 *
 * Who reads a new secret from the box has to add its column here (a test looks): otherwise it would stay closed with the
 * old key when the key changes, and would not be read again when the vault changes it.
 */
const lg = log.for('secrets');
export const PLACES = {
  platform: [['platform_settings', 'value'], ['users', 'totp_secret'], ['push_devices', 'address'], ['projects', 'brief']],
  project: [['trackers', 'token'], ['webhooks', 'url'], ['webhooks', 'secret']],
};
const has = (at, table, column) => at.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(column);
/** The rows of one database that hold something closed, or a place in the vault. */
function* rowsOf(at, places) {
  for (const [table, column] of places) {
    if (!has(at, table, column)) continue;
    for (const r of at.prepare(`SELECT rowid AS row, ${column} AS text FROM ${table} WHERE ${column} LIKE '%sealed:v1:%' OR ${column} LIKE '%vault:v1:%'`).all()) yield { table, column, ...r };
  }
}

/* --------------------------------- from the vault --------------------------------- */

const POINTS = /vault:v1:[\w-]{43}:[\w./#-]+/g;
const pointsIn = (at, places) => [...rowsOf(at, places)].flatMap((r) => r.text.match(POINTS) ?? []).map(referenceIn).filter(Boolean);
/** What each project has in its own database. One that cannot be opened is said in the log. */
function inEachProject(look, options) {
  const missed = [];
  for (const p of listProjects({ includeArchived: true })) {
    const file = projectDbPath(p.id);
    if (!fs.existsSync(file)) continue;
    let at;
    try { at = openDatabase(file, options); look(at, p); } catch (err) { missed.push(p); lg.error(`the secrets of ${p.name} were not looked at: ${err.message}`); } finally { at?.close(); }
  }
  return missed;
}
/** @param {{everywhere?: boolean}} o  of every project, for who looks at the page; otherwise of the one that is open */
export function readAgain({ everywhere = false } = {}) {
  const list = pointsIn(pdb, PLACES.platform);
  if (everywhere) inEachProject((at) => list.push(...pointsIn(at, PLACES.project)), { readOnly: true });
  else try { list.push(...pointsIn(db, PLACES.project)); } catch { /* no project is open */ }
  return refresh(list);
}

const EVERY_MS = 5 * 60_000;
/**
 * Read when ISL starts and when another project is opened, so that who needs one finds it; and every five minutes, for
 * those that changed. A vault that does not answer does not hold ISL: who needs a secret of it asks again.
 */
export function startVault() {
  const go = () => readAgain().catch((err) => lg.error(`the vault was not read: ${err.message}`));
  bus.on('event', (e) => { if (/^project\.(activated|switched|opened)$/.test(e.type)) go(); });
  setInterval(go, EVERY_MS).unref();
  return Promise.race([go(), new Promise((done) => { setTimeout(done, 5000).unref(); })]);
}

/* ------------------------------------ for the page ------------------------------------ */

const how = (kept) => (isInVault(kept) ? { where: 'vault', reference: referenceIn(kept), error: referenceIn(kept) ? troubleOf(referenceIn(kept)) : 'it was not ISL that wrote it there' } : { where: 'here', lost: isLost(kept) });
function listed() {
  const list = [];
  const add = (kind, name, kept, project = null) => { if (kept) list.push({ kind, name, project, ...how(kept) }); };
  add('mail', getPlatformSetting('mail.server', null)?.host ?? null, getPlatformSetting('mail.server', null)?.password);
  add('sign-in', getPlatformSetting('security.sso', null)?.name ?? null, getPlatformSetting('security.sso', null)?.secret);
  for (const d of getPlatformSetting('forwarding', []) || []) add('forwarding', d.name, d.key);
  // `*`: the database of a project nobody opened since the last update may still miss a column.
  inEachProject((at, p) => {
    if (has(at, 'trackers', 'token')) for (const r of at.prepare('SELECT * FROM trackers ORDER BY id').all()) add('connection', `${r.kind} · ${r.place}`, r.token, p.name);
    if (has(at, 'webhooks', 'url')) for (const r of at.prepare('SELECT * FROM webhooks ORDER BY id').all()) {
      const name = r.name || r.kind || 'webhook';
      if (r.kind !== 'email') add('message', name, r.url, p.name);
      add('signature', name, r.secret, p.name);
    }
  }, { readOnly: true });
  return list;
}
export const secretsNow = () => ({ key: aboutTheKey(), databases: databasesNow(), vault: vaultStatus(), environment: environmentInVault(), secrets: listed() });

/* ------------------------------------ another key ------------------------------------ */

function closeAgain(at, places, where) {
  let done = 0;
  for (const { table, column, row, text } of [...rowsOf(at, places)]) {
    const next = withTheNewKey(text, where);
    if (next !== text) done += Number(at.prepare(`UPDATE ${table} SET ${column} = ? WHERE rowid = ? AND ${column} = ?`).run(next, row, text).changes);
  }
  return done;
}

/**
 * When the key is another one, everything the old one closed is closed again with the new one, in every database. Once for
 * each: after that the old key is worth nothing there, wherever it is still written.
 * @param {{putBack?: string[]}} o  the databases that have just come back from a backup: they can be from the time of the old key
 */
export function closeWithTheNewKey({ putBack = [] } = {}) {
  if (!aboutTheKey().before && !(aboutTheKey().over && putBack.length)) return null;
  const where = (database) => ({ database, putBack: putBack.includes(database) });
  let secrets = closeAgain(pdb, PLACES.platform, where('platform'));
  const left = inEachProject((at, p) => { secrets += closeAgain(at, PLACES.project, where(p.id)); });
  doneWithTheKeysBefore(left.map((p) => p.id), putBack); // those are tried again at the next start
  const missed = left.map((p) => p.name);
  if (secrets) audit('secrets.key_changed', { detail: { secrets, ...(missed.length ? { missed } : {}) } });
  if (!missed.length) lg.info(`${secrets ? `${secrets} secrets are closed with the new key` : 'every secret is closed with the new key'}: ${aboutTheKey().file ? 'secret.key in the data folder' : 'ISL_SECRET_KEY_BEFORE'} is only needed for the backups made before`);
  return { secrets, missed };
}

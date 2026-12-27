import crypto from 'node:crypto';
import { columnsOf, listDatabases, quoted, tableNames } from './dbExplorer.js';
import { openDatabase } from '../sqlite.js';
import { audit } from './platformDb.js';
import { deleteUser, getUser } from './users.js';

/**
 * WHAT ISL KNOWS ABOUT A PERSON: a copy of it for them, and taking their name away from it (GDPR, articles 15, 17 and 20).
 *
 * People are written in many places, by their address or by the id of their account: who approved, who asked, who was
 * given a role. A list of those places would be out of date the day somebody adds a table. So every database is read, and
 * every column that holds exactly this person counts.
 *
 * The record of who did what is a chain: changing one row of it breaks the proof that the others were not changed. It
 * keeps the names until its own retention ends (`retention.js`), which is what the law allows for a record like that, and
 * whoever asks is told. The history of git is not ISL's, and copies of the databases are as old as the day they were made.
 */
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const MOST_ROWS = 10_000; // for each table
/** What says something happened, and is not the work itself: a project can have been closed to this person since. */
const PLAIN = /^(id|status|decision|verdict|kind|action|type|state)$/i;

const isText = (c) => !c.hidden && (!c.type || /char|text|clob/i.test(c.type));
const isChained = (columns) => columns.some((c) => c.name === 'row_hash');
/** A few keep a little JSON beside what happened, with an address in it now and then. */
const isDetail = (c) => c.name === 'detail';

/** Every table of a database with the columns this person can be in. */
const placesIn = (db) => tableNames(db).map((table) => { const columns = columnsOf(db, table); return { table, columns, texts: columns.filter(isText) }; }).filter((t) => t.texts.length);

function rowsAbout(db, { email, id }, { whole }) {
  const found = {};
  for (const { table, columns, texts } of placesIn(db)) {
    const where = texts.map((c) => `${quoted(c.name)} IN (?, ?)${isDetail(c) ? ` OR instr(${quoted(c.name)}, ?)` : ''}`).join(' OR ');
    const values = texts.flatMap((c) => [email, id, ...(isDetail(c) ? [JSON.stringify(email)] : [])]);
    const shown = columns.filter((c) => !c.hidden).map((c) => quoted(c.name)).join(', ');
    const rows = db.prepare(`SELECT ${shown} FROM ${quoted(table)} WHERE ${where} LIMIT ${MOST_ROWS}`).all(...values);
    if (!rows.length) continue;
    found[table] = whole ? rows : rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => typeof v === 'number' || v === email || v === id || PLAIN.test(k))));
  }
  return found;
}

function through(readOnly, work) {
  for (const d of listDatabases()) {
    if (!d.exists) continue;
    const db = openDatabase(d.path, { readOnly });
    try { work(db, d); } finally { db.close(); }
  }
}

/** Everything about one person, to be read by them. Never a fingerprint of a password, a key or a token. */
export function dataAbout(uid, { actor }) {
  const person = getUser(uid);
  if (!person) throw fail('Unknown user', 404);
  const platform = {};
  const projects = [];
  through(true, (db, d) => {
    const found = rowsAbout(db, person, { whole: !d.project });
    if (!d.project) Object.assign(platform, found);
    else if (Object.keys(found).length) projects.push({ project: d.project, name: d.label.replace(/ — project data$/, ''), records: found });
  });
  audit('user.data_copied', { actor, target: person.email });
  return {
    about: { id: person.id, email: person.email, name: person.name, kind: person.role, createdAt: new Date(person.createdAt).toISOString() },
    madeAt: new Date().toISOString(),
    notes: [
      'Passwords, keys and session tokens are never kept in a form that can be read, so they are not here.',
      'From the projects there is what was done, when, and where: not the code.',
      'Times are milliseconds since 1970-01-01 UTC.',
    ],
    platform, projects,
  };
}

/**
 * The account goes, and its name everywhere it can be changed becomes one that says nothing. Always the same for the same
 * account: who approved what stays one person, and an attempt that stopped half way can be made again.
 */
export function erasePerson(uid, { actor }) {
  const person = getUser(uid);
  if (!person) throw fail('Unknown user', 404);
  const nobody = `removed-${crypto.createHash('sha256').update(person.id).digest('hex').slice(0, 12)}`;
  let changed = 0;
  let kept = 0;
  // The account itself goes last: until then all this can be asked again.
  const rename = (db, { skipUsers }) => {
    for (const { table, columns, texts } of placesIn(db)) {
      if (skipUsers && table === 'users') continue;
      if (isChained(columns)) {
        kept += db.prepare(`SELECT COUNT(*) AS n FROM ${quoted(table)} WHERE ${texts.map((c) => `${quoted(c.name)} IN (?, ?)`).join(' OR ')}`).get(...texts.flatMap(() => [person.email, person.id])).n;
        continue;
      }
      for (const c of texts) {
        changed += Number(db.prepare(`UPDATE ${quoted(table)} SET ${quoted(c.name)} = ? WHERE ${quoted(c.name)} = ?`).run(nobody, person.email).changes);
        if (isDetail(c)) changed += Number(db.prepare(`UPDATE ${quoted(table)} SET ${quoted(c.name)} = replace(${quoted(c.name)}, ?, ?) WHERE instr(${quoted(c.name)}, ?)`).run(JSON.stringify(person.email), JSON.stringify(nobody), JSON.stringify(person.email)).changes);
      }
    }
  };
  through(false, (db, d) => {
    db.exec('BEGIN IMMEDIATE');
    try { rename(db, { skipUsers: !d.project }); db.exec('COMMIT'); } catch (e) {
      db.exec('ROLLBACK');
      throw fail(`Nothing was deleted yet: "${d.label}" could not be changed (${e.message}). Try again.`, 503);
    }
  });
  deleteUser(uid, actor, { as: nobody });
  audit('user.erased', { actor, target: nobody, detail: { changed, kept } });
  return { erased: true, as: nobody, changed, kept };
}

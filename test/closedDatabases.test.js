import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { databaseKey, markOf } from '../src/closedDatabase.js';
import { boxFor } from '../src/keep/blocks.js';
import { bring, copier, readCopy } from '../src/keep/copy.js';
import { whichData } from '../src/keep/decide.js';
import { closeDatabases, databasesNow } from '../src/platform/closeDatabases.js';
import { sha256Of } from '../src/platform/restore.js';
import { lookAgain, openDatabase } from '../src/sqlite.js';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-closed-'));
after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const folder = (name) => { const d = path.join(home, name); fs.mkdirSync(d, { recursive: true }); return d; };
const [KEY, OTHER] = ['the key of the databases', 'another key, just as long'];
/** @param {string} now @param {string} [before] */
const withKeys = (now, before = '') => { process.env.ISL_DATABASE_KEY = now; process.env.ISL_DATABASE_KEY_BEFORE = before; };
const quiet = { say: () => {} };
const words = (file) => { lookAgain(file); const d = openDatabase(file, { readOnly: true }); try { return d.prepare('SELECT x FROM t ORDER BY rowid').all().map((r) => r.x); } finally { d.close(); } };
const onDisk = (dir) => Buffer.concat(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => fs.readFileSync(path.join(e.parentPath, e.name))));

test('nothing of an encrypted database is on the disk in clear text, not even while it is written', () => {
  withKeys(KEY);
  const file = path.join(folder('one'), 'platform.db');
  const db = openDatabase(file);
  db.exec('CREATE TABLE t (x TEXT)');
  const add = db.prepare('INSERT INTO t VALUES (?)');
  for (let i = 0; i < 50; i++) add.run(`a sentence nobody should find ${i}`);
  assert.ok(fs.statSync(`${file}-wal`).size > 0, 'part of it is still in the journal');
  for (const text of ['a sentence nobody', 'CREATE TABLE', 'SQLite format']) assert.equal(onDisk(path.dirname(file)).includes(text), false, text);
  db.close();
  for (const text of ['a sentence nobody', 'CREATE TABLE', 'SQLite format']) assert.equal(onDisk(path.dirname(file)).includes(text), false, text);
  assert.throws(() => { const d = new DatabaseSync(file); try { d.prepare('SELECT * FROM t').all(); } finally { d.close(); } }, /not a database/);

  // The first page, opened by hand as SQLCipher 4 describes it: AES-256 in blocks, and a signature with a key of its own.
  const page = fs.readFileSync(file).subarray(0, 4096);
  const [salt, body, iv, said] = [page.subarray(0, 16), page.subarray(16, 4016), page.subarray(4016, 4032), page.subarray(4032, 4096)];
  const signing = crypto.pbkdf2Sync(databaseKey(), salt.map((b) => b ^ 0x3a), 2, 32, 'sha512');
  assert.deepEqual(crypto.createHmac('sha512', signing).update(body).update(iv).update(Buffer.from([1, 0, 0, 0])).digest(), Buffer.from(said));
  const d = crypto.createDecipheriv('aes-256-cbc', databaseKey(), iv).setAutoPadding(false);
  assert.match(Buffer.concat([d.update(body), d.final()]).toString('latin1'), /CREATE TABLE t \(x TEXT\)/);

  // One byte is changed: it is noticed.
  const all = fs.readFileSync(file); all[5000] ^= 1; fs.writeFileSync(file, all);
  assert.throws(() => words(file), (err) => [11, 26].includes(err.errcode));
});

test('it answers like the SQLite of Node', () => {
  withKeys('');
  const clear = openDatabase(path.join(folder('like'), 'clear.db'));
  withKeys(KEY);
  const closed = openDatabase(path.join(folder('like'), 'closed.db'));
  const plain = (x) => (x instanceof Uint8Array ? [...x] : Array.isArray(x) ? x.map(plain) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, plain(v)])) : x);
  const says = (work) => { try { return plain(work()); } catch (err) { return { wrong: err.errcode & 0xff }; } };
  for (const [name, ask] of Object.entries({
    'a table': (db) => db.exec('CREATE TABLE p (id INTEGER PRIMARY KEY, a TEXT UNIQUE, b BLOB); CREATE TABLE c (p INTEGER NOT NULL REFERENCES p(id) ON DELETE CASCADE)'),
    'a row': (db) => db.prepare('INSERT INTO p (a, b) VALUES (?, ?)').run('one', Buffer.from([1, 2])),
    'a name for each value': (db) => db.prepare('INSERT INTO p (a, b) VALUES ($a, $b)').run({ a: 'two', b: null }),
    'bytes that are not a Buffer': (db) => db.prepare('INSERT INTO p (a, b) VALUES (?, ?)').run('three', new Uint8Array([9])),
    'one value in two places': (db) => db.prepare('SELECT id FROM p WHERE substr(a, 1, length(?1)) = ?1 ORDER BY id').all('t'),
    'the same, to write': (db) => db.prepare('UPDATE p SET a = ?2 || a WHERE a = ?1 OR b = ?1').run('two', '').changes,
    'the bytes again': (db) => db.prepare('SELECT b FROM p ORDER BY id').all(),
    'a row that is not there': (db) => [db.prepare('SELECT * FROM p WHERE id = ?').get(99) === undefined],
    'a write that gives back': (db) => db.prepare('UPDATE p SET a = ? WHERE id = ? RETURNING id, a').all('four', 3),
    'a write whose answer nobody reads': (db) => db.prepare('UPDATE p SET a = ? WHERE id = ? RETURNING id').run('five', 3).changes,
    'a write that is asked for rows': (db) => db.prepare('UPDATE p SET a = a').all(),
    'the same value twice': (db) => db.prepare('INSERT INTO p (a) VALUES (?)').run('one'),
    'a row of nobody': (db) => db.prepare('INSERT INTO c VALUES (77)').run(),
    'the names of the columns': (db) => db.prepare('SELECT id, a AS b FROM p').columns().map((c) => c.name),
    'one at a time': (db) => { const seen = []; for (const r of db.prepare('SELECT id FROM p ORDER BY id').iterate()) { seen.push(r.id); if (seen.length === 2) break; } db.exec('CREATE TABLE later (x)'); return seen; },
    'a mistake': (db) => db.prepare('SELECT nothing FROM nowhere'),
    'words that are searched': (db) => { db.exec("CREATE VIRTUAL TABLE f USING fts5 (x); INSERT INTO f VALUES ('the price of a thing')"); return db.prepare("SELECT x FROM f WHERE f MATCH 'price'").all(); },
  })) assert.deepEqual(says(() => ask(closed)), says(() => ask(clear)), name);

  // What each connection is told, and what it is never told: the two are not born equal.
  for (const lasting of [true, false]) {
    withKeys('');
    const [a, b] = ['clear.db', 'closed.db'].map((f) => { const d = openDatabase(path.join(home, 'like', f), { lasting }); const r = Object.fromEntries(['journal_mode', 'synchronous', 'foreign_keys', 'busy_timeout', 'recursive_triggers'].map((p) => [p, Object.values(d.prepare(`PRAGMA ${p}`).get())[0]])); d.close(); withKeys(KEY); return r; });
    assert.deepEqual(b, a); assert.equal(b.synchronous, lasting ? 2 : 1, 'the record of who did what is on the disk before the next line');
  }

  // Another program is writing: the same number says to try again.
  closed.exec('BEGIN IMMEDIATE');
  const second = openDatabase(path.join(home, 'like', 'closed.db'));
  second.exec('PRAGMA busy_timeout = 0');
  assert.throws(() => second.exec('BEGIN IMMEDIATE'), (err) => err.errcode === 5);
  closed.exec('ROLLBACK');
  for (const db of [second, closed, clear]) db.close();
});

/** What there can be in the folder of ISL, all of it in clear text. */
function oldData(dir) {
  const make = (name, x) => { const f = path.join(dir, name); fs.mkdirSync(path.dirname(f), { recursive: true }); const d = new DatabaseSync(f); d.exec('PRAGMA journal_mode = WAL; PRAGMA user_version = 7; CREATE TABLE t (x TEXT)'); d.prepare('INSERT INTO t VALUES (?)').run(x); d.close(); return f; };
  const of = { platform: make('platform.db', 'secret of the platform'), project: make('projects/shop/agents.db', 'secret of the project'), backup: make('backups/2026-01-01T00-00-00-auto/platform.db', 'secret of the backup'), aside: make('aside/2026/projects/shop/agents.db', 'secret put aside'), begun: make('backups/.2026-01-02T00-00-00-auto.part/platform.db', 'secret of a backup that was not finished'), theirs: make('projects/shop/code/their.db', 'not of ISL') };
  fs.writeFileSync(path.join(path.dirname(of.backup), 'backup.json'), JSON.stringify({ kind: 'auto', files: [{ id: 'platform', file: 'platform.db', bytes: 1, sha256: sha256Of(of.backup) }] }));
  fs.mkdirSync(path.join(dir, 'archive'));
  fs.writeFileSync(path.join(dir, 'archive/audit-1-2.jsonl'), '{"id":1,"who":"secret of the record"}\n{"id":2}\n');
  fs.mkdirSync(path.join(dir, 'aside/2026/archive'));
  fs.writeFileSync(path.join(dir, 'aside/2026/archive/audit-0-0.jsonl'), '{"id":0,"who":"secret of the record put aside"}\n');
  fs.writeFileSync(path.join(dir, 'archive/egress-1-1.jsonl.gz'), zlib.gzipSync('{"id":1,"who":"secret of a call"}\n'));
  return of;
}
const recordsIn = (file) => { lookAgain(file); const d = openDatabase(file, { readOnly: true }); try { return d.prepare('SELECT record FROM records ORDER BY n').all().map((r) => JSON.parse(r.record)); } finally { d.close(); } };

test('when the key arrives everything ISL keeps is encrypted, once; it can change, and go away', () => {
  const dir = folder('arrives');
  withKeys('');
  const of = oldData(dir);
  assert.deepEqual(closeDatabases({ dir, ...quiet }), { key: null, before: false, changed: 0, missed: [] });

  withKeys(KEY);
  const done = closeDatabases({ dir, ...quiet });
  assert.deepEqual([done.key, done.changed, done.missed], ['environment', 8, []]);
  assert.equal(onDisk(dir).includes('secret'), false, 'the databases, the backups, what was put aside, the old records');
  assert.deepEqual([of.platform, of.project, of.backup, of.aside].map((f) => words(f)[0]), ['secret of the platform', 'secret of the project', 'secret of the backup', 'secret put aside']);
  const d = openDatabase(of.platform, { readOnly: true }); assert.equal(d.prepare('PRAGMA user_version').get().user_version, 7); d.close();
  assert.deepEqual(recordsIn(path.join(dir, 'archive/audit-1-2.jsonl.db')), [{ id: 1, who: 'secret of the record' }, { id: 2 }]);
  assert.deepEqual(recordsIn(path.join(dir, 'archive/egress-1-1.jsonl.gz.db')), [{ id: 1, who: 'secret of a call' }]);
  assert.equal(new DatabaseSync(of.theirs).prepare('SELECT x FROM t').get().x, 'not of ISL', 'a database of the program ISL works on is not touched');
  const list = () => JSON.parse(fs.readFileSync(path.join(path.dirname(of.backup), 'backup.json'), 'utf8')).files[0];
  assert.deepEqual([list().sha256, list().bytes], [sha256Of(of.backup), fs.statSync(of.backup).size], 'the backup knows its new files');
  assert.equal(fs.readdirSync(dir, { recursive: true }).some((n) => /\.db\.(part|wipe)/.test(n)), false);
  assert.equal(closeDatabases({ dir, ...quiet }).changed, 0, 'the next time there is nothing to do');

  withKeys(OTHER);
  assert.throws(() => words(of.platform), /encrypted with another key/);
  withKeys('');
  assert.throws(() => words(of.platform), /encrypted, and ISL_DATABASE_KEY is not written/);

  withKeys(OTHER, KEY);
  assert.equal(closeDatabases({ dir, ...quiet }).changed, 8);
  assert.deepEqual([databasesNow().before, databasesNow().missed], [true, []]);
  withKeys(OTHER);
  assert.equal(words(of.project)[0], 'secret of the project');
  assert.equal(list().sha256, sha256Of(of.backup));

  withKeys('', OTHER);
  assert.equal(closeDatabases({ dir, ...quiet }).changed, 8);
  withKeys('');
  assert.deepEqual([words(of.platform)[0], recordsIn(path.join(dir, 'archive/audit-1-2.jsonl.db')).length], ['secret of the platform', 2]);
  assert.ok(fs.readFileSync(of.platform).includes('SQLite format'));

  withKeys('too short');
  assert.throws(() => closeDatabases({ dir, ...quiet }), /at least 16 characters/);
});

test('a database another program has open is left to it, and the others are encrypted', async () => {
  const dir = folder('in-use');
  withKeys('');
  const of = oldData(dir);
  const other = spawn(process.execPath, ['--input-type=module', '-e', `import { DatabaseSync } from 'node:sqlite'; const d = new DatabaseSync(process.env.TEST_FILE); d.exec('PRAGMA journal_mode = WAL'); d.prepare('SELECT x FROM t').all(); console.log('open'); process.stdin.once('data', () => { d.prepare("INSERT INTO t VALUES ('written meanwhile')").run(); d.close(); process.exit(); });`], { env: { ...process.env, TEST_FILE: of.platform }, stdio: ['pipe', 'pipe', 'inherit'] });
  try {
    await new Promise((r) => { other.stdout.once('data', r); });
    withKeys(KEY);
    const done = closeDatabases({ dir, ...quiet });
    assert.deepEqual(done.missed, [{ file: 'platform.db', error: 'another program has it open' }]);
    assert.equal(done.changed, 7);
    assert.equal(words(of.platform)[0], 'secret of the platform', 'ISL works with it as it is');
  } finally { const over = new Promise((r) => { other.once('exit', r); }); other.stdin.end('go on'); await over; }
  assert.deepEqual(closeDatabases({ dir, ...quiet }).missed, []);
  assert.deepEqual(words(of.platform), ['secret of the platform', 'written meanwhile']);
  assert.equal(onDisk(dir).includes('secret'), false);
});

test('a backup whose conversion was cut short is still a backup', () => {
  const dir = folder('cut');
  withKeys('');
  const of = oldData(dir);
  withKeys(KEY);
  const real = fs.renameSync;
  fs.renameSync = (from, to) => { if (to === of.backup) throw new Error('the power went away'); real(from, to); };
  try { assert.equal(closeDatabases({ dir, ...quiet }).missed.length, 1); } finally { fs.renameSync = real; }
  const list = () => JSON.parse(fs.readFileSync(path.join(path.dirname(of.backup), 'backup.json'), 'utf8')).files[0];
  assert.equal(list().before, sha256Of(of.backup), 'its list knows the old file too');
  assert.equal(closeDatabases({ dir, ...quiet }).changed, 1);
  assert.equal(list().sha256, sha256Of(of.backup));
});

test('what a start that was cut short left in clear text goes away at the next one, and nothing else does', () => {
  const dir = folder('left');
  withKeys('');
  const of = oldData(dir);
  const text = fs.readFileSync(of.platform);
  withKeys(KEY);
  closeDatabases({ dir, ...quiet });
  for (const x of ['.wipe', '.part', '.part-journal']) fs.writeFileSync(of.platform + x, text); // it stopped after the new file took its place
  fs.linkSync(of.project, `${of.project}.wipe`); // and here just before
  assert.equal(closeDatabases({ dir, ...quiet }).changed, 0);
  assert.equal(onDisk(dir).includes('secret'), false);
  assert.deepEqual([words(of.platform)[0], words(of.project)[0]], ['secret of the platform', 'secret of the project'], 'the second name of a good file is not written over');
  assert.equal(fs.readdirSync(dir, { recursive: true }).some((n) => /\.db\.(part|wipe)/.test(n)), false);
});

test('the copy for the other machines follows an encrypted database while it is written, and only what changed travels', async (t) => {
  withKeys(KEY);
  const [from, to] = [folder('from'), folder('to')];
  const pieces = new Map(); let copies = []; let sent = 0;
  const store = {
    have: async (names) => new Set(names.map((n) => n.toString('hex')).filter((h) => pieces.has(h))),
    put: async (list) => { for (const p of list) { pieces.set(p.name.toString('hex'), p.body); sent++; } },
    get: async (names) => names.map((n) => ({ name: n, body: pieces.get(n.toString('hex')) })).filter((p) => p.body),
    writeCopy: async ({ epoch, version, body }) => { copies = [{ epoch, version, body }]; return true; },
  };
  const box = boxFor('the same key on every machine'); const schema = { platform: 1, project: 1 }; const here = new Map();
  // Somebody else writes all the time, and SQLite moves what is in the journal into the file every few pages.
  const writer = spawn(process.execPath, ['--input-type=module', '-e', `import { openDatabase } from './src/sqlite.js'; const d = openDatabase(process.env.TEST_FILE); d.exec('PRAGMA wal_autocheckpoint = 20; CREATE TABLE t (x TEXT); CREATE TABLE a (n INTEGER); CREATE TABLE b (n INTEGER); CREATE TABLE big (b BLOB)');
    for (let i = 0; i < 100; i++) d.prepare('INSERT INTO big VALUES (randomblob(30000))').run();
    let n = 0; const go = setInterval(() => { for (let i = 0; i < 5; i++) { n++; d.exec('BEGIN IMMEDIATE'); d.prepare('INSERT INTO a VALUES (?)').run(n); d.prepare('UPDATE big SET b = randomblob(30000) WHERE rowid = ?').run(n % 10 + 1); d.prepare('INSERT INTO b VALUES (?)').run(n); d.exec('COMMIT'); } if (n === 5) console.log('writing'); }, 2);
    process.stdin.once('data', () => { clearInterval(go); d.prepare("INSERT INTO t VALUES ('the last')").run(); d.close(); console.log(n); });`], { env: { ...process.env, TEST_FILE: path.join(from, 'platform.db') }, stdio: ['pipe', 'pipe', 'inherit'] });
  const over = new Promise((r) => { writer.once('exit', r); });
  t.after(async () => { writer.kill(); await over; }); // a check that fails must not leave it writing for ever
  const said = () => new Promise((r) => { writer.stdout.once('data', (t) => r(String(t).trim())); });
  await said();
  const c = copier({ dir: from, box, isl: 'a', schema, folder: 'f', databases: markOf(databaseKey()) });
  t.after(() => c.close());
  let version = 0; let before = 0; let first = 0;
  const look = async () => {
    here.clear();
    await bring(readCopy(copies[0], { box, isl: 'a' }), { dir: to, box, store, here });
    lookAgain(path.join(to, 'platform.db'));
    const d = openDatabase(path.join(to, 'platform.db'));
    try {
      assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
      const [a, b] = ['a', 'b'].map((t) => d.prepare(`SELECT COUNT(*) AS n, MAX(n) AS last FROM ${t}`).get());
      assert.deepEqual({ ...a }, { ...b }, 'one moment, not two');
      assert.equal(a.n, a.last);
      return a.n;
    } finally { d.close(); }
  };
  for (let i = 0; i < 25; i++) {
    ({ version } = await c.take(store, { id: 'm', epoch: 1, version, everything: true }));
    first ||= sent;
    const n = await look();
    assert.ok(n >= before, `it goes forward: ${before}, ${n}`); before = n;
  }
  assert.ok(before > 0);
  const total = said(); writer.stdin.end('stop');
  const n = Number(await total); await over;
  c.close();
  ({ version } = await c.take(store, { id: 'm', epoch: 1, version, everything: true }));
  assert.equal(await look(), n);
  assert.deepEqual(words(path.join(to, 'platform.db')), ['the last']);
  const until = sent;
  const db = openDatabase(path.join(from, 'platform.db')); db.prepare('INSERT INTO t VALUES (?)').run('one more');
  await c.take(store, { id: 'm', epoch: 1, version, everything: true });
  assert.ok(first > 40 && sent - until <= 6, `a row is a few pieces, and ${sent - until} of ${first} travelled`);
  c.close(); db.close();

  const copy = readCopy(copies[0], { box, isl: 'a' });
  const ask = (keys) => whichData({ isl: 'a', copy, note: null, hasData: false, schema, keys });
  assert.deepEqual([ask([]), ask([markOf(databaseKey())])], [{ no: 'databases' }, { use: 'copy' }], 'a machine without the key says so before it starts');
});

test('the old records are read again from the computer ISL runs on', () => {
  withKeys(KEY);
  const file = path.join(home, 'arrives2'); fs.mkdirSync(path.join(file, 'archive'), { recursive: true });
  fs.writeFileSync(path.join(file, 'archive/audit-1-2.jsonl'), '{"id":1}\n{"id":2}\n');
  closeDatabases({ dir: file, ...quiet });
  const read = (env) => execFileSync(process.execPath, ['tools/archive.mjs', path.join(file, 'archive/audit-1-2.jsonl.db')], { env: { ...process.env, ...env }, encoding: 'utf8', stdio: 'pipe' });
  assert.equal(read({}), '{"id":1}\n{"id":2}\n');
  assert.throws(() => read({ ISL_DATABASE_KEY: OTHER }), /another key/);
});

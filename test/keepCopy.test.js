import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { boxFor } from '../src/keep/blocks.js';
import { bring, copier, putAside, readCopy } from '../src/keep/copy.js';
import { whichData } from '../src/keep/decide.js';
import { readAddress, scram } from '../src/keep/postgres.js';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-keep-'));
after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const folder = (name) => { const d = path.join(home, name); fs.mkdirSync(d, { recursive: true }); return d; };
const box = boxFor('the same key on every machine');
const schema = { platform: 3, project: 4 };

/** What PostgreSQL does for a copy, without PostgreSQL: the real one is in `machines.test.js`. */
function shelf() {
  const pieces = new Map(); let copies = []; let sent = 0; let mine = true;
  return {
    pieces, get sent() { return sent; }, lose() { mine = false; }, get copies() { return copies; },
    have: async (names) => new Set(names.map((n) => n.toString('hex')).filter((h) => pieces.has(h))),
    put: async (list) => { for (const p of list) { pieces.set(p.name.toString('hex'), p.body); sent++; } },
    get: async (names) => names.map((n) => ({ name: n, body: pieces.get(n.toString('hex')) })).filter((p) => p.body),
    writeCopy: async ({ epoch, version, body }) => { if (mine) copies = [...copies, { epoch, version, body }].slice(-2); return mine; },
    lastCopy: async () => copies.at(-1) ?? null,
    sweep: async ({ wanted }) => { let n = 0; for (const h of [...pieces.keys()]) if (!wanted.has(h)) { pieces.delete(h); n++; } return n; },
  };
}
const words = (db) => db.prepare('SELECT group_concat(x) AS x FROM t').get().x;
function smallData(dir) {
  fs.mkdirSync(path.join(dir, 'projects/shop'), { recursive: true });
  for (const [f, text] of [['languages/fr.json', '{}'], ['secret.key', 'never'], ['server.out.log', 'never'], ['coverage/a/lcov.info', 'never'], ['backups/.now.part/platform.db', 'never'], ['backups/2026/platform.db', 'a copy of before']]) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
  const db = new DatabaseSync(path.join(dir, 'platform.db'));
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (x TEXT); CREATE TABLE big (b BLOB); INSERT INTO t VALUES ('one')");
  for (let i = 0; i < 40; i++) db.prepare('INSERT INTO big VALUES (randomblob(30000))').run();
  return db;
}

test('the copy follows a database while it is written, and only what changed travels', async () => {
  const from = folder('from'); const to = folder('to'); const store = shelf(); const here = new Map();
  const db = smallData(from);
  const c = copier({ dir: from, box, isl: 'a', schema, folder: 'f1' });
  const me = { id: 'm', epoch: 1 };
  let { version } = await c.take(store, { ...me, version: 0 });
  assert.equal(version, 1);
  const first = store.sent;
  assert.ok(first > 15);
  assert.equal((await c.take(store, { ...me, version })).version, 1, 'nothing changed, nothing is written');

  const read = async () => readCopy(await store.lastCopy(), { box, isl: 'a' });
  let copy = await read();
  assert.deepEqual(copy.files.map((f) => f.name), ['backups/2026/platform.db', 'languages/fr.json', 'platform.db'], 'not the key, nor what can be made again, nor what is half done');
  assert.deepEqual([copy.folder, copy.schema, copy.key], ['f1', schema, box.id]);
  await bring(copy, { dir: to, box, store, here });
  const seen = () => { const d = new DatabaseSync(path.join(to, 'platform.db')); try { assert.equal(d.prepare('PRAGMA quick_check').get().quick_check, 'ok'); return words(d); } finally { d.close(); } };
  assert.equal(seen(), 'one');
  here.clear(); // the database was opened to look at it

  db.exec("INSERT INTO t VALUES ('two')");
  fs.rmSync(path.join(from, 'languages/fr.json'));
  ({ version } = await c.take(store, { ...me, version, everything: true }));
  assert.ok(store.sent - first <= 3, `a row is a few pieces, and ${store.sent - first} travelled`);
  copy = await read();
  const written = await bring(copy, { dir: to, box, store, here });
  assert.ok(written <= 4, `${written} pieces were written`);
  assert.equal(seen(), 'one,two');
  assert.equal(fs.existsSync(path.join(to, 'languages/fr.json')), false, 'what went away there goes away here');

  // The databases are replaced while nobody has them open: what a new connection counts starts from the beginning.
  c.close();
  db.exec("INSERT INTO t VALUES ('three')");
  ({ version } = await c.take(store, { ...me, version, everything: true }));
  here.clear();
  await bring(await read(), { dir: to, box, store, here });
  assert.equal(seen(), 'one,two,three');
  assert.ok(await c.sweep(store, me) > 0, 'pieces nobody speaks of go away');
  here.clear();
  await bring(await read(), { dir: folder('later'), box, store, here: new Map() });

  store.lose();
  db.exec("INSERT INTO t VALUES ('four')");
  assert.equal(await c.take(store, { ...me, version, everything: true }), null, 'a machine that lost its turn writes nothing');
  c.close(); db.close();
});

test('who keeps PostgreSQL reads nothing, and cannot change anything without being noticed', async () => {
  const from = folder('closed'); const store = shelf();
  smallData(from).close();
  const c = copier({ dir: from, box, isl: 'a', schema, folder: 'f1' });
  await c.take(store, { id: 'm', epoch: 1, version: 0 });
  c.close();
  const all = Buffer.concat([...store.pieces.values(), store.copies[0].body]).toString('latin1');
  for (const secret of ['SQLite format', 'CREATE TABLE', 'platform.db', 'a copy of before']) assert.equal(all.includes(secret), false, secret);

  const row = store.copies[0];
  assert.equal(readCopy(row, { box: boxFor('another key, just as long'), isl: 'a' }), null);
  assert.equal(readCopy(row, { box, isl: 'b' }), null, 'nor as the copy of another ISL');
  assert.equal(readCopy({ ...row, version: 9 }, { box, isl: 'a' }), null, 'nor can an old one be passed off as a new one');
  const copy = readCopy(row, { box, isl: 'a' });
  const [one, two] = [...store.pieces.keys()];
  store.pieces.set(one, store.pieces.get(two));
  await assert.rejects(bring(copy, { dir: folder('fooled'), box, store, here: new Map() }), /is not what ISL wrote/);
  store.pieces.delete(one);
  await assert.rejects(bring(copy, { dir: folder('missing'), box, store, here: new Map() }), (err) => err.later && /not there any more/.test(err.message));
  for (const name of ['../out.txt', 'secret.key', 'keep.json']) await assert.rejects(bring({ files: [{ name, size: 0, names: [] }] }, { dir: folder('out'), box, store, here: new Map() }), /not one of ISL/);
});

test('what was only here is put aside, with what was not in the database yet', () => {
  const dir = folder('aside-of'); const db = smallData(dir);
  fs.copyFileSync(path.join(dir, 'platform.db-wal'), path.join(dir, 'kept-wal')); // what a sudden stop leaves
  db.close(); fs.renameSync(path.join(dir, 'kept-wal'), path.join(dir, 'platform.db-wal'));
  for (let i = 0; i < 5; i++) { fs.writeFileSync(path.join(dir, 'platform.db'), `${i}`); putAside(dir, Date.UTC(2026, 0, 1 + i)); }
  assert.deepEqual(fs.readdirSync(path.join(dir, 'aside')), ['2026-01-03T00-00-00', '2026-01-04T00-00-00', '2026-01-05T00-00-00'], 'the last three');
  assert.equal(fs.existsSync(path.join(dir, 'platform.db')), false);
  assert.ok(fs.existsSync(path.join(dir, 'backups/2026/platform.db')) && fs.existsSync(path.join(dir, 'secret.key')), 'the backups and the key stay');
});

test('whose data are the good ones', () => {
  const copy = { version: 7, folder: 'theirs', schema };
  const ask = (o) => { const r = whichData({ isl: 'a', copy, note: { isl: 'a', folder: 'mine', version: 5, wrote: false }, hasData: true, schema, ...o }); return r.use ?? r.no; };
  assert.equal(ask({}), 'copy', 'somebody else went on');
  assert.equal(ask({ copy: { ...copy, folder: 'mine' } }), 'here', 'this folder wrote it: it cannot be behind');
  assert.equal(ask({ hasData: false, note: null }), 'copy', 'a new machine');
  assert.equal(ask({ copy: null, note: { folder: 'mine', version: 0, wrote: false } }), 'here', 'the first of all, with the data it had');
  assert.equal(ask({ copy: null, hasData: false, note: null }), 'here');
  assert.equal(ask({ note: null }), 'other', 'two that worked by themselves until today');
  assert.equal(ask({ note: { isl: 'b', folder: 'mine', version: 9, wrote: true } }), 'other');
  assert.equal(ask({ copy: null }), 'empty', 'a machine that was only waiting is not the one to start from');
  assert.equal(ask({ copy: { ...copy, version: 3 } }), 'older', 'PostgreSQL came back from a backup');
  assert.equal(ask({ copy: { ...copy, version: 3 }, from: 'here' }), 'here');
  assert.equal(ask({ copy: { ...copy, version: 3 }, from: 'postgres' }), 'copy');
  assert.equal(ask({ from: 'here' }), 'copy', 'an answer left in .env does not count when there is no doubt');
  assert.equal(ask({ copy: false, from: 'here' }), 'key', 'nor can it write over what it cannot read');
  assert.equal(ask({ copy: { ...copy, schema: { platform: 4, project: 4 } }, from: 'here' }), 'newer');
});

test('the address, and a sign-in that does not believe whatever it is told', () => {
  assert.deepEqual(readAddress('postgres://isl:p%40ss@db.example.com/data'), { host: 'db.example.com', port: 5432, user: 'isl', password: 'p@ss', database: 'data', secure: true, ca: null });
  assert.equal(readAddress('postgres://isl@localhost:5433/isl').secure, false, 'on this machine nobody listens in between');
  assert.throws(() => readAddress('postgres://isl@db.example.com/isl?sslmode=require'), /verify-full/);
  assert.throws(() => readAddress('mysql://x'), /not an address/);
  const s = scram('pencil', 'rOprNGfwEbeRWgbNEkqO');
  assert.equal(s.first, 'n,,n=,r=rOprNGfwEbeRWgbNEkqO');
  assert.throws(() => s.answer('r=somebody else,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096'), /as it should/);
  assert.throws(() => s.answer('r=rOprNGfwEbeRWgbNEkqOmore,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=1'), /as it should/, 'too few rounds would give the password away');
  assert.match(s.answer('r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096'), /^c=biws,r=rOprNG.*,p=/);
  assert.equal(s.halfway, true);
  assert.throws(() => s.check(`v=${Buffer.alloc(32).toString('base64')}`), /not the PostgreSQL/);
});

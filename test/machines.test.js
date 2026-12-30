import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { firstCode } from './helpers/firstSignIn.js';
import { freePort, smallProject } from './helpers/realServer.js';
import { openStore } from '../src/keep/store.js';
import { connect, readAddress } from '../src/keep/postgres.js';

/**
 * SEVERAL MACHINES, with a real PostgreSQL: `ISL_TEST_POSTGRES=postgres://…` says where one is that can be written in. Each test
 * makes a database of its own there. Without it these are skipped, and GitHub runs them in a job that has one
 * (`helpers/postgres.sh`). `ISL_TEST_POSTGRES_CA` is the file of its certificate, made for the name `localhost`.
 */
const SERVER = process.env.ISL_TEST_POSTGRES;
const options = { skip: !SERVER && 'there is no PostgreSQL to try with (ISL_TEST_POSTGRES)', timeout: 240_000 };
const ROOT = path.resolve(import.meta.dirname, '..');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-machines-'));
const KEY = 'the same key on every machine';
const TURN_S = 12;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (what, look, ms = 60_000) => { for (const end = Date.now() + ms; ;) { const r = await look(); if (r) return r; if (Date.now() > end) throw new Error(`it did not happen in time: ${typeof what === 'function' ? what() : what}`); await sleep(100); } };

const databases = []; const running = new Set(); const doors = [];
async function database(name) {
  const it = `isl_${name}_${randomBytes(4).toString('hex')}`;
  const at = await connect(readAddress(SERVER));
  await at.ask(`CREATE DATABASE ${it}`); at.close();
  databases.push(it);
  const url = new URL(SERVER); url.pathname = `/${it}`;
  return url;
}
after(async () => {
  for (const c of running) c.kill('SIGKILL');
  for (const d of doors) d.close();
  if (SERVER) { const at = await connect(readAddress(SERVER)); for (const d of databases) await at.ask(`DROP DATABASE ${d} WITH (FORCE)`); at.close(); }
  await sleep(500);
  try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* Windows may still hold a database */ }
});

/** A way to PostgreSQL that can be cut: what is open falls, and nothing new gets through. */
async function wire(url) {
  const [host, port] = [url.hostname, Number(url.port) || 5432];
  let cut = false; const open = new Set();
  const door = net.createServer((a) => {
    if (cut) { a.destroy(); return; }
    const b = net.connect({ host, port }); open.add(a); open.add(b);
    for (const [x, y] of [[a, b], [b, a]]) { x.pipe(y); x.on('error', () => y.destroy()); x.on('close', () => { y.destroy(); open.delete(x); }); }
  });
  await new Promise((r) => { door.keepAliveTimeout = 0; door.listen(0, '127.0.0.1', r); });
  doors.push(door);
  const through = new URL(url); through.hostname = '127.0.0.1'; through.port = String(door.address().port);
  return { url: through, cut() { cut = true; for (const s of open) s.destroy(); }, mend() { cut = false; } };
}

async function machine(name, dir, url, more = {}) {
  const port = await freePort();
  const env = { ...process.env, ISL_POSTGRES: String(url), ISL_SECRET_KEY: KEY, ISL_MACHINE: name, ISL_DATA_DIR: path.join(dir, name), PORT: String(port), ISL_HOST: '127.0.0.1', ISL_COPY_EVERY: '1', ISL_KEEP_LOOK_MS: '500', ISL_TURN_S: String(TURN_S), ISL_SERVER_ENTRY: path.join(ROOT, 'test/helpers/fakeIsl.js'), TEST_WHO: path.join(dir, 'who.log'), ...more };
  delete env.NODE_TEST_CONTEXT;
  const child = spawn(process.execPath, [path.join(ROOT, 'src/keep/keeper.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  running.add(child);
  let said = ''; for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { said += d; });
  const ended = new Promise((r) => { child.once('exit', (code) => { running.delete(child); said += `(it ended: ${code})`; r(code); }); });
  const base = `http://127.0.0.1:${port}`;
  const get = (at) => fetch(base + at).then((r) => r.json()).catch(() => null); // the page of who waits is not an answer
  return { name, child, base, get, ended, data: env.ISL_DATA_DIR, said: () => said, note: () => JSON.parse(fs.readFileSync(path.join(env.ISL_DATA_DIR, 'keep.json'), 'utf8')), kill: () => { child.kill('SIGKILL'); return ended; } };
}
const works = (m) => until(() => `${m.name} is at work:\n${m.said()}`, async () => Array.isArray(await m.get('/')));
const waits = (m) => until(() => `${m.name} has a copy:\n${m.said()}`, async () => (await m.get('/api/x'))?.waiting && fs.existsSync(path.join(m.data, 'platform.db')));
/** Not the number of the copy: the one that is there may have been made just before this was written. */
const has = (m, word) => until(`${m.name} has "${word}"`, () => fs.existsSync(path.join(m.data, 'platform.db')) && fs.readFileSync(path.join(m.data, 'platform.db')).includes(word));
const log = (dir) => fs.readFileSync(path.join(dir, 'who.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
/** The one thing that may never happen. */
function neverTwo(dir) {
  const turns = Map.groupBy(log(dir), (l) => l.turn);
  const spans = [...turns].map(([turn, l]) => ({ turn, from: l[0].at, to: l.at(-1).at })).sort((a, b) => a.turn - b.turn);
  for (let i = 1; i < spans.length; i++) assert.ok(spans[i].from > spans[i - 1].to, `turn ${spans[i].turn} started ${spans[i - 1].to - spans[i].from} ms before turn ${spans[i - 1].turn} was over`);
  assert.ok(log(dir).every((l) => l.address === ''), 'ISL does not get the address of PostgreSQL');
}

// Each one has its own database and its own folder, and most of the time they wait.
describe('several machines', { concurrency: 3 }, () => {
  test('one is at work, the other follows and takes its place: when it is asked, and when the first one falls', options, async () => {
    const dir = path.join(home, 'two'); fs.mkdirSync(dir);
    const url = await database('two');
    const one = await machine('rome', dir, url);
    await works(one);
    await one.get('/write?x=first');
    const two = await machine('two', dir, url);
    await waits(two);
    assert.deepEqual(await fetch(`${two.base}/api/health`).then((r) => [r.status]), [200], 'it is alive');
    assert.deepEqual(await fetch(`${two.base}/api/ready`).then((r) => [r.status]), [503], 'and it is not the one to send people to');
    const page = await fetch(two.base);
    assert.equal(page.status, 503);
    assert.doesNotMatch(await page.text(), /rome/, 'which machine works is not for whoever passes by');

    await one.get('/write?x=second');
    await one.get('/hand-over');
    await works(two);
    assert.deepEqual(await two.get('/'), ['first', 'second'], 'nothing is lost when it is asked');
    await until('one waits', async () => (await one.get('/api/x'))?.waiting);

    await two.get('/write?x=third');
    await has(one, 'third');
    await two.kill();
    await works(one);
    assert.deepEqual(await one.get('/'), ['first', 'second', 'third']);

    // The server falls and the machine does not: it starts again by itself, in the same turn.
    await one.get('/fall').catch(() => {});
    await until('it starts again', () => log(dir).filter((l) => l.what === 'starts').length === 4);
    await works(one);
    assert.equal(log(dir).at(-1).turn, 3);
    neverTwo(dir);
  });

  test('a machine that does not reach PostgreSQL stops before another one starts, even when ISL does not listen', options, async () => {
    const dir = path.join(home, 'cut'); fs.mkdirSync(dir);
    const url = await database('cut');
    const way = await wire(url);
    const one = await machine('one', dir, way.url, { TEST_DEAF: 'one' });
    await works(one);
    await one.get('/write?x=known');
    const two = await machine('two', dir, url);
    await waits(two);
    await has(two, 'known');
    way.cut();
    await one.get('/write?x=only here');
    await works(two);
    assert.deepEqual(await two.get('/'), ['known']);
    neverTwo(dir);

    way.mend();
    await until(() => `one waits again:\n${one.said()}\n${two.said()}\n${JSON.stringify([one.note(), two.note()])}`, async () => one.said().includes('only on this machine are in') && (await one.get('/api/x'))?.waiting);
    const aside = path.join(one.data, 'aside');
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(aside, fs.readdirSync(aside)[0], 'platform.db'));
    assert.deepEqual(db.prepare('SELECT x FROM t ORDER BY id').all().map((r) => r.x), ['known', 'only here'], 'what the others never saw is put aside');
    db.close();
    neverTwo(dir);
  });

  test('who has another key, or data of its own, does not start and says why', options, async () => {
    const dir = path.join(home, 'wrong'); fs.mkdirSync(dir);
    const url = await database('wrong');
    const one = await machine('one', dir, url);
    await works(one);
    await until('the first copy', () => one.note().version > 0);
    const key = await machine('key', dir, url, { ISL_SECRET_KEY: 'another key, just as long' });
    await until('it says why', async () => /closed with another key/.test((await key.get('/api/x'))?.error));
    fs.mkdirSync(path.join(dir, 'own'));
    fs.writeFileSync(path.join(dir, 'own', 'platform.db'), 'the data of years');
    const own = await machine('own', dir, url);
    await until('it says why', async () => /has data of its own/.test((await own.get('/api/x'))?.error));
    await one.kill();
    await sleep((TURN_S + 3) * 1000);
    assert.equal(fs.readFileSync(path.join(dir, 'own', 'platform.db'), 'utf8'), 'the data of years');
    assert.deepEqual([...new Set(log(dir).map((l) => l.who))], ['one'], 'neither took the turn');
    const none = await machine('none', dir, url, { ISL_SECRET_KEY: '' });
    assert.equal(await none.ended, 1);
    assert.match(none.said(), /the same ISL_SECRET_KEY/);
  });

  test('the key changes: what was closed with the old one is opened once more, and closed again with the new one', options, async () => {
    const dir = path.join(home, 'key'); fs.mkdirSync(dir);
    const url = await database('key');
    const one = await machine('one', dir, url);
    await works(one);
    await one.get('/write?x=before');
    const two = await machine('two', dir, url);
    await has(two, 'before');
    await Promise.all([one.kill(), two.kill()]);
    // The one that was only following starts with the new key: it has to open what is there with the old one.
    const changed = await machine('two', dir, url, { ISL_SECRET_KEY: 'a new key, for all of them', ISL_SECRET_KEY_BEFORE: KEY });
    await works(changed);
    assert.deepEqual(await changed.get('/'), ['before']);
    await changed.get('/write?x=after');
    const third = await machine('third', dir, url, { ISL_SECRET_KEY: 'a new key, for all of them' });
    await has(third, 'after');
    const late = await machine('late', dir, url);
    await until(() => `the old key alone is not enough:\n${late.said()}`, async () => /closed with another key/.test((await late.get('/api/x'))?.error));
  });

  test('the real ISL: the same people and the same record on the machine that goes on, and off means off everywhere', options, async () => {
    const dir = path.join(home, 'real'); fs.mkdirSync(dir);
    const url = await database('real');
    const real = { ISL_SERVER_ENTRY: path.join(ROOT, 'src/server.js'), DEFAULT_PROJECT_PATH: smallProject(dir), DEFAULT_PROJECT_NAME: 'Shop', ISL_DATABASE_KEY: 'the databases are encrypted', ADMIN_EMAIL: 'admin@example.test', AUTOSTART_LOOP: 'false', ITERATION_AUTOSTART: 'false' };
    const one = await machine('one', dir, url, real);
    await until(() => `one is ready:\n${one.said()}`, async () => (await one.get('/api/ready'))?.ok);
    const admin = { email: 'admin@example.test', password: randomBytes(12).toString('hex') };
    const enter = async (m, as) => {
      const r = await fetch(`${m.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: m.base }, body: JSON.stringify(as) });
      assert.equal(r.status, 200, `${m.name}: ${await r.clone().text()}`);
      const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
      return (method, at, body) => fetch(m.base + at, { method, headers: { cookie, origin: m.base, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    };
    let ask = await enter(one, { ...admin, inviteCode: firstCode(one.data) });
    assert.equal((await ask('POST', '/api/admin/machines/hand-over')).status, 409, 'there is nobody to go on');
    const two = await machine('two', dir, url, real);
    const seen = await until('both are on the page', async () => { const r = await (await ask('GET', '/api/admin/machines')).json(); return r.machines.length === 2 && r.machines[1].has !== null && r; });
    assert.deepEqual(seen.machines.map((m) => [m.name, m.atWork, m.trouble]), [['one', true, null], ['two', false, null]]);
    assert.ok(seen.kept && seen.copy.version > 0 && !seen.copy.error);
    assert.equal(JSON.stringify(seen).includes('postgres://'), false);
    for (const m of [one, two]) assert.equal(fs.readFileSync(path.join(m.data, 'platform.db')).includes('SQLite format'), false, `${m.name}: encrypted on its disk`);
    const without = await machine('without', dir, url, { ...real, ISL_DATABASE_KEY: '' });
    await until(() => `it says that the key is missing:\n${without.said()}`, async () => /ISL_DATABASE_KEY has to be the same/.test((await without.get('/api/x'))?.error));
    await without.kill();
    const over = await ask('POST', '/api/admin/machines/hand-over');
    assert.deepEqual([over.status, await over.json()], [200, { to: ['two'] }]);

    await until(() => `two is ready:\n${two.said()}`, async () => (await two.get('/api/ready'))?.ok);
    ask = await enter(two, admin);
    const said = await (await ask('GET', '/api/governance/audit?limit=50')).json();
    const rows = Array.isArray(said) ? said : said.rows ?? said.entries ?? said.audit ?? [];
    assert.ok(rows.some((r) => r.action === 'machine.handed_over' && r.target === 'one') && rows.some((r) => r.action === 'machine.at_work' && r.target === 'two'), JSON.stringify(rows.map((r) => r.action)));
    assert.equal((await ask('POST', '/api/control/shutdown')).status, 200);
    assert.deepEqual(await Promise.all([one.ended, two.ended]), [99, 99], 'both, and the supervisor of each does not start them again');
    const again = await machine('again', dir, url, real);
    await until(() => `it starts when somebody starts it:\n${again.said()}`, async () => (await again.get('/api/ready'))?.ok);
  });

  test('an encrypted connection only with the PostgreSQL the certificate speaks of', { ...options, skip: options.skip || (!process.env.ISL_TEST_POSTGRES_CA && 'its certificate is not known (ISL_TEST_POSTGRES_CA)') }, async () => {
    const to = (host, ca) => { const url = new URL(SERVER); url.hostname = host; url.searchParams.set('sslmode', 'verify-full'); if (ca) url.searchParams.set('sslrootcert', process.env.ISL_TEST_POSTGRES_CA); return readAddress(String(url)); };
    const at = await connect(to('localhost', true));
    assert.equal((await at.ask('SELECT ssl AS x FROM pg_stat_ssl WHERE pid = pg_backend_pid()'))[0].x, true);
    at.close();
    for (const [address, why] of [[to('localhost', false), 'nobody known made it'], [to('127.0.0.1', true), 'it is the one of another name']]) {
      await assert.rejects(connect(address), (err) => /certificate of PostgreSQL is not good/.test(err.message) && err.later === false, why);
    }
  });

  test('a connection that is closed answers whoever was still waiting', options, async () => {
    const at = await connect(readAddress(SERVER));
    const waiting = [at.ask('SELECT pg_sleep(20)::text AS x'), at.ask('SELECT 1 AS x')];
    at.close();
    for (const one of waiting) await assert.rejects(one, (err) => err.later && /was closed/.test(err.message));
  });

  test('only one of those that ask at the same moment gets the turn', options, async () => {
    const url = String(await database('turn'));
    const stores = await Promise.all(Array.from({ length: 6 }, () => openStore(url)));
    await Promise.all(stores.map((s) => s.setUp()));
    await Promise.all(stores.map((s, i) => s.look({ id: `m${i}`, name: `m${i}`, version: '1' })));
    const got = await Promise.all(stores.map((s, i) => s.take({ id: `m${i}`, name: `m${i}` })));
    assert.deepEqual(got.filter((e) => e !== null), [1]);
    const who = got.indexOf(1); const other = (who + 1) % 6;
    assert.equal(await stores[who].keep({ id: `m${who}`, epoch: 1 }), true);
    assert.equal(await stores[other].writeCopy({ id: `m${other}`, epoch: 1, version: 1, body: Buffer.from('x') }), false);
    assert.equal(await stores[who].writeCopy({ id: `m${who}`, epoch: 1, version: 1, body: Buffer.from('x') }), true);
    await stores[who].leave({ id: `m${who}`, epoch: 1, rest: 60 });
    assert.equal(await stores[who].keep({ id: `m${who}`, epoch: 1 }), false, 'what was left is not renewed');
    assert.equal(await stores[who].take({ id: `m${who}`, name: 'x' }), null, 'nor taken back at once');
    assert.equal(await stores[other].take({ id: `m${other}`, name: 'x' }), 2);
    for (const s of stores) s.close();
  });
});

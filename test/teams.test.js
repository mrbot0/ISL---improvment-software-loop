import { tempDir } from './tempDir.js';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { patientWriter } from '../src/platform/hashChain.js';
import { realServer, smallProject } from './helpers/realServer.js';

/** Two projects at work together: a team is another ISL, started by the first one, that only the first one can reach. */
const dir = tempDir('teams');
const ROOT = path.resolve(import.meta.dirname, '..');
const LAMP = path.join(dir, 'lamp');
let server;
before(async () => {
  smallProject(LAMP);
  server = await realServer(dir, smallProject(dir), { ISL_MAX_TEAMS: '1' });
});
after(() => server?.stop());

const ask = async (url, { method = 'GET', body, project, cookie = server.cookie } = {}) => {
  const res = await server.http(`${server.base}${url}`, { method, headers: { cookie, origin: server.base, ...(body ? { 'content-type': 'application/json' } : {}), ...(project ? { 'x-isl-project': project } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
};
const shop = 'default';
let lamp;

test('a second project gets a team of its own, and each page talks to its own', async () => {
  lamp = (await ask('/api/projects', { method: 'POST', body: { name: 'Lamp', codePath: path.join(LAMP, 'project') } })).body.id;
  assert.equal((await ask('/api/state', { project: lamp })).body.noTeam, true, 'what is asked about a project nobody has open is not answered with another one');
  const started = await ask(`/api/projects/${lamp}/team`, { method: 'POST' });
  assert.deepEqual([started.status, started.body], [200, { id: lamp, state: 'up', working: false }]);
  const [here, there] = await Promise.all([ask('/api/state'), ask('/api/state', { project: lamp })]);
  assert.deepEqual([here.body.project, there.body.project], [shop, lamp]);
  assert.match(there.headers.get('content-security-policy'), /default-src/);

  assert.equal((await ask('/api/backlog/features', { method: 'POST', project: lamp, body: { title: 'A dimmer', description: 'Less light in the evening' } })).status, 200);
  const titles = async (project) => (await ask('/api/backlog', { project })).body.features.all.map((f) => f.title);
  assert.ok((await titles(lamp)).includes('A dimmer'));
  assert.ok(!(await titles()).includes('A dimmer'));

  // What is about ISL is the same from everywhere, and says which project the page is showing.
  const from = (await ask('/api/projects', { project: lamp })).body;
  assert.deepEqual([from.active.id, from.open, from.teams], [lamp, shop, [{ id: lamp, state: 'up', working: false }]]);
  assert.equal((await ask('/api/projects')).body.active.id, shop);
});

test('the live connection is the one of the project the page shows', async () => {
  const listen = (query) => new Promise((ok, no) => {
    const ws = new WebSocket(`${server.base.replace('http', 'ws')}/ws${query}`, { headers: { cookie: server.cookie, origin: server.base } });
    const seen = [];
    ws.on('message', (m) => { const e = JSON.parse(m); seen.push(e); if (e.type === 'hello') ok({ ws, seen }); });
    ws.once('error', no);
  });
  const [main, theirs] = await Promise.all([listen(''), listen(`?project=${lamp}`)]);
  await ask('/api/isolation', { method: 'PUT', project: lamp, body: { required: false } });
  await new Promise((r) => { setTimeout(r, 400); });
  assert.ok(theirs.seen.some((e) => e.type === 'config.changed'));
  assert.ok(!main.seen.some((e) => e.type === 'config.changed'));
  main.ws.close(); theirs.ws.close();
  const stranger = new WebSocket(`${server.base.replace('http', 'ws')}/ws?project=${lamp}`, { headers: { origin: server.base } });
  assert.equal(await new Promise((r) => { stranger.on('close', r); stranger.on('error', () => {}); }), 4401);
});

test('each person has on it the role they have in that project', async () => {
  const viewer = { email: 'viewer@example.test', password: 'a long enough one' };
  const { body: user } = await ask('/api/admin/users', { method: 'POST', body: { ...viewer, name: 'V' } });
  assert.ok(user.id);
  assert.equal((await ask('/api/governance/roles', { method: 'POST', project: lamp, body: { userId: user.id, role: 'viewer' } })).status, 200);
  const cookie = await server.signIn(viewer);
  assert.equal((await ask('/api/isolation', { method: 'PUT', project: lamp, cookie, body: { required: false } })).status, 403);
  assert.equal((await ask(`/api/projects/${lamp}/team`, { method: 'DELETE', cookie })).status, 403);
  assert.equal((await ask('/api/state', { project: lamp, cookie: '' })).status, 401);
});

test('two teams never have the same project, or the same folder', async () => {
  const refused = async (p) => { const r = await p; assert.equal(r.status, 409, JSON.stringify(r.body)); return r.body.error; };
  assert.match(await refused(ask('/api/projects/active', { method: 'POST', body: { id: lamp } })), /team of its own/);
  assert.match(await refused(ask(`/api/projects/${lamp}/archive`, { method: 'POST' })), /send the team home/);
  assert.match(await refused(ask(`/api/projects/${shop}/team`, { method: 'POST' })), /already open/);
  const inner = (await ask('/api/projects', { method: 'POST', body: { name: 'Inner', codePath: path.join(LAMP, 'project', 'src') } })).body.id;
  assert.match(await refused(ask('/api/projects/active', { method: 'POST', body: { id: inner } })), /also the one of Lamp/);
  assert.match(await refused(ask(`/api/projects/${inner}/team`, { method: 'POST' })), /At most 1/);
});

test('the team comes back with ISL, and goes home when it is told', async () => {
  await server.stop();
  const port = String(server.port);
  const again = spawn(process.execPath, [path.join(ROOT, 'src/server.js')], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_TEST_CONTEXT: undefined, ISL_DATA_DIR: server.data, PORT: port, ISL_HOST: '127.0.0.1', AUTOSTART_LOOP: 'false', ITERATION_AUTOSTART: 'false' } });
  let said = '';
  for (const s of [again.stdout, again.stderr]) s.on('data', (t) => { said += t; });
  try {
    let now;
    for (const end = Date.now() + 90_000; Date.now() < end && now !== lamp; await new Promise((r) => { setTimeout(r, 200); })) now = (await ask('/api/state', { project: lamp }).catch(() => null))?.body?.project;
    assert.equal(now, lamp, `the team is not back:\n${said.slice(-3000)}`);
    assert.equal((await ask(`/api/projects/${lamp}/team`, { method: 'DELETE' })).status, 200);
    assert.equal((await ask('/api/state', { project: lamp })).body.noTeam, true);
    assert.deepEqual((await ask('/api/projects')).body.teams, []);
    assert.equal((await ask('/api/projects/active', { method: 'POST', body: { id: lamp } })).status, 200, 'now it can be opened here');
  } finally {
    const gone = new Promise((r) => { again.once('exit', r); });
    again.kill();
    await gone;
  }
});

test('a row the database had no time for waits its turn, and one that can never go in does not stop the others', () => {
  const written = [], reported = [];
  let busy = 0;
  const w = patientWriter((row) => {
    if (busy > 0) { busy--; throw Object.assign(new Error('database is locked'), { errcode: 5 }); }
    if (row.bad) throw new Error('this cannot be written');
    written.push(row.n);
    return { id: written.length, row_hash: 'h' };
  }, { report: (err, row) => reported.push([err.message, row.n]), tryAgainMs: 60_000 });
  assert.deepEqual(w.add({ n: 1 }), { id: 1, row_hash: 'h' });
  busy = 1;
  assert.deepEqual([w.add({ n: 2 }), w.add({ n: 3 }), written], [{ late: 1 }, { late: 2 }, [1]], 'nobody else waits for the database meanwhile');
  busy = 1;
  assert.equal(w.flush(), 2, 'still no time');
  assert.equal(w.flush(), 0);
  assert.deepEqual(written, [1, 2, 3], 'in the order they happened');
  assert.deepEqual(w.add({ n: 4, bad: true }), { error: 'this cannot be written' });
  w.add({ n: 5 });
  assert.deepEqual([written, reported], [[1, 2, 3, 5], [['this cannot be written', 4]]]);
});

test('a process that leaves writes first what the database had no time for', () => {
  const env = { ...process.env, ISL_DATA_DIR: path.join(dir, 'late') };
  const url = (f) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).href);
  const run = (code) => execFileSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const said = run(`const p = await import(${url('platform/platformDb.js')}); const { openDatabase } = await import(${url('sqlite.js')}); const { PLATFORM_DB_PATH } = await import(${url('config.js')});
    p.pdb.exec('PRAGMA busy_timeout = 50');
    const other = openDatabase(PLATFORM_DB_PATH); other.exec('BEGIN IMMEDIATE');
    for (let i = 0; i < 5; i++) p.audit('late', { target: String(i) });
    const late = p.appendEgress({ purpose: 'x', provider: 'y' });
    console.log(JSON.stringify([p.pdb.prepare("SELECT COUNT(*) n FROM audit WHERE action = 'late'").get().n, late]));
    other.exec('COMMIT'); other.close();`);
  assert.deepEqual(JSON.parse(said), [0, { late: 1 }]);
  const now = run(`const p = await import(${url('platform/platformDb.js')}); console.log(JSON.stringify([p.pdb.prepare("SELECT target FROM audit WHERE action = 'late' ORDER BY id").all().map((r) => r.target).join(''), p.verifyAuditChain().ok, p.verifyEgressChain().rows]))`);
  assert.deepEqual(JSON.parse(now), ['01234', true, 1]);
});

test('what the database had no time for until the very end is not lost: the next process writes it', async () => {
  const env = { ...process.env, ISL_DATA_DIR: path.join(dir, 'left') };
  const url = (f) => JSON.stringify(new URL(`../src/${f}`, import.meta.url).href);
  const run = (code) => execFileSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  run(`await import(${url('platform/platformDb.js')})`);
  const { openDatabase } = await import('../src/sqlite.js');
  const other = openDatabase(path.join(dir, 'left', 'platform.db'));
  const left = () => fs.readdirSync(path.join(dir, 'left')).filter((f) => f.startsWith('record-late-'));
  other.exec('BEGIN IMMEDIATE');
  try {
    run(`const p = await import(${url('platform/platformDb.js')}); p.pdb.exec('PRAGMA busy_timeout = 50'); for (let i = 0; i < 5; i++) p.audit('left', { target: String(i) }); p.appendEgress({ purpose: 'x', provider: 'y' });`);
    assert.equal(left().length, 1);
  } finally { other.exec('COMMIT'); other.close(); }
  const said = run(`const p = await import(${url('platform/platformDb.js')}); console.log(JSON.stringify([p.pdb.prepare("SELECT target FROM audit WHERE action = 'left' ORDER BY id").all().map((r) => r.target).join(''), p.verifyAuditChain().ok, p.verifyEgressChain().rows]))`);
  assert.deepEqual([JSON.parse(said), left()], [['01234', true, 1], []]);
});

test('more than one process writes in the same record, and the record holds', () => {
  const env = { ...process.env, ISL_DATA_DIR: path.join(dir, 'chain') };
  const url = (f) => JSON.stringify(new URL(`../src/platform/${f}`, import.meta.url).href);
  const write = `const p = await import(${url('platformDb.js')}); for (let i = 0; i < 150; i++) { p.audit('x', { target: String(i) }); p.appendEgress({ purpose: 'x', provider: 'y' }); }`;
  execFileSync(process.execPath, ['--input-type=module', '-e', `await import(${url('platformDb.js')})`], { env });
  const three = `import { spawn } from 'node:child_process'; const all = await Promise.all([1, 2, 3].map(() => new Promise((r) => spawn(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(write)}], { stdio: 'inherit' }).on('exit', r)))); if (all.some(Boolean)) process.exit(1);`;
  execFileSync(process.execPath, ['--input-type=module', '-e', three], { env, stdio: 'pipe' });
  const said = execFileSync(process.execPath, ['--input-type=module', '-e', `const p = await import(${url('platformDb.js')}); console.log(JSON.stringify([p.verifyAuditChain(), p.verifyEgressChain(), p.pdb.prepare('SELECT (SELECT COUNT(*) FROM audit) AS a, (SELECT COUNT(*) FROM egress_ledger) AS e').get()]))`], { env, encoding: 'utf8' });
  const [audit, egress, n] = JSON.parse(said);
  assert.deepEqual([audit.ok, egress.ok, n], [true, true, { a: 450, e: 450 }], said);
});

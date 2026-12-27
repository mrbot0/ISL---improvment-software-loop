import { tempDir } from './tempDir.js';
import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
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
  const again = spawn(process.execPath, [path.join(ROOT, 'src/server.js')], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, NODE_TEST_CONTEXT: undefined, ISL_DATA_DIR: server.data, PORT: port, ISL_HOST: '127.0.0.1', AUTOSTART_LOOP: 'false', ITERATION_AUTOSTART: 'false' } });
  try {
    for (let i = 0; i < 150 && (await ask('/api/state', { project: lamp }).catch(() => ({}))).body?.project !== lamp; i++) await new Promise((r) => { setTimeout(r, 200); });
    assert.equal((await ask('/api/state', { project: lamp })).body.project, lamp);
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

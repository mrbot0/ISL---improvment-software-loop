import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { firstCode } from './helpers/firstSignIn.js';

/** The real server, on a throwaway project, data folder and port. */
const ROOT = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-switch-'));
let child;
let base;
let cookie;

const call = async (method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', origin: base, ...(cookie ? { cookie } : {}) }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})), res };
};
const brief = async (name) => (await call('GET', '/api/managers')).body.briefs.find((b) => b.name === name);

before(async () => {
  const project = path.join(dir, 'project');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'readme.txt'), 'x\n');
  const git = (...args) => execFileSync('git', args, { cwd: project, stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-qm', 'first');

  // The free port can be taken by somebody else before the server opens it: then try another.
  let output;
  const start = async () => {
    const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
    base = `http://127.0.0.1:${port}`;
    const env = { ...process.env, ISL_DATA_DIR: path.join(dir, 'data'), PORT: String(port), DEFAULT_PROJECT_PATH: project, DEFAULT_PROJECT_NAME: 'Throwaway', ADMIN_EMAIL: 'admin@example.test', AUTOSTART_LOOP: 'false', ITERATION_AUTOSTART: 'false' };
    delete env.NODE_TEST_CONTEXT;
    output = '';
    child = spawn(process.execPath, [path.join(ROOT, 'src/server.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { output += d; });
    for (let i = 0; i < 150 && child.exitCode === null; i++) {
      if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) return child.exitCode === null;
      await new Promise((r) => setTimeout(r, 200));
    }
    return false;
  };
  if (!(await start()) && !(/EADDRINUSE/.test(output) && await start())) throw new Error(`the server did not start:\n${output.slice(-2000)}`);
  const login = await call('POST', '/api/auth/login', { email: 'admin@example.test', password: randomBytes(12).toString('hex'), inviteCode: firstCode(path.join(dir, 'data')) });
  assert.equal(login.status, 200);
  cookie = login.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
});

after(async () => {
  if (child?.exitCode === null) {
    const gone = new Promise((r) => { child.once('exit', r); });
    child.kill();
    await gone;
  }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});

test('an administrator turns a manager off and on again', async () => {
  assert.equal((await brief('Quality')).enabled, true);
  const off = await call('POST', '/api/managers/Quality/enabled', { enabled: false });
  assert.deepEqual([off.status, off.body.name, off.body.enabled], [200, 'Quality', false]);
  assert.equal((await brief('Quality')).enabled, false);
  assert.equal((await brief('Risk')).enabled, true, 'the others go on');
  assert.equal((await call('POST', '/api/managers/Quality/enabled', { enabled: true })).body.enabled, true);
  assert.equal((await brief('Quality')).enabled, true);
});

test('a name nobody has, or a value that is not a choice, changes nothing', async () => {
  for (const name of ['Nobody', 'constructor', '__proto__', 'quality']) {
    const r = await call('POST', `/api/managers/${name}/enabled`, { enabled: false });
    assert.equal(r.status, 404, name);
    assert.match(r.body.error, /no manager/);
  }
  for (const enabled of [undefined, 'false', 0, null]) assert.equal((await call('POST', '/api/managers/Quality/enabled', { enabled })).status, 400);
  assert.equal((await brief('Quality')).enabled, true);
});

test('only an administrator can do it', async () => {
  const mine = cookie;
  const account = { email: 'someone@example.test', password: randomBytes(12).toString('hex') };
  const invited = await call('POST', '/api/admin/users', { email: account.email, name: 'Someone', role: 'user' });
  assert.equal(invited.status, 200);
  cookie = null;
  assert.equal((await call('POST', '/api/auth/login', account)).status, 401, 'whoever types the address first does not become its owner');
  const login = await call('POST', '/api/auth/login', { ...account, inviteCode: invited.body.inviteCode });
  assert.equal(login.status, 200);
  for (const [who, status] of [[null, 401], [login.res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; '), 403]]) {
    cookie = who;
    assert.equal((await call('POST', '/api/managers/Quality/enabled', { enabled: false })).status, status);
  }
  cookie = mine;
  assert.equal((await brief('Quality')).enabled, true);
});

test('a live socket whose cookie cannot be read is closed, and told nothing', async () => {
  const said = [];
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie: 'isl_session=%zz' } });
  ws.on('message', (m) => said.push(String(m)));
  const closed = await Promise.race([new Promise((r) => { ws.once('close', r); }), new Promise((r) => { setTimeout(r, 6500, 'still open').unref(); })]);
  ws.terminate();
  assert.deepEqual([closed, said], [4401, []], 'the state is sent every 5 seconds to whoever is connected');
});

test('a request that cannot be read is refused in words, and shows nothing of this machine', async () => {
  const bare = (url, init = {}) => fetch(base + url, { ...init, headers: { origin: base, ...init.headers } });
  // Any program on localhost shares its cookies with this one.
  assert.equal((await bare('/api/managers', { headers: { cookie: `theme=100%; ${cookie}` } })).status, 200);
  for (const res of [
    await bare('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"email":' }),
    await bare('/api/projects/%zz', { headers: { cookie } }),
  ]) {
    assert.equal(res.status, 400);
    const text = await res.text();
    assert.equal(JSON.parse(text).error, 'The request could not be read.');
    assert.equal(/node_modules|at /.test(text), false);
  }
});

test('the file to start the app with is one of the project', async () => {
  const project = path.join(dir, 'project');
  fs.writeFileSync(path.join(project, 'stack.yml'), 'services: {}\n');
  fs.writeFileSync(path.join(dir, 'other.yml'), 'services: {}\n');
  for (const file of ['../other.yml', path.join(dir, 'other.yml'), '--help', 'missing.yml', 'readme.txt', '.']) {
    assert.equal((await call('POST', '/api/runtime/compose', { file })).status, 400, file);
  }
  const chosen = await call('POST', '/api/runtime/compose', { file: './stack.yml' });
  assert.equal(chosen.status, 200);
  assert.equal(chosen.body.composeFile, 'stack.yml');
});

test('the files of git and the secrets stay closed under every spelling', async () => {
  const project = path.join(dir, 'project');
  fs.writeFileSync(path.join(project, '.env'), 'TOKEN=very-secret\n');
  for (const file of ['.env', '.ENV', '.env::$DATA', '.git/HEAD', '.GIT/HEAD']) {
    const { body } = await call('GET', `/api/files/read?path=${encodeURIComponent(file)}`);
    assert.equal(/very-secret|refs\/heads/.test(JSON.stringify(body)), false, file);
  }
  await call('POST', '/api/files/write', { path: '.GIT/hooks/post-checkout', content: 'x' });
  assert.equal(fs.existsSync(path.join(project, '.git/hooks/post-checkout')), false);
});

test('every way of closing the server also stops the managers', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/server.js'), 'utf8');
  const stops = [...src.matchAll(/^\s*controller\.stop\(.*\);.*\r?\n(.*)/gm)].map((m) => m[1].trim());
  assert.equal(stops.length, 3);
  assert.deepEqual(stops, stops.map(() => 'stopManagers();'));

  const gone = new Promise((r) => { child.once('exit', r); });
  assert.equal((await call('POST', '/api/control/shutdown')).status, 200);
  assert.equal(typeof await gone, 'number');
});

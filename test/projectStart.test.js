import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/** Starting a project of any kind: the boot check of a run, and the Runtime page. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-start-'));
process.env.ISL_DATA_DIR = path.join(tmp, 'data');

const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { closeProjectDb, initCoreSchema, openProjectDb } = await import('../src/db.js');
const wb = await import('../src/workbench/workbench.js');
const { pythonStart } = await import('../src/workbench/startServer.js');
const { DRIVE_PYTHON } = await import('../src/workbench/bootInside.js');
const { setEngineForTests } = await import('../src/core/containerEngine.js');
const { setIsolationRequired } = await import('../src/sandbox/container.js');
const { runtimeController, whereItAnswers } = await import('../src/runtime/controller.js');

openProjectDb(path.join(tmp, 'p.sqlite'));
initCoreSchema();
test.after(async () => { closeProjectDb(); (await import('../src/platform/platformDb.js')).pdb.close(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* somebody still holds it */ } });

function project(name, files) {
  const root = path.join(tmp, name);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text, { mode: 0o755 });
  }
  setActiveProjectConfig(resolveProjectConfig({ id: name, codePath: root, baseBranch: 'main' }));
  return root;
}
const verify = (root) => wb.verifyLocalExecution({ sandboxRoot: root, iterationId: null });
const server = (paths) => `const answers = ${JSON.stringify(paths)};
require('node:http').createServer((q, s) => { s.statusCode = answers[q.url] ?? 404; s.end('x'); }).listen(process.env.PORT, '127.0.0.1');`;

/* ------------------------------------------------------------ Runtime page */

test('a project without a compose file is not a failure of the runtime', async () => {
  project('nothing', { 'lib/a.rs': '' });
  for (const act of ['up', 'restart', 'down']) {
    const s = await runtimeController[act]();
    assert.deepEqual([s.state, s.lastError], ['stopped', null], act);
    assert.match(s.note, /nothing to start here/i);
  }
  await runtimeController.heal('manual trigger');
  assert.equal(runtimeController.status().state, 'stopped');
  assert.ok(runtimeController.status().logs.every((l) => l.level !== 'error'));
  project('something', { 'compose.yaml': 'services: {}\n' });
  assert.equal(runtimeController.status().note, null);
});

test('the runtime names the services and the ports the compose file opened', () => {
  assert.equal(whereItAnswers([{ name: 'api', ports: '8000,8000' }, { name: 'db', ports: '' }, { name: 'web', ports: '3000' }]), 'api :8000, web :3000');
  assert.equal(whereItAnswers([{ name: 'worker', ports: '' }]), 'no port open on this machine');
});

/* ------------------------------------------------------------ boot check */

test('nothing to start is said plainly and is never a failure', async () => {
  const r = await verify(project('library', { 'pyproject.toml': '', 'mylib/a.py': 'x = 1\n' }));
  // No mark: a full one for a check that proved nothing lifted the total of every run of a library.
  assert.deepEqual([r.ok, r.checked, r.score, r.failures], [true, false, null, []]);
  assert.match(r.summary, /nothing to start here/i);
  for (const c of Object.values(r.checks)) assert.ok(c.skipped);
});

test('the server is asked on the path its own health check names', async () => {
  const pkg = { 'api/package.json': '{"scripts":{"start":"node main.js"}}' };
  const good = await verify(project('own-path', { ...pkg, 'api/main.js': server({ '/ready': 200 }), 'compose.yaml': 'services:\n  api:\n    build: ./api\n    healthcheck:\n      test: curl -f http://localhost:8000/ready\n' }));
  assert.match(good.checks.backend.detail, /answered \/ready \(200\)/);
  const bad = await verify(project('own-path-bad', { ...pkg, 'api/main.js': server({ '/ready': 503 }), 'api/Dockerfile': 'FROM node\nHEALTHCHECK CMD wget -q http://127.0.0.1:${PORT}/ready\n' }));
  assert.deepEqual([bad.ok, bad.score], [false, 0]);
  assert.match(bad.checks.backend.detail, /\/ready returned 503/);
  const usual = await verify(project('usual', { ...pkg, 'api/main.js': server({ '/api/health': 200 }) }));
  assert.match(usual.checks.backend.detail, /answered \/api\/health \(200\)/);
  const none = await verify(project('no-path', { ...pkg, 'api/main.js': server({}) }));
  assert.ok(none.ok, 'a server that answers has started, whatever it answers');
});

test('the start command is read from the files that declare it, on a port of our own', () => {
  const start = (name, files, dir = '.') => pythonStart(project(name, files), dir, 4321)?.args?.join(' ');
  assert.equal(start('s-docker', { 'api/Dockerfile': 'FROM python\nCMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "4", "--reload"]\n', 'api/requirements.txt': '' }, 'api'), '-m uvicorn app.main:app --host 127.0.0.1 --port 4321 --workers 1');
  assert.equal(start('s-proc', { Procfile: 'release: python manage.py migrate\nweb: gunicorn shop.wsgi -b 0.0.0.0:$PORT\n' }), '-m gunicorn shop.wsgi -b 127.0.0.1:4321');
  assert.equal(start('s-chain', { 'docker-compose.yml': 'services:\n  db:\n    image: postgres\n  api:\n    build:\n      context: ./srv\n    command: >-\n      sh -c "python manage.py migrate && python manage.py runserver 0.0.0.0:8000"\n', 'srv/manage.py': '' }, 'srv'), 'manage.py runserver 127.0.0.1:4321 --noreload');
  assert.equal(start('s-django', { 'manage.py': '' }), 'manage.py runserver 127.0.0.1:4321 --noreload');
  assert.equal(start('s-env', { Dockerfile: 'CMD python main.py\n', 'main.py': 'import os\nos.environ["PORT"]\n' }), 'main.py');
  assert.equal(start('s-fixed', { Dockerfile: 'CMD python main.py\n', 'main.py': 'serve(8000)\n' }), undefined, 'a port we cannot choose may belong to something that is running');
  assert.equal(start('s-other', { Dockerfile: 'CMD ["/app/server"]\n' }), undefined);
});

test('a Python server is not started without its own environment', async () => {
  const r = await verify(project('no-venv', { 'requirements.txt': 'django\n', 'manage.py': 'raise SystemExit(1)\n' }));
  assert.ok(r.ok);
  assert.match(r.checks.backend.detail, /no virtual environment/);
});

const mvnw = (code) => ({ mvnw: `#!/bin/sh\necho "Pay.java:3: error"\nexit ${code}\n`, 'mvnw.cmd': `@echo Pay.java:3: error\r\n@exit /b ${code}\r\n` });

test('a compiled project is compiled, with the command its manifest calls for', async () => {
  const good = await verify(project('mvn-good', { 'pom.xml': '', ...mvnw(0) }));
  assert.deepEqual([good.ok, good.score, good.checks.build.ok], [true, 100, true]);
  assert.match(good.checks.build.detail, /maven/);
  const bad = await verify(project('mvn-bad', { 'core/pom.xml': '', 'core/mvnw': mvnw(1).mvnw, 'core/mvnw.cmd': mvnw(1)['mvnw.cmd'] }));
  assert.deepEqual([bad.ok, bad.score], [false, 0]);
  assert.match(bad.summary, /core does not compile/);
  assert.match(bad.checks.build.output, /Pay\.java:3/);
});

test('every service has to parse, in the language it is written in', async () => {
  const good = await verify(project('svc-good', { 'services/pay/src/index.js': 'export const a = 1;\n', 'services/mail/index.ts': 'export const a: number = 1;\n', 'services/lib/README.md': '' }));
  assert.ok(good.checks.services.ok, good.checks.services.detail);
  const bad = await verify(project('svc-bad', { 'services/pay/src/index.js': 'const = 1;\n', 'services/ok/index.js': '' }));
  assert.equal(bad.ok, false);
  assert.match(bad.checks.services.detail, /1\/2 service\(s\) fail to load: pay/);
});

test('a check leaves nothing behind that a later commit would pick up', async () => {
  const root = project('leftovers', {
    'pom.xml': '',
    mvnw: '#!/bin/sh\nmkdir -p target && echo x > target/app.jar && echo x > new.txt\n',
    'mvnw.cmd': '@mkdir target\r\n@echo x> target\\app.jar\r\n@echo x> new.txt\r\n',
  });
  execFileSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, 'of-the-agent.txt'), 'kept');
  const r = await verify(root);
  assert.ok(r.checks.build.ok && !r.checks.build.skipped, r.checks.build.detail);
  assert.deepEqual([fs.existsSync(path.join(root, 'target/app.jar')), fs.existsSync(path.join(root, 'new.txt')), fs.existsSync(path.join(root, 'of-the-agent.txt'))], [false, false, true]);
});

/* ------------------------------------------------------------ in a container */

/** What the engine does, as a program of its own. */
function playEngine(home, load) {
  const files = load('node:fs');
  const work = `${home.split('\\').join('/')}/work`;
  const act = load('node:path').basename(process.argv[1], '.js');
  const args = process.argv.slice(2);
  files.appendFileSync(`${home}/log`, `${JSON.stringify([act, ...args])}\n`);
  if (act === 'create') { files.writeFileSync(`${home}/made`, JSON.stringify(args)); console.log('a'.repeat(64)); }
  if (act === 'cp') files.cpSync(args[0], work, { recursive: true });
  if (act !== 'start') return;
  const made = JSON.parse(files.readFileSync(`${home}/made`, 'utf8'));
  const cmd = made.slice(made.indexOf('node:22-slim') + 2).map((a) => a.split('/work').join(work)); // after the image and `node`
  const r = load('node:child_process').spawnSync(process.execPath, cmd, { encoding: 'utf8', cwd: work });
  process.stdout.write((r.stdout || '') + (r.stderr || ''));
  process.exitCode = r.status;
}

/**
 * An engine that keeps its promises without being one: what is copied goes to a folder of its own, and what is started
 * runs there. ISL calls it as `<bin> create …`, and the bin is Node, which looks for a file of that name in the folder of this process.
 */
function fakeEngine(root) {
  const home = path.join(tmp, `engine-${path.basename(root)}`);
  fs.mkdirSync(path.join(home, 'work'), { recursive: true });
  const engine = path.join(home, 'engine.js');
  fs.writeFileSync(engine, `(${playEngine})(${JSON.stringify(home)}, require);`);
  for (const act of ['run', 'create', 'cp', 'start', 'rm']) fs.writeFileSync(path.join(root, `${act}.js`), `require(${JSON.stringify(engine)});`);
  process.chdir(root);
  setEngineForTests({ running: true, runtime: 'docker', bin: process.execPath });
  return () => fs.readFileSync(path.join(home, 'log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

test('a server that needs nothing of this machine starts in a container, with the network off', async (t) => {
  const here = process.cwd();
  t.after(() => { process.chdir(here); setEngineForTests(null); setIsolationRequired(false); });
  const pkg = { 'api/package.json': '{"scripts":{"start":"node main.js"}}' };
  setIsolationRequired(true);
  const good = project('boxed', { ...pkg, 'api/main.js': server({ '/health': 200 }) });
  const calls = fakeEngine(good);
  const r = await verify(good);
  assert.deepEqual([r.ok, r.checks.backend.ok, r.checks.backend.isolated], [true, true, true], JSON.stringify(r.checks.backend));
  assert.match(r.checks.backend.detail, /answered \/health \(200\)/, 'the usual paths are asked one after the other');
  const created = calls().find((c) => c[0] === 'create');
  assert.equal(created[created.indexOf('--network') + 1], 'none');
  assert.equal(calls().at(-1)[0], 'rm');

  const bad = project('boxed-bad', { ...pkg, 'api/main.js': 'console.error("no database"); process.exit(3);' });
  fakeEngine(bad);
  const broken = await verify(bad);
  assert.match(broken.checks.backend.detail, /exited on boot \(code 3\)/);
  assert.match(broken.checks.backend.output, /no database/);
});

test('with only isolated runs, what cannot go in a container is not started, and says why', async (t) => {
  t.after(() => { setEngineForTests(null); setIsolationRequired(false); });
  setIsolationRequired(true);
  setEngineForTests({ running: false, reason: 'no engine here' });
  const marker = path.join(tmp, 'it-ran');
  const root = project('refused', { 'api/package.json': '{"scripts":{"start":"node main.js"}}', 'api/main.js': `require('node:fs').writeFileSync(${JSON.stringify(marker)}, '');`, 'core/pom.xml': '', 'core/mvnw': mvnw(0).mvnw, 'core/mvnw.cmd': mvnw(0)['mvnw.cmd'] });
  const r = await verify(root);
  assert.deepEqual([r.ok, r.checked, r.score, fs.existsSync(marker)], [true, false, null, false]);
  for (const c of [r.checks.backend, r.checks.build]) assert.match(c.detail, /only allows isolated runs, and no engine here/);
});

test('who asks the server for its health in there says the same in Python', async (t) => {
  const python = ['python3', 'python'].find((p) => { try { return /^Python 3/.test(execFileSync(p, ['--version'], { encoding: 'utf8' })); } catch { return false; } });
  if (!python) return t.skip('no Python on this machine');
  const root = project('py', { 'main.py': 'import os\nfrom http.server import BaseHTTPRequestHandler, HTTPServer\nclass H(BaseHTTPRequestHandler):\n  def do_GET(self):\n    self.send_response(200 if self.path == "/ready" else 404)\n    self.end_headers()\nHTTPServer(("127.0.0.1", int(os.environ["PORT"])), H).serve_forever()\n', 'bad.py': 'raise SystemExit("no database")\n' });
  const port = 20000 + Math.floor(Math.random() * 20000);
  const ask = (file) => JSON.parse(execFileSync(python, ['-c', DRIVE_PYTHON, JSON.stringify({ cwd: root, args: [file], base: `http://127.0.0.1:${port}`, paths: ['/none', '/ready'], env: { PORT: String(port) } })], { encoding: 'utf8' }).trim().split('\n').at(-1));
  assert.deepEqual([ask('main.py').status, ask('main.py').path], [200, '/ready']);
  const bad = ask('bad.py');
  assert.deepEqual([bad.exited, bad.output.trim()], [1, 'no database']);
  return undefined;
});

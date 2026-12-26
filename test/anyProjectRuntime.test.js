import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/** Running, repairing and talking about a project that has neither a `backend/` nor a `frontend/`. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-run-'));
process.env.ISL_DATA_DIR = path.join(tmp, 'data');
// The runtime checkout lives in the temporary folder of the machine: never the one a live stack uses.
for (const k of ['TEMP', 'TMP', 'TMPDIR']) process.env[k] = tmp;

const { resolveProjectConfig, setActiveProjectConfig, iteration } = await import('../src/config.js');
const { closeProjectDb, initCoreSchema, openProjectDb } = await import('../src/db.js');
const compose = await import('../src/runtime/compose.js');
const ops = await import('../src/runtime/opsAgent.js');
const chat = await import('../src/chat.js');
const tools = await import('../src/tools/index.js');
const { setContext } = await import('../src/context/contextDb.js');

openProjectDb(path.join(tmp, 'p.sqlite'));
initCoreSchema();
// The platform database has no close, and Windows does not delete an open file.
test.after(async () => { closeProjectDb(); (await import('../src/platform/platformDb.js')).pdb.close(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* somebody still holds it */ } });

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
function write(root, files) {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}
function project(name, files) {
  const root = write(path.join(tmp, name), files);
  setActiveProjectConfig(resolveProjectConfig({ id: name, codePath: root, baseBranch: 'main' }));
  return root;
}
function repo(name, files) {
  const root = project(name, { '.gitignore': '.env*\n*.env\n!.env.example\n', ...files });
  git(root, 'init', '-q');
  git(root, 'add', '-A');
  git(root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one');
  git(root, 'branch', iteration.workBranch);
  return root;
}

/* ------------------------------------------------------------ compose */

test('the work checkout receives the env files of every project, and one checkout serves one project', () => {
  repo('stack', { 'compose.yaml': 'services:\n  db:\n    env_file:\n      - ./.envs/local/db\n      - "api/.env"\n', 'api/main.py': 'print(1)\n', '.env.example': 'A=\n' });
  write(path.join(tmp, 'stack'), { '.env': 'A=1\n', 'api/.env': 'B=2\n', 'config/db.env': 'C=3\n', '.envs/local/db': 'D=4\n', 'node_modules/x/.env': 'no\n' });
  const one = compose.ensureWorkCheckout();
  assert.equal(fs.readFileSync(path.join(one, '.env'), 'utf8'), 'A=1\n');
  assert.equal(fs.readFileSync(path.join(one, 'api/.env'), 'utf8'), 'B=2\n');
  assert.equal(fs.readFileSync(path.join(one, 'config/db.env'), 'utf8'), 'C=3\n');
  assert.equal(fs.readFileSync(path.join(one, '.envs/local/db'), 'utf8'), 'D=4\n');
  assert.ok(!fs.existsSync(path.join(one, 'node_modules')));

  repo('other', { 'compose.yaml': 'services: {}\n', 'only-here.go': 'package x\n' });
  const two = compose.ensureWorkCheckout();
  assert.ok(fs.existsSync(path.join(two, 'only-here.go')), 'the second project must not boot the code of the first');
});

test('a project without a compose file says so, and nothing is asked to a model', async () => {
  const root = project('library', { 'pyproject.toml': '', 'mylib/a.py': '' });
  assert.equal(compose.getComposeFile(), null);
  const r = await ops.diagnoseAndFix({ target: 'main', targetRoot: root, logs: 'x' });
  assert.equal(r.path, null);
  assert.match(r.diagnosis, /no compose file/i);
});

test('a checkout made before there was one per project stays with its project', () => {
  const shared = path.join(tmp, 'isl-runtime-work');
  const mine = repo('veteran', { 'a.go': 'package a\n' });
  git(mine, 'worktree', 'add', '--detach', '-q', shared, 'HEAD');
  assert.equal(compose.ensureWorkCheckout(), shared);
  repo('newcomer', { 'b.go': 'package b\n' });
  assert.notEqual(compose.ensureWorkCheckout(), shared);
});

test('a contract with nothing in it is not reported as "no breaking changes"', async () => {
  const { contractDiffAgainst } = await import('../src/iteration/contractDiff.js');
  repo('papers', { 'notes.txt': 'x\n' });
  assert.equal((await contractDiffAgainst('HEAD')).ok, false);
  const root = repo('golib', { 'go.mod': 'module x\n', 'lib.go': 'package x\nfunc Open() {}\nfunc Close() {}\n' });
  write(root, { 'lib.go': 'package x\nfunc Open() {}\n' });
  assert.deepEqual((await contractDiffAgainst('HEAD')).diff.breaking.map((b) => b.detail), ['no longer exports: Close']);
});

/* ------------------------------------------------------------ ops agent */

test('the files named by a log are found in any language and layout', () => {
  const root = project('logs', {
    'compose.yaml': 'services: {}\n', 'shop/orders/api.py': '', 'cmd/api/main.go': '', 'core/src/main/java/acme/Pay.java': '',
    'apps/web/src/index.js': '', 'apps/admin/src/index.js': '', 'backend/server/app.js': '',
  });
  const found = (log) => ops.filesFromLogs(log, root);
  assert.deepEqual(found('api-1 | File "/app/shop/orders/api.py", line 3, in <module>'), ['shop/orders/api.py']);
  assert.deepEqual(found('panic: nil\n\t/go/src/app/cmd/api/main.go:12 +0x1d'), ['cmd/api/main.go']);
  assert.deepEqual(found('at acme.Pay.run(Pay.java:9)'), ['core/src/main/java/acme/Pay.java']);
  assert.deepEqual(found('admin-1 | Error at /app/src/index.js:4:1'), ['apps/admin/src/index.js'], 'the service name settles which one');
  assert.deepEqual(found('at /app/backend/server/app.js:3:1'), ['backend/server/app.js']);
  assert.deepEqual(found('at /app/node_modules/express/index.js:1'), []);
});

test('a repair may touch infrastructure files anywhere, and never a lockfile or a secret', () => {
  const bf = project('bf', { 'backend/server/a.js': '', 'backend/Dockerfile': '', 'deploy/compose.yaml': '', 'backend/prisma/schema.prisma': '' });
  const apply = (root, p) => ops.applyFix(root, { path: p, newContent: 'x', summary: 's' }).path;
  for (const p of ['backend/Dockerfile', 'deploy/compose.yaml', 'docker/nginx.conf', 'backend/server/a.js', 'backend/prisma/schema.prisma']) assert.equal(apply(bf, p), p);
  assert.throws(() => apply(bf, 'README.md'), /refusing/);
  const py = project('py', { 'pyproject.toml': '', 'app/main.py': '' });
  assert.equal(apply(py, 'app/main.py'), 'app/main.py');
  for (const p of ['poetry.lock', 'web/yarn.lock', 'go.sum', '.env', 'node_modules/x.js', '../out.py']) assert.throws(() => apply(py, p), /refusing/, p);
});

/* ------------------------------------------------------------ chat and agent tools */

test('the assistant is told what the project really is', () => {
  project('goservice', { 'go.mod': 'module x', 'cmd/api/main.go': '', 'internal/store/store.go': '' });
  const bare = chat.systemPrompt();
  assert.match(bare, /Go/);
  assert.match(bare, /internal/);
  assert.match(bare, /no profile yet/i);
  setContext('profile', { whatItIs: 'A ledger for small shops', stack: ['Go'] });
  const full = chat.systemPrompt();
  assert.match(full, /A ledger for small shops/);
  assert.doesNotMatch(full, /no profile yet/i);
});

test('the examples in the tool descriptions come from the project', () => {
  project('goservice2', { 'go.mod': 'module x', 'internal/store/store.go': '', 'internal/store/b.go': '', 'cmd/main.go': '' });
  const text = JSON.stringify([chat.CHAT_TOOLS, tools.TOOL_SCHEMAS]);
  assert.match(text, /internal\/\*\*\/\*\.go/);
  assert.doesNotMatch(text, /backend|frontend/i);
});

test('an agent sees the declarations of its language, and not the dependencies', async () => {
  project('pytools', { 'pkg/a.py': 'class Cart:\n    def add(self, x):\n        pass\n\nasync def load():\n    pass\n', '.venv/lib/dep.py': '', 'venv/lib/dep.py': '', 'pkg/__pycache__/a.pyc': '',
    'b.go': 'func Open(p string) error {\n}\n', 'c.rs': 'pub fn run() {}\n', 'd.js': 'export function go(a) {}\napp.get("/x", h)\n' });
  const t = tools.makeTools({ scope: {}, maxProposals: 1 });
  assert.match(await t.outline({ path: 'pkg/a.py' }), /1: class Cart[\s\S]*2: def add[\s\S]*5: async def load/);
  assert.match(await t.outline({ path: 'b.go' }), /1: func Open/);
  assert.match(await t.outline({ path: 'c.rs' }), /1: pub fn run/);
  assert.match(await t.outline({ path: 'd.js' }), /1: function go\(a\)\n2: GET \/x/);
  const listed = await t.list_files({});
  assert.doesNotMatch(listed, /venv|__pycache__/);
  assert.match(listed, /pkg\/a\.py/);
});

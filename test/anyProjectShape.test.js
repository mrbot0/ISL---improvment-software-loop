import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Planning, routing and the contract gate on repositories that have neither a `backend/` nor a
 * `frontend/`, next to one that has both: the first group is what used to fail, the second is what
 * must not change.
 */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-shape-'));
process.env.ISL_DATA_DIR = path.join(tmp, 'data');

const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { closeProjectDb, db, initCoreSchema, openProjectDb } = await import('../src/db.js');
await import('../src/db_iteration.js');
const { repoFactsBrief, repairPath, vetTaskPaths } = await import('../src/iteration/pathGuard.js');
const { chooseAgent, competenceMatrix, inferArea, networkSnapshot } = await import('../src/core/decisionNetwork.js');
const { diffContracts, snapshotContract } = await import('../src/iteration/contractDiff.js');
const { auditFrontend } = await import('../src/iteration/frontendAudit.js');
const { isTestPath, repoShape } = await import('../src/core/projectRoots.js');

test.after(() => { closeProjectDb(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

function project(name, files) {
  const root = path.join(tmp, name);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  setActiveProjectConfig(resolveProjectConfig({ id: name, codePath: root, baseBranch: 'main' }));
  return root;
}

const PYTHON = {
  'pyproject.toml': '', 'setup.py': '', 'README.md': '# x',
  'mylib/__init__.py': '', 'mylib/core/parser.py': 'def parse(x):\n    return x\n', 'mylib/io/files.py': '',
  'tests/test_parser.py': '', 'services/mailer.py': '', 'services/sms/client.py': '',
};
const GO = {
  'go.mod': 'module x', 'main.go': 'package main', 'cmd/api/main.go': 'package main',
  'internal/store/store.go': 'package store\nfunc Open() {}\n', 'internal/store/store_test.go': 'package store',
};
const MONOREPO = {
  'package.json': '{}', 'apps/web/package.json': '{}', 'apps/web/src/components/Button.tsx': 'export const Button = () => null;',
  'packages/core/package.json': '{}', 'packages/core/src/money.ts': 'export function round(){}',
  'apps/api/pyproject.toml': '', 'apps/api/routes/orders.py': '',
};
const REACT_SRC = { 'package.json': '{}', 'src/components/Button.jsx': '', 'src/hooks/useX.js': '', 'src/legacy/types.ts': '' };
const BACKEND_FRONTEND = {
  'backend/server/routes/orders.js': '', 'backend/server/middleware/auth.js': '', 'backend/prisma/schema.prisma': 'model A {\n  id Int\n}\n',
  'frontend/app/components/Card.jsx': '', 'services/pay/src/server.js': '',
};

/* ------------------------------------------------------------ path guard */

test('a real file of any project is a usable target', () => {
  project('py', PYTHON);
  for (const file of ['mylib/core/parser.py', 'setup.py', 'services/mailer.py', 'tests/test_parser.py']) {
    const v = vetTaskPaths({ kind: 'improvement', files: [file] });
    assert.deepEqual([v.viable, v.existingFiles], [true, [file]], `${file}: ${v.reason}`);
  }
  project('go', GO);
  assert.ok(vetTaskPaths({ kind: 'improvement', files: ['internal/store/store.go', 'main.go'] }).viable);
  assert.deepEqual(vetTaskPaths({ kind: 'feature', files: ['internal/cache/cache.go'] }).newFiles, ['internal/cache/cache.go']);
});

test('a path that exists is never rewritten into another layout', () => {
  project('react', REACT_SRC);
  assert.equal(repairPath('src/components/Button.jsx').path, 'src/components/Button.jsx');
  assert.equal(repairPath('src/legacy/types.ts').path, 'src/legacy/types.ts');
  assert.equal(repairPath('src/components/New.jsx').path, 'src/components/New.jsx');
  assert.equal(repairPath('src/hooks/useX.ts').path, 'src/hooks/useX.js');
});

test('a wrong root is repaired to the one real file it can mean, and an ambiguous one is not', () => {
  project('mono', MONOREPO);
  assert.equal(vetTaskPaths({ kind: 'improvement', files: ['frontend/src/components/Button.tsx'] }).files[0], 'apps/web/src/components/Button.tsx');
  assert.equal(vetTaskPaths({ kind: 'improvement', files: ['core/src/money.js'] }).files[0], 'packages/core/src/money.ts');
  assert.deepEqual(vetTaskPaths({ kind: 'feature', files: ['core/src/tax.ts'] }).newFiles, ['packages/core/src/tax.ts']);
  project('twins', { 'a/util/x.py': '', 'b/util/x.py': '' });
  assert.equal(vetTaskPaths({ kind: 'improvement', files: ['lib/util/x.py'] }).viable, false);
});

test('an invented top-level folder or language is refused with the real ones in the reason', () => {
  project('py2', PYTHON);
  const folder = vetTaskPaths({ kind: 'feature', files: ['backend/routes.py'] });
  assert.equal(folder.viable, false);
  assert.match(folder.reason, /mylib/);
  const lang = vetTaskPaths({ kind: 'feature', files: ['mylib/core/parser.ts'] });
  assert.equal(lang.viable, false);
  assert.match(lang.reason, /TypeScript.*Python/);
  project('cpp', { 'CMakeLists.txt': '', 'src/a.cpp': '', 'src/a.hpp': '' });
  assert.ok(vetTaskPaths({ kind: 'feature', files: ['src/b.h'] }).viable, 'a header belongs with C++');
  project('py2', {});
  // A first folder of documentation, or a first CI file, is not an invention.
  assert.ok(vetTaskPaths({ kind: 'feature', files: ['docs/usage.md'] }).viable);
  assert.ok(vetTaskPaths({ kind: 'feature', files: ['mylib/schema.sql'] }).viable);
});

test('the facts given to the planner are those of the project', () => {
  project('py3', PYTHON);
  const py = repoFactsBrief();
  assert.match(py, /Python/);
  assert.match(py, /mylib/);
  assert.doesNotMatch(py, /JAVASCRIPT|React|Express|backend|frontend|Prisma/i);
  project('mono2', MONOREPO);
  const mono = repoFactsBrief();
  assert.match(mono, /apps\/web \(package\.json\)/);
  assert.match(mono, /TypeScript/);
  assert.doesNotMatch(mono, /NO TypeScript/i);
});

test('with a backend/ and a frontend/ the repairs and the refusals stay the same', () => {
  project('bf', BACKEND_FRONTEND);
  const files = (kind, f) => vetTaskPaths({ kind, files: [f] });
  assert.equal(files('improvement', 'frontend/src/components/Card.tsx').files[0], 'frontend/app/components/Card.jsx');
  assert.equal(files('feature', 'src/components/New.tsx').files[0], 'frontend/app/components/New.jsx');
  assert.deepEqual(files('feature', 'backend/server/middleware/__tests__/auth.test.js').newFiles, ['backend/server/middleware/__tests__/auth.test.js']);
  assert.match(files('improvement', 'services/inventory/src/server.js').reason, /"inventory" that does not exist.*pay/);
  assert.match(files('feature', 'scripts/x.js').reason, /not under any real source directory/);
  assert.match(files('improvement', 'prisma/schema.prisma').reason, /migration/);
  const brief = repoFactsBrief();
  assert.match(brief, /backend\/server.*routes/);
  assert.match(brief, /frontend\/app/);
  assert.match(brief, /NO TypeScript/);
  assert.match(brief, /backend\/prisma\/schema\.prisma/);
});

/* ------------------------------------------------------------ decision network */

test('an area is a folder the project has', () => {
  project('mono3', MONOREPO);
  assert.equal(inferArea(['apps/web/src/components/Button.tsx']), 'apps/web');
  assert.equal(inferArea(['packages/core/src/money.ts']), 'packages/core');
  project('py4', PYTHON);
  assert.equal(inferArea(['mylib/core/parser.py', 'tests/test_parser.py']), 'mylib');
  assert.equal(inferArea(['setup.py']), 'project');
  assert.equal(inferArea([]), 'project');
  project('bf2', BACKEND_FRONTEND);
  assert.deepEqual([['backend/server/a.js'], ['frontend/app/a.jsx'], ['services/pay/a.js'], ['scripts/a.js'], []].map((f) => inferArea(f)), ['backend', 'frontend', 'services', 'scripts', 'project']);
});

test('the specialist fits the file in any layout', () => {
  openProjectDb(path.join(tmp, 'route.sqlite'));
  initCoreSchema();
  project('mono4', MONOREPO);
  const who = (f, hint) => chooseAgent({ files: [f], hint }).agent;
  assert.equal(who('apps/web/src/components/Button.tsx'), 'frontend');
  assert.equal(who('internal/store/store_test.go'), 'tests');
  assert.equal(who('tests/test_parser.py'), 'tests');
  // "compose" and "docker" inside a name are not infrastructure, and "latest/" is not a test folder.
  assert.equal(who('music/composer.py'), 'quality');
  assert.equal(who('composeApp/src/Main.kt'), 'quality');
  assert.equal(who('pkg/latest/feed.go'), 'quality');
  for (const f of ['docker-compose.yml', 'deploy/compose.prod.yaml', 'docker/nginx.conf', 'api/Dockerfile', '.github/workflows/ci.yml', 'infra/main.tf']) assert.equal(who(f), 'infra', f);
  assert.equal(who('backend/server/mail/welcome.html'), 'quality');
  assert.equal(who('frontend/app/store.js'), 'frontend');
  assert.equal(who('services/pay/src/a.js'), 'services');
});

test('outcomes stored under the old default area count for the folder they were about', () => {
  openProjectDb(path.join(tmp, 'history.sqlite'));
  initCoreSchema();
  const add = (agent, area, files, status) => {
    const it = db.prepare("INSERT INTO iterations (status, started_at) VALUES (?, 1)").run(status === 'done' ? 'committed' : 'rolled_back').lastInsertRowid;
    db.prepare("INSERT INTO tasks (iteration_id, kind, title, files, agent, area, status) VALUES (?, 'improvement', 't', ?, ?, ?, ?)").run(it, JSON.stringify(files), agent, area, status);
  };
  add('quality', 'backend', ['mylib/core/parser.py'], 'done');
  add('quality', 'backend', ['mylib/io/files.py'], 'done');
  add('quality', null, ['mylib/io/files.py'], 'failed');
  add('quality', 'mylib', ['mylib/io/files.py'], 'done');
  add('quality', 'services', ['services/sms/client.py'], 'done');

  project('py5', PYTHON);
  const m = competenceMatrix();
  assert.deepEqual(m.byPair.get('quality:mylib'), { attempts: 4, landed: 3, failed: 1 });
  assert.equal(m.byPair.get('quality:services').attempts, 1);
  assert.equal(m.byAgent.get('quality').attempts, 5);
  assert.deepEqual(networkSnapshot().areas, ['mylib', 'services']);

  project('bf3', BACKEND_FRONTEND);
  assert.equal(competenceMatrix().byPair.get('quality:mylib').attempts, 4, 'a backend/ next to it changes nothing: the files say what a row was about');
});

/* ------------------------------------------------------------ contract gate */

test('a schema is part of the contract wherever it lives', () => {
  const root = project('schema', { 'package.json': '{}', 'packages/db/prisma/schema.prisma': 'model User {\n  id Int\n  email String\n}\n', 'src/api.graphql': 'type Q {\n  a: Int\n}\n' });
  const before = snapshotContract(root);
  assert.deepEqual(Object.keys(before.db.models), ['User']);
  assert.deepEqual(Object.keys(before.graphql), ['type Q']);
  fs.writeFileSync(path.join(root, 'packages/db/prisma/schema.prisma'), 'model User {\n  id Int\n}\n');
  assert.deepEqual(diffContracts(before, snapshotContract(root)).breaking.map((b) => [b.kind, b.subject]), [['column-dropped', 'User.email']]);
});

test('two schemas with a model of the same name are compared separately', () => {
  const root = project('schemas', { ...BACKEND_FRONTEND, 'services/pay/prisma/schema.prisma': 'model A {\n  id Int\n  total Int\n}\n' });
  const { models } = snapshotContract(root).db;
  assert.deepEqual(Object.keys(models.A), ['id'], 'the main schema keeps the plain names');
  assert.deepEqual(Object.keys(models['services/pay/prisma: A']), ['id', 'total']);
});

test('the public surface is read in the language of the project', () => {
  const root = project('poly', {
    'lib/a.py': 'def load(): pass\nasync def fetch(): pass\ndef _private(): pass\n@app.get("/items")\ndef items(): pass\n',
    'b.go': 'package b\ntype Store struct{}\nfunc open() {}\nfunc (s *Store) Close() {}\nfunc r() { mux.HandleFunc("/health", h) }\n',
    'c/C.java': 'public class C {\n  public int total(int a) { return a; }\n  private int hidden() { return 1; }\n  @PostMapping("/pay") public void pay() {}\n}\n',
    'd/src/lib.rs': 'pub fn run() {}\nfn inner() {}\n', 'e.rb': 'class Cart\n  def add; end\nend\n',
    'f/F.kt': 'class F {\n  fun go() {}\n\n  private fun no() {}\n}\n', 'g_test.go': 'package b\nfunc TestX() {}\n',
  });
  const s = snapshotContract(root);
  assert.deepEqual(s.exports['lib/a.py'], ['fetch', 'items', 'load']);
  assert.deepEqual(s.exports['b.go'], ['Close', 'Store']);
  assert.deepEqual(s.exports['c/C.java'], ['C', 'pay', 'total']);
  assert.deepEqual(s.exports['d/src/lib.rs'], ['run']);
  assert.deepEqual(s.exports['e.rb'], ['Cart', 'add']);
  assert.deepEqual(s.exports['f/F.kt'], ['F', 'go']);
  assert.equal(s.exports['g_test.go'], undefined);
  assert.deepEqual(Object.keys(s.routes).sort(), ['ANY /health', 'GET /items', 'POST /pay']);
});

/* ------------------------------------------------------------ interface audit */

test('the interface audit finds the interface wherever it is, in every template it reads', () => {
  const root = project('ui', {
    'package.json': '{}', 'pkgs/site/A.vue': '<template><div @click="go">x</div><img src="a"></template>', 'pkgs/site/B.svelte': '<span on:click={go}>x</span>',
    'pkgs/site/__tests__/C.jsx': '<img src="a"/>',
  });
  const r = auditFrontend({ root });
  assert.deepEqual([r.scanned, r.totals['click-non-interactive'], r.totals['img-no-alt']], [2, 2, 1]);
});

/* ------------------------------------------------------------ structure */

test('the shape of a repository: languages, projects and folders, without dependencies', () => {
  const root = project('shape', { ...PYTHON, 'node_modules/x/a.js': '', '.venv/lib/z.js': '', 'venv/lib/z.js': '' });
  const s = repoShape(root);
  assert.deepEqual(s.languages.map((l) => l.key), ['python']);
  assert.deepEqual(s.projects, [{ dir: '.', manifests: ['pyproject.toml', 'setup.py'] }]);
  assert.deepEqual(s.folders.map((f) => f.dir), ['mylib', 'services', 'tests']);
});

test('tests are recognised in every language', () => {
  for (const f of ['a/__tests__/x.js', 'x.spec.ts', 'pkg/x_test.go', 'tests/test_a.py', 'test_a.py', 'spec/a_spec.rb', 'app/src/test/java/A.java', 'src/OrderTest.java', 'AppTests/A.swift', 'conftest.py']) assert.ok(isTestPath(f), f);
  for (const f of ['src/latest/x.js', 'src/contest.py', 'src/attest.go', 'src/Contest.java']) assert.ok(!isTestPath(f), f);
});

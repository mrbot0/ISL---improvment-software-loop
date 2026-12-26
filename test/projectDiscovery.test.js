import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/** What ISL takes for the product, the main language and the forbidden paths of a repository it has never seen. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-discovery-'));
process.env.ISL_DATA_DIR = path.join(tmp, 'self', 'state');

const config = await import('../src/config.js');
const { matchesAny } = await import('../src/glob.js');
const { resolveProjectConfig, setActiveProjectConfig } = config;

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function project(name, files) {
  const root = path.join(tmp, name);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}
const resolve = (name, files) => resolveProjectConfig({ id: name, codePath: project(name, files), baseBranch: 'main' });
const of = (...names) => Object.fromEntries(names.map((n) => [n, '']));

test('a backend in another language is part of the product, beside a frontend/src', () => {
  const r = resolve('py-backend', of('backend/app/main.py', 'backend/app/models.py', 'backend/manage.py', 'backend/tests/test_a.py', 'backend/requirements.txt', 'frontend/src/App.jsx'));
  assert.deepEqual(r.productDirs, ['backend', 'frontend/src']);
  assert.deepEqual(r.codeDirs, ['backend', 'frontend/src']);
  assert.deepEqual(r.repoFacts.backendDirs, ['backend']);
  assert.equal(r.repoFacts.frontendDir, 'frontend/src');
  assert.ok(matchesAny('backend/app/main.py', r.surfaceGlobs.backend));
  assert.ok(matchesAny('backend/tests/test_a.py', r.surfaceGlobs.tests));
  assert.ok(matchesAny('backend/app/main.py', r.productWriteGlobs));
});

test('a product folder beside backend and frontend is seen, whatever it is called', () => {
  const r = resolve('mobile', of('backend/src/a.js', 'frontend/src/App.jsx', 'mobile/pubspec.yaml', 'mobile/lib/main.dart', 'shared/rules.js', 'engine/src/main/java/acme/deep/Pay.java', 'docs/a.md'));
  assert.deepEqual(r.productDirs, ['backend/src', 'frontend/src', 'docs', 'engine', 'mobile', 'shared']);
  assert.ok(matchesAny('mobile/lib/main.dart', r.surfaceGlobs.all));
});

test('code beside a known folder of the same side is seen too', () => {
  const r = resolve('siblings', of('backend/src/a.js', 'backend/workers/mail.py', 'frontend/app/page.tsx', 'frontend/components/Card.tsx'));
  assert.deepEqual(r.productDirs, ['backend/src', 'backend/workers', 'frontend/app', 'frontend/components']);
  assert.ok(matchesAny('backend/workers/mail.py', r.surfaceGlobs.backend));
  assert.ok(matchesAny('frontend/components/Card.tsx', r.surfaceGlobs.frontend));
});

test('a layout whose code was all seen already gives the same answer', () => {
  const r = resolve('known', of(
    'backend/server/a.js', 'backend/src/b.js', 'backend/tests/c.test.js', 'backend/prisma/schema.prisma', 'backend/scripts/seed.js', 'backend/package.json',
    'frontend/app/a.jsx', 'frontend/src/b.jsx', 'frontend/public/sw.js', 'frontend/e2e/helper.js', 'frontend/node_modules/x/a.js',
    'services/pay/a.js', 'docs/a.md', 'scripts/x.js', 'tools/y.py', 'infra/main.tf', 'docker/start.sh', 'db/one.sql', 'dist/a.js', '.hidden/a.js', '_archive/old.js', 'tests/a.test.js',
  ));
  assert.deepEqual(r.productDirs, ['backend/server', 'backend/src', 'backend/tests', 'frontend/app', 'frontend/src', 'services', 'docs']);
  assert.deepEqual(r.codeDirs, ['backend/server', 'backend/src', 'frontend/app', 'frontend/src', 'services']);
  assert.deepEqual(r.surfaceGlobs.backend, ['backend/server/**/*.js', 'backend/src/**/*.js']);
  assert.deepEqual(r.surfaceGlobs.frontend, ['frontend/app/**/*.jsx', 'frontend/app/**/*.js', 'frontend/src/**/*.jsx', 'frontend/src/**/*.js']);
  assert.deepEqual(r.surfaceGlobs.services, ['services/**/*.js']);
  assert.equal(r.repoFacts.language, 'javascript');
});

test('a folder git ignores is not the product', () => {
  const files = { ...of('backend/src/a.js', 'reports/chart.js', 'mobile/a.swift'), '.gitignore': 'reports/\n' };
  const root = project('ignored', files);
  execFileSync('git', ['init', '-q'], { cwd: root });
  assert.deepEqual(resolveProjectConfig({ id: 'i', codePath: root, baseBranch: 'main' }).productDirs, ['backend/src', 'mobile']);
});

test('the main language is the one the project is written in', () => {
  const language = (name, ...files) => resolve(name, of(...files)).repoFacts.language;
  assert.equal(language('l-py', 'app/a.py', 'app/b.py', 'web/a.js'), 'python');
  assert.equal(language('l-go', 'go.mod', 'main.go', 'cmd/api/main.go', 'run.sh'), 'go');
  assert.equal(language('l-java', 'pom.xml', 'src/main/java/acme/a/b/Pay.java'), 'java');
  assert.equal(language('l-ts', 'src/a.ts', 'src/b.tsx', 'x.js'), 'typescript');
  assert.equal(language('l-js', 'src/a.js', 'src/b.jsx'), 'javascript');
  assert.equal(language('l-tf', 'main.tf', 'net.tf'), 'terraform');
  assert.equal(language('l-none', 'notes.txt'), null);
  assert.equal(language('l-tests', 'src/a.rs', 'tests/a.py', 'tests/b.py'), 'rust', 'a suite in another language does not decide');
});

test('in a repository that is one product, the test surface is the whole of it', () => {
  const r = resolve('one', of('go.mod', 'main.go', 'services/pay/pay.go'));
  assert.deepEqual(r.productDirs, ['.']);
  assert.ok(matchesAny('internal/x_test.go', r.surfaceGlobs.tests) || !r.surfaceGlobs.tests.length);
});

test('only what is right everywhere is forbidden', () => {
  setActiveProjectConfig(resolve('deny', of('agents/a.py')));
  for (const f of ['agents/planner.py', 'src/logs/reader.go', 'logs/format.rs', '_archive/x.js', 'graphify-out/x.js']) assert.ok(!matchesAny(f, config.DENY_GLOBS), f);
  for (const f of ['node_modules/a/b.js', 'web/node_modules/a.js', '.git/config', '.claude/settings.json', 'a/.claude/x', '.data/platform.db', 'x/.data/a', 'server.log', 'img/a.png', 'package-lock.json']) assert.ok(matchesAny(f, config.DENY_GLOBS), f);
});

test('when ISL improves itself its data and its settings stay out of reach, wherever the data is', () => {
  setActiveProjectConfig(resolveProjectConfig({ id: 'self', codePath: project('self', of('src/server.js')), baseBranch: 'main' }));
  for (const f of ['.data/projects/a/agents.db', 'state/platform.db']) assert.ok(matchesAny(f, config.DENY_GLOBS), f);
  assert.ok(matchesAny('.env', config.SECRET_GLOBS));
  setActiveProjectConfig(resolve('other', of('state/a.py')));
  assert.ok(!matchesAny('state/a.py', config.DENY_GLOBS));
});

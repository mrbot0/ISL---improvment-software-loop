import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { owningProject, projectRoots, projectsTouched } from '../src/core/projectRoots.js';
import { projectEnv } from '../src/core/projectEnv.js';
import { resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { changedFiles, createSandbox, overlayWorkingTree, removeWorktree, stageProductAndDiff, statusEntries } from '../src/sandbox/worktree.js';
import { findServer } from '../src/workbench/startServer.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-layout-'));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const write = (base, files) => {
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true });
    fs.writeFileSync(path.join(base, rel), text);
  }
  return base;
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const commitAll = (cwd) => { git(cwd, 'init', '-q'); git(cwd, 'add', '-A'); git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one'); };

test('projects are found by their manifest, at any depth and in any language', () => {
  const r = write(path.join(root, 'mono'), {
    'services/payments/package.json': '{}', 'services/search/go.mod': 'module x', 'mobile/pubspec.yaml': '',
    'node_modules/dep/package.json': '{}', 'docs/readme.md': '',
  });
  assert.deepEqual(projectRoots(r).sort(), ['mobile', 'services/payments', 'services/search']);
  assert.equal(owningProject('services/payments/src/x.js', projectRoots(r)), 'services/payments');
  assert.equal(owningProject('tools/x.js', projectRoots(r)), null);
  // The service's own suite, which a lookup by top-level folder never found.
  assert.ok(projectsTouched(r, ['services/payments/src/x.js']).includes('services/payments'));
});

test('a repository with src/ and docs/ is judged on its code, not on its documentation', () => {
  const r = write(path.join(root, 'plain'), { 'package.json': '{}', 'src/a.js': '', 'docs/a.md': '' });
  assert.deepEqual(resolveProjectConfig({ codePath: r, baseBranch: 'main' }).productDirs, ['.']);
  const known = write(path.join(root, 'known'), { 'backend/src/a.js': '', 'docs/a.md': '' });
  assert.deepEqual(resolveProjectConfig({ codePath: known, baseBranch: 'main' }).productDirs, ['backend/src', 'docs']);
});

test('the sandbox links the dependencies of every project, never stages the links and never deletes what they point to', async () => {
  const r = write(path.join(root, 'linked'), { '.gitignore': 'node_modules/\n', 'package.json': '{}', 'services/pay/package.json': '{}', 'a.js': '1\n' });
  commitAll(r);
  write(r, { 'node_modules/dep/index.js': 'x', 'services/pay/node_modules/dep/index.js': 'x' });
  setActiveProjectConfig(resolveProjectConfig({ id: `t${process.pid}`, codePath: r }));
  const dir = await createSandbox([{ path: 'a.js', newContent: '2\n' }]);
  assert.ok(fs.existsSync(path.join(dir, 'services/pay/node_modules/dep/index.js')));
  assert.deepEqual(await changedFiles(dir), ['a.js']);
  assert.deepEqual((await stageProductAndDiff(dir)).files, ['a.js']);
  // The operator switches project while the sandbox is open: cleaning up must not depend on it.
  setActiveProjectConfig(resolveProjectConfig({ id: 'other', codePath: path.join(root, 'plain'), baseBranch: 'main' }));
  await removeWorktree(dir);
  assert.ok(!fs.existsSync(dir));
  assert.ok(fs.existsSync(path.join(r, 'node_modules/dep/index.js')));
  assert.ok(fs.existsSync(path.join(r, 'services/pay/node_modules/dep/index.js')));
});

test('the server is found wherever it is, and a library is not started', () => {
  const api = write(path.join(root, 'api'), { 'apps/web/package.json': '{"scripts":{"start":"vite"}}', 'apps/core/package.json': '{"scripts":{"start":"node --enable-source-maps lib/main.js"}}', 'apps/core/lib/main.js': '' });
  assert.equal(findServer(api).entry, path.join(api, 'apps/core/lib/main.js'));
  const lib = write(path.join(root, 'lib'), { 'package.json': '{"main":"index.js"}', 'index.js': '' });
  assert.equal(findServer(lib), null);
});

test('code under test does not receive the secrets or the settings of ISL', () => {
  const env = projectEnv({ PORT: '5000' }, { PATH: '/bin', AUTH_SECRET: 's', ISL_LLM_API_KEY: 'k', GITHUB_TOKEN: 't', ISL_DATA_DIR: '/live', PORT: '7878', DATABASE_URL: 'postgres://dev' });
  assert.deepEqual(env, { PATH: '/bin', DATABASE_URL: 'postgres://dev', CI: 'true', PORT: '5000' });
  const secrets = { AWS_ACCESS_KEY_ID: '1', AWS_SECRET_ACCESS_KEY: '2', STRIPE_KEY: '3', GH_PAT: '4', PGPASSWORD: '5', AZURE_STORAGE_CONNECTION_STRING: '6', SSH_AUTH_SOCK: '/s', SENTRY_DSN: '7', MONGO: 'mongodb://user:pw@host/db' };
  assert.deepEqual(projectEnv({}, { ...secrets, JAVA_HOME: '/jdk', PWD: '/here' }), { JAVA_HOME: '/jdk', PWD: '/here', CI: 'true' });
  // The operator can hand one over by name, but never the ones that open ISL itself.
  assert.deepEqual(projectEnv({}, { STRIPE_KEY: '3', AUTH_SECRET: 's', ISL_PROJECT_ENV: 'STRIPE_KEY, AUTH_SECRET' }), { STRIPE_KEY: '3', CI: 'true' });
});

test('git status gives whole names: the first one, one with spaces, one with an accent', async () => {
  const r = write(path.join(root, 'names'), { 'a.js': '1\n', 'b c.js': '1\n', 'è.js': '1\n', 'gone.js': '1\n' });
  commitAll(r);
  setActiveProjectConfig(resolveProjectConfig({ id: `n${process.pid}`, codePath: r }));
  write(r, { 'a.js': '2\n', 'b c.js': '2\n', 'è.js': '2\n' });
  fs.rmSync(path.join(r, 'gone.js'));
  assert.deepEqual(statusEntries().map((e) => e.path).sort(), ['a.js', 'b c.js', 'gone.js', 'è.js']);
  const dir = await createSandbox([]);
  assert.equal((await overlayWorkingTree(dir)).applied, 4);
  assert.equal(fs.readFileSync(path.join(dir, 'a.js'), 'utf8').trim(), '2');
  assert.ok(!fs.existsSync(path.join(dir, 'gone.js')));
  await removeWorktree(dir);
});

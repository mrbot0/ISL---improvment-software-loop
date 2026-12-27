import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tempDir } from './tempDir.js';
import { closeProjectDb, openProjectDb } from '../src/db.js';
import '../src/db_iteration.js';
import * as graders from '../src/iteration/graders.js';
import { noteFullRun, testsNear } from '../src/iteration/nearTests.js';
import { makeImplementerTools } from '../src/iteration/sandboxTools.js';
import { resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';

/** Where the whole suite is slow, the test that speaks of a change answers first. */
const dir = tempDir('near');
const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const says = (file) => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\nimport { ${file} } from '../src/${file}.js';\ntest('${file}', () => { fs.appendFileSync('ran.txt', '${file} '); assert.equal(${file}(), 1); });\n`;
const ran = () => { try { return fs.readFileSync(path.join(dir, 'ran.txt'), 'utf8').trim().split(' ').sort(); } catch { return []; } finally { fs.rmSync(path.join(dir, 'ran.txt'), { force: true }); } };

before(() => {
  put('package.json', '{"type":"module","scripts":{"test":"node --test"}}');
  put('.gitignore', 'ran.txt\n');
  for (const f of ['cart', 'desk']) { put(`src/${f}.js`, `export const ${f} = () => 1;\n`); put(`test/${f}.test.js`, says(f)); }
  put('test/helpers.js', '// for cart\n');
  git('init', '-q', '-b', 'main');
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', k, v);
  git('add', '-A');
  git('commit', '-qm', 'x');
  openProjectDb(path.join(dir, '..', `near-${process.pid}.sqlite`));
  setActiveProjectConfig({ ...resolveProjectConfig({ id: 'near', codePath: dir, baseBranch: 'main' }), productDirs: ['src', 'test'], worktreeDir: path.join(dir, '..', `near-wt-${process.pid}`) });
});
after(() => closeProjectDb());

test('the tests of a change are those that carry its name, and a helper is not one', async () => {
  assert.deepEqual(await testsNear(dir, ['src/cart.js']), ['test/cart.test.js']);
  assert.deepEqual(await testsNear(dir, ['src/cart.js', 'test/desk.test.js']), ['test/desk.test.js', 'test/cart.test.js']);
  assert.deepEqual(await testsNear(dir, ['src/unknown.js']), []);
});

test('a quick suite runs once, whole; a slow one starts from the test that speaks of the change', async () => {
  const changedPaths = ['src/cart.js'];
  assert.equal((await graders.test({ sandboxRoot: dir, changedPaths })).score, 100);
  assert.deepEqual(ran(), ['cart', 'desk']);

  noteFullRun('.', { id: 'node-test' }, 60_000);
  put('src/cart.js', 'export const cart = () => 2;\n');
  const r = await graders.test({ sandboxRoot: dir, changedPaths, baseCommit: 'main' });
  assert.equal(r.score, 0);
  assert.match(r.summary, /BROKEN by this change \(node-test\): test\/cart\.test\.js fails, and the other tests were not run/);
  assert.ok(!ran().includes('desk'));

  const { handlers } = makeImplementerTools(dir);
  handlers.read_file({ path: 'src/cart.js' });
  await handlers.edit_file({ path: 'src/cart.js', old_string: '=> 2', new_string: '=> 3' });
  assert.match(await handlers.run_tests(), /test\/cart\.test\.js FAILS[\s\S]*ran first/);
  await handlers.edit_file({ path: 'src/cart.js', old_string: '=> 3', new_string: '=> 1' });
  ran();
  assert.match(await handlers.run_tests(), /tests PASS/);
  assert.deepEqual(ran(), ['cart', 'cart', 'desk'], 'the near one, then everything');
});

test('a near test that was already broken before is not this change: everything runs', async () => {
  put('src/cart.js', 'export const cart = () => 5;\n');
  git('commit', '-qam', 'broken');
  noteFullRun('.', { id: 'node-test' }, 60_000);
  ran();
  const r = await graders.test({ sandboxRoot: dir, changedPaths: ['src/cart.js'], baseCommit: 'main' });
  assert.match(r.summary, /already failing before this change/);
  assert.ok(ran().includes('desk'));
});

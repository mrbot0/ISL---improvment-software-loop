import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../src/db_iteration.js';
import { openProjectDb, closeProjectDb } from '../src/db.js';
import * as config from '../src/config.js';
import { parseCheckAll } from '../src/iteration/langRunners.js';
import { makeImplementerTools } from '../src/iteration/sandboxTools.js';

/** Looking at a change must not add to it: whatever a check writes in the copy it looks at would be committed. */

let dir;
const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-parse-'));
  put('package.json', '{ "name": "x", "scripts": { "test": "node --test" } }\n');
  put('src/keep.js', 'module.exports = 1;\n');
  put('src/golden.txt', 'one\n');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'first');
  openProjectDb(path.join(dir, '..', `${path.basename(dir)}.sqlite`));
  const own = config.resolveProjectConfig({ id: 'parse', codePath: dir, baseBranch: 'main' });
  config.setActiveProjectConfig({ ...own, productDirs: ['.'], codeDirs: ['.'], productWriteGlobs: ['**'] });
});
after(() => {
  closeProjectDb();
  for (const s of ['', '-wal', '-shm']) { try { fs.rmSync(`${dir}.sqlite${s}`, { force: true }); } catch { /* held */ } }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});

test('checking a Python file writes nothing beside it', async (t) => {
  put('src/ok.py', 'def a():\n    return 1\n');
  put('src/bad.py', 'def a():\n    return (\n');
  const r = await parseCheckAll(dir, ['src/ok.py', 'src/bad.py']);
  if (r.skipped.includes('python')) return t.skip('python is not installed');
  assert.equal(r.issues.length, 1);
  assert.match(r.issues[0], /src\/bad\.py: .*SyntaxError/);
  assert.equal(fs.existsSync(path.join(dir, 'src/__pycache__')), false);
});

test('what the tests of the project write is not part of the change', async () => {
  put('src/write.test.js', "const fs = require('node:fs');\nfs.mkdirSync('.cache/deep', { recursive: true });\nfs.writeFileSync('.cache/deep/x', '1');\nfs.writeFileSync('src/golden.txt', 'two');\n");
  const { handlers } = makeImplementerTools(dir);
  handlers.write_file({ path: 'src/mine.js', content: 'module.exports = 2;\n' });
  assert.match(await handlers.run_tests({ project: '.' }), /tests PASS/);
  const left = git('status', '--porcelain', '--untracked-files=all').split('\n').map((l) => l.slice(3)).filter((f) => /cache|golden|mine/.test(f));
  assert.deepEqual(left, ['src/mine.js']);
});

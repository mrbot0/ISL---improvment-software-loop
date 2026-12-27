import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../src/db_iteration.js';
import { setActiveProjectConfig } from '../src/config.js';
import { isSecret, offLimits } from '../src/core/offLimits.js';
import { readFile, writeFile } from '../src/files.js';

/** One file has many names, and the rules are written for one of them. */
const windows = process.platform === 'win32';
let dir;
let root;

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-limits-'));
  root = path.join(dir, 'repo');
  for (const [f, text] of Object.entries({ '.env': 'TOKEN=very-secret', '.git/HEAD': 'ref: x', 'src/a.js': 'a', 'Build/tool.cs': 'x', 'certs/Server.PEM': 'k', '../outside.txt': 'other' })) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), text);
  }
  fs.symlinkSync(dir, path.join(root, 'link'), 'junction');
  setActiveProjectConfig({ repoRoot: root });
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('a rule cannot be walked around by spelling the file another way', () => {
  assert.equal(offLimits(root, '.env'), 'secret');
  assert.equal(offLimits(root, '.git/HEAD'), 'denied');
  assert.equal(offLimits(root, 'src/../.env'), 'secret');
  assert.equal(offLimits(root, 'certs/Server.PEM'), 'secret', 'a secret in capital letters is one too');
  assert.equal(isSecret('config/.ENV.local'), true);
  if (!windows) return;
  for (const p of ['.ENV', '.Env', '.env.', '.env ', '.ENV::$DATA', '.env::$DATA', '.GIT/HEAD', '.GIT/hooks/post-checkout', '.git./HEAD', '.git', 'C:/Windows/win.ini']) {
    assert.ok(offLimits(root, p), p);
    assert.throws(() => writeFile(p, 'x'), /not accessible|escapes/, p);
    assert.throws(() => readFile(p), /not accessible|escapes/, p);
  }
  assert.equal(fs.existsSync(path.join(root, '.git/hooks')), false);
});

test('a link that leads out of the project is not a way out', () => {
  assert.equal(offLimits(root, 'link/outside.txt'), 'outside');
  assert.equal(offLimits(root, 'link/new.txt'), 'outside');
  assert.equal(offLimits(root, '../outside.txt'), 'outside');
  assert.throws(() => readFile('link/outside.txt'), /not accessible/);
});

test('the files of the project stay open, under the names they have', () => {
  for (const p of ['src/a.js', 'src/new.js', 'src/deep/new/file.js', 'Build/tool.cs', '.', '.github/workflows/ci.yml']) assert.equal(offLimits(root, p), null, p);
  assert.equal(readFile('src/a.js').content, 'a');
  writeFile('src/b.js', 'b');
  assert.equal(fs.readFileSync(path.join(root, 'src/b.js'), 'utf8'), 'b');
});

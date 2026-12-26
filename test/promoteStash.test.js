import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WORK_BRANCH, resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { closeProjectDb, initCoreSchema, openProjectDb } from '../src/db.js';
import { listNotifications } from '../src/db_iteration.js';
import { promoteToMain } from '../src/iteration/promote.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-stash-'));
const repo = path.join(dir, 'repo');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const write = (text) => fs.writeFileSync(path.join(repo, 'a.txt'), text);

fs.mkdirSync(repo);
git('init', '-q', '-b', 'main');
for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', k, v);
write('one\n');
git('add', '-A');
git('commit', '-qm', 'first');
setActiveProjectConfig(resolveProjectConfig({ id: 'stash', codePath: repo, baseBranch: 'main' }));
openProjectDb(path.join(dir, 'project.db'));
initCoreSchema();
after(() => {
  closeProjectDb();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});

test('edits that clash with what was promoted are reported as a warning the feed can count', () => {
  git('checkout', '-qb', WORK_BRANCH);
  write('the fleet\n');
  git('commit', '-qam', 'second');
  git('checkout', '-q', 'main');
  write('the operator\n');

  const r = promoteToMain(null, { stash: true });
  assert.equal(r.stashed.restored, false);
  const [note] = listNotifications().filter((n) => n.severity !== 'info');
  assert.equal(note?.kind, 'promotion');
  assert.equal(note.severity, 'warn');
  assert.match(git('stash', 'list'), /isl-promote-/, 'the edits are still in the stash');
});

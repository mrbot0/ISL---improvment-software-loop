import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import '../src/db_iteration.js';
import { askingGitOnce, git, statusEntries } from '../src/sandbox/worktree.js';

/** Starting git is slow and the server waits for it, so a view asks each thing once — and only while it is worked out. */
test('one view asks git the same thing once, and the next one asks again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-git-once-'));
  const sh = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { stdio: 'pipe' });
  sh('init', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), '1');
  sh('add', '.');
  sh('commit', '-m', 'first');
  const tip = () => git(['rev-parse', 'HEAD'], dir);
  const first = tip();

  askingGitOnce(() => {
    assert.equal(tip(), first);
    assert.deepEqual(statusEntries({ cwd: dir }), []);
    assert.throws(() => git(['rev-parse', '--verify', 'nowhere'], dir));
    fs.writeFileSync(path.join(dir, 'a.txt'), '2');
    sh('commit', '-am', 'second');
    fs.writeFileSync(path.join(dir, 'a.txt'), '3');
    sh('branch', 'nowhere');
    assert.equal(askingGitOnce(tip), first, 'also in a view inside another one');
    assert.deepEqual(statusEntries({ cwd: dir }), []);
    assert.throws(() => git(['rev-parse', '--verify', 'nowhere'], dir), 'a refusal is an answer too');
  });

  assert.notEqual(tip(), first);
  assert.equal(statusEntries({ cwd: dir }).length, 1);
  assert.throws(() => askingGitOnce(() => { throw new Error('the view broke'); }), /the view broke/);
  assert.equal(git(['rev-parse', '--verify', 'nowhere'], dir), tip(), 'and nothing is kept after a view that broke');
  fs.rmSync(dir, { recursive: true, force: true });
});

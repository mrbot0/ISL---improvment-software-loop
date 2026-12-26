import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { planPromotion } from '../src/iteration/promoteAgent.js';

/**
 * A machine where nobody told git who they are: a server, a container, a new account. Git refuses to
 * replay a commit there, and the refusal used to be read as "this commit does not apply".
 */

let dir;
let repo;
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-identity-'));
  repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  fs.writeFileSync(path.join(dir, 'gitconfig'), '[user]\n\tuseConfigOnly = true\n');
  process.env.GIT_CONFIG_GLOBAL = path.join(dir, 'gitconfig');
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
  setActiveProjectConfig(resolveProjectConfig({ id: 'identity', codePath: repo, baseBranch: 'main' }));
});

after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ } });

test('a promotion can be rehearsed where git has no identity', async () => {
  git('checkout', '-qb', 'work');
  fs.writeFileSync(path.join(repo, 'b.txt'), 'two\n');
  git('add', '-A');
  git('commit', '-qm', 'second');
  const sha = git('rev-parse', 'HEAD');

  const r = await planPromotion({ commits: [{ sha, subject: 'second' }], isBroken: () => null });
  assert.deepEqual(r.excluded, [], r.error);
  assert.deepEqual(r.plan.map((c) => c.sha), [sha]);
});

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import express from 'express';
import { DATA_DIR } from '../src/config.js';
import { closeProjectDb, initCoreSchema } from '../src/db.js';
import { activateProject } from '../src/platform/activeProject.js';
import { createProject } from '../src/platform/projects.js';
import { mountFeatureRoutes } from '../src/platform/featureRoutes.js';

/** A refusal gives its reason where the dashboard looks for it, in words a person can use. */
const root = fs.mkdtempSync(path.join(DATA_DIR, 'repo-'));
const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { stdio: 'pipe' }).toString().trim();
const commit = (text) => { fs.writeFileSync(path.join(root, 'a.txt'), text); git('add', '.'); git('commit', '-q', '-m', text.trim()); return git('rev-parse', 'HEAD'); };
git('init', '-q', '-b', 'main');
commit('one\n');
git('checkout', '-q', '-b', 'agents/auto-improve');
const covered = commit('two\n');
commit('three\n');
git('checkout', '-q', 'main');
activateProject(createProject({ name: 'Repo', codePath: root, baseBranch: 'main' }).id);
initCoreSchema();

const app = express();
app.use(express.json());
mountFeatureRoutes(app, {});
let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0; await new Promise((r) => { server.once('listening', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); closeProjectDb(); try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* the next run empties it */ } });
const post = async (url, body) => { const r = await fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

test('a commit that cannot be undone says why', async () => {
  const r = await post('/api/regression/revert', { sha: covered });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /did not apply cleanly/);
  assert.equal(r.body.reason, r.body.error);
});

test('an option of git is not a commit: nothing is said to be undone, checked or repaired', async () => {
  const before = git('rev-parse', 'agents/auto-improve');
  for (const [url, body] of [['/api/regression/revert', { sha: '--quit' }], ['/api/deploy/verify', { sha: '--force' }], ['/api/deploy/verify', { sha: '--lock' }], ['/api/repair/run', { commit: '--force' }]]) {
    const r = await post(url, body);
    assert.deepEqual([r.status, /commit/.test(r.body.error)], [400, true], `${url} ${JSON.stringify(r.body)}`);
  }
  assert.equal(git('rev-parse', 'agents/auto-improve'), before);
  assert.equal(git('worktree', 'list').split('\n').length, 1);
});

test('cleaning up needs to be told what', async () => {
  assert.deepEqual(await post('/api/tree/clean', {}), { status: 400, body: { error: 'say which paths to clean up' } });
});

test('an answer to a question that is gone is a 404 with a plain reason', async () => {
  const r = await post('/api/context/questions/999', { answer: 'late' });
  assert.deepEqual(r, { status: 404, body: { error: 'This question is no longer there: ISL has updated its list.' } });
});

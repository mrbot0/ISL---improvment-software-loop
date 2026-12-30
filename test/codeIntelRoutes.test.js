import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { bus } from '../src/bus.js';
import { DATA_DIR, resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { closeProjectDb, initCoreSchema, openProjectDb } from '../src/db.js';
import { startIteration, updateIteration } from '../src/db_iteration.js';
import { invalidateKnowledgeIndex, queryIndex, similarChanges } from '../src/context/knowledgeIndex.js';
import { runCoverage } from '../src/iteration/coverageRun.js';
import { mountFeatureRoutes } from '../src/platform/featureRoutes.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-intel-'));
const repo = path.join(dir, 'repo');
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const commit = (files, message) => {
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(repo, name), text);
  git('add', '-A');
  git('commit', '-qm', message);
  return git('rev-parse', 'HEAD');
};

fs.mkdirSync(repo);
git('init', '-q', '-b', 'main');
for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git('config', k, v);
const first = commit({ 'go.mod': 'module x\n', 'lib.go': 'package x\nfunc Open() {}\nfunc Close() {}\n' }, 'first');
const second = commit({ 'lib.go': 'package x\nfunc Open() {}\n' }, 'the run');
commit({ 'more.go': 'package x\nfunc Later() {}\n' }, 'a later run');
setActiveProjectConfig(resolveProjectConfig({ id: 'intel', codePath: repo, baseBranch: 'main' }));
openProjectDb(path.join(dir, 'project.db'));
initCoreSchema();

const app = express();
app.use(express.json());
mountFeatureRoutes(app);
const server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
server.keepAliveTimeout = 0; // the git commands below block this process for seconds, and an idle connection would be cut
await new Promise((r) => { server.once('listening', r); });
const call = async (url, method = 'GET') => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method });
  return { status: res.status, body: await res.json() };
};
const diff = (query) => call(`/api/contract/diff?${new URLSearchParams(query)}`);

after(() => {
  server.closeAllConnections();
  server.close();
  closeProjectDb();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});

/* ---------------------------------------------------------- the contract of one run */

test('the effect of one run is the difference between its commit and the one before', async () => {
  const { status, body } = await diff({ base: `${second}^`, head: second });
  assert.equal(status, 200);
  assert.deepEqual([body.base, body.head], [first, second]);
  assert.deepEqual(body.diff.breaking.map((b) => b.detail), ['no longer exports: Close']);
  assert.deepEqual(body.diff.additive, [], 'what later runs added is not part of it');
  assert.equal(body.verdict.needsReview, true);
});

test('without a head, the files on disk are still what the base is compared with', async () => {
  const { body } = await diff({ base: second });
  assert.deepEqual(body.diff.breaking, []);
  assert.equal(body.diff.additive.length > 0, true);
  assert.equal('head' in body, false);
});

test('a ref that is not a commit is refused in words, and never reaches git as an option', async () => {
  const made = path.join(dir, 'made-by-git');
  for (const q of [{ base: 'nowhere' }, { base: first, head: 'nowhere' }, { base: '--upload-pack=x' }, { base: first, head: '-q' }, { base: `${first}..${second}` }, { base: 'HEAD:lib.go' }, { base: `--output=${made}` }, { base: 'a b' }, { base: '^HEAD' }, { base: first, head: '^HEAD' }]) {
    const { status, body } = await diff(q);
    assert.equal(status, 400, JSON.stringify(q));
    assert.match(body.error, /commit/);
    assert.equal(body.error, body.reason);
    assert.doesNotMatch(body.error, /worktree/, 'git was not asked for a copy of it');
  }
  assert.equal(fs.existsSync(made), false);
  assert.equal(git('worktree', 'list').split('\n').length, 1, 'no worktree is left behind');
});

test('two commits with nothing public in them are not reported as "nothing breaks"', async () => {
  git('checkout', '-q', '--orphan', 'papers');
  git('rm', '-rfq', '.');
  const a = commit({ 'notes.txt': 'x\n' }, 'notes');
  const b = commit({ 'notes.txt': 'y\n' }, 'more notes');
  git('checkout', '-q', 'main');
  for (const q of [{ base: a, head: b }, { base: a, head: second }]) {
    const { status, body } = await diff(q);
    assert.equal(status, 400);
    assert.match(body.error, /nothing to compare|meaningless/);
  }
});

test('a file outside the project is not looked at', async () => {
  fs.writeFileSync(path.join(dir, 'outside.js'), 'export const PRIVATE_NAME = 1;\n');
  fs.writeFileSync(path.join(repo, '..notes.js'), 'export const inside = 1;\n');
  const windows = path.sep === '\\' ? ['..\\outside.js'] : []; // elsewhere that is the name of one file
  for (const file of ['../outside.js', ...windows, 'x/../../outside.js', path.join(dir, 'outside.js')]) for (const url of ['/api/blast-radius', '/api/refactor/plan']) {
    const { status, body } = await call(`${url}?${new URLSearchParams({ file })}`);
    assert.deepEqual([status, JSON.stringify(body).includes('PRIVATE_NAME')], [400, false], `${url} ${file}`);
  }
  assert.equal((await call('/api/blast-radius?file=..notes.js')).body.exists, true, 'a name may start with two dots');
  assert.equal((await call('/api/blast-radius?file=lib.go')).body.file, 'lib.go');
  fs.rmSync(path.join(repo, '..notes.js'));
});

/* ------------------------------------------------------------ the measured coverage */

const ended = () => new Promise((resolve) => { bus.once('coverage.measured', resolve); });
const measured = async () => (await call('/api/coverage/measured')).body;

test('a measurement that breaks says why, to the page and to every open window', async () => {
  assert.equal((await measured()).error, null);
  // The folder the report goes to cannot be made: the run throws half way.
  const blocked = path.join(DATA_DIR, 'coverage');
  fs.rmSync(blocked, { recursive: true, force: true });
  fs.writeFileSync(blocked, '');
  try {
    const wait = ended();
    assert.equal((await call('/api/coverage/measure', 'POST')).body.started, true);
    const event = await wait;
    assert.deepEqual([event.available, event.pct], [false, null]);
    assert.ok(event.error, 'the event says why');
    const after = await measured();
    assert.equal(after.running, false);
    assert.equal(after.error.message, event.error);
    assert.ok(after.error.at > 0);
    assert.equal(after.last, null, 'a run that broke is not a measurement');
    assert.equal(git('worktree', 'list').split('\n').length, 1);
  } finally {
    fs.rmSync(blocked, { force: true });
  }
});

test('an attempt that ends well, or with an answer, clears the error', async () => {
  const wait = ended();
  const r = await runCoverage({ dirs: ['nowhere'] });
  assert.equal(r.available, false);
  assert.deepEqual([(await wait).reason, (await wait).error], [r.reason, null]);
  const { error, last } = await measured();
  assert.equal(error, null);
  assert.equal(last.reason, r.reason);
});

/* --------------------------------------------------------------- what was tried before */

const run = (status, planTitle, more = {}) => {
  const id = startIteration('loop', first);
  updateIteration(id, { status, planTitle, finishedAt: Date.now(), ...more });
  return id;
};

test('work that did not land is found too, with how it ended', async () => {
  const landed = run('committed', 'Speed up the search index', { commitSha: second, totalScore: 90, filesChanged: 2 });
  const undone = run('rolled_back', 'Speed up the search page', { totalScore: 85, filesChanged: 3, failureKind: 'implementation', failureTitle: 'Implementation error — the test suite fails' });
  const stopped = run('interrupted', 'Search faster');
  run('running', 'Speed up the search now');
  run('empty', null);
  invalidateKnowledgeIndex();

  const { body } = await call('/api/similar-changes?q=speed+up+the+search');
  const by = Object.fromEntries(body.changes.map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(by).map(Number).sort((a, b) => a - b), [landed, undone, stopped]);
  assert.equal(by[landed].status, 'committed');
  assert.deepEqual([by[undone].status, by[undone].why, by[undone].files, by[undone].score, by[undone].sha], ['rolled_back', 'Implementation error — the test suite fails', 3, 85, null]);
  assert.equal(by[stopped].status, 'interrupted');
});

test('the agents are still told only about what landed', async () => {
  // The implementer presents these as approaches that worked, and the search tools as past changes.
  assert.deepEqual([...new Set((await similarChanges('speed up the search', { k: 9 })).changes.map((c) => c.status))], ['committed']);
  assert.equal((await queryIndex('speed up the search', { k: 9 })).results.some((r) => r.kind === 'attempt'), false);
});

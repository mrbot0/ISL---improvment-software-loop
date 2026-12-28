import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tempDir } from './tempDir.js';
import { closeProjectDb, createProposal, createRun, getProposal, openProjectDb, setProposalStatus, upsertAgent } from '../src/db.js';
import '../src/db_iteration.js';
import { applyProposal, rejectProposal } from '../src/apply.js';
import { resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { BudgetReached } from '../src/core/costMeter.js';
import { classify } from '../src/core/failure.js';
import { revertCommit } from '../src/iteration/bisect.js';
import { listParked } from '../src/iteration/parkWork.js';
import { runWithEscalation, wholeOrNothing } from '../src/iteration/parallelImplementer.js';
import { createSandbox, ensureWorkBranch, moveBranch, removeWorktree } from '../src/sandbox/worktree.js';

/** Git works beside the server now: nothing may slip in between looking at something and changing it. */
const dir = tempDir('landing');
const other = tempDir('landing-other');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const repo = (at) => {
  git(at, 'init', '-q', '-b', 'main');
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git(at, 'config', k, v);
  fs.writeFileSync(path.join(at, 'a.js'), 'one\n');
  git(at, 'add', '-A');
  git(at, 'commit', '-qm', 'first');
};
const open = (id, at) => setActiveProjectConfig({ ...resolveProjectConfig({ id, codePath: at, baseBranch: 'main' }), productDirs: ['.'], productWriteGlobs: ['**'], worktreeDir: path.join(at, '..', `${path.basename(at)}-wt-${process.pid}`) });

before(() => {
  repo(dir); repo(other);
  open('landing', dir);
  openProjectDb(path.join(dir, '..', `landing-${process.pid}.sqlite`));
  upsertAgent({ id: 'quality', name: 'Quality', role: 'r', systemPrompt: 'p', scope: { read: ['**'], write: ['**'] } });
});
after(() => closeProjectDb());

test('an attempt cut short leaves nothing behind, and says why it was cut', async () => {
  const box = await createSandbox([]);
  fs.writeFileSync(path.join(box, 'mine.js'), 'before\n');
  const stop = new BudgetReached('budget stop: enough');
  await assert.rejects(wholeOrNothing(box, async () => {
    fs.writeFileSync(path.join(box, 'a.js'), 'half\n');
    fs.writeFileSync(path.join(box, 'mine.js'), 'half\n');
    fs.writeFileSync(path.join(box, 'new.js'), 'half\n');
    throw stop;
  }), (e) => e === stop);
  assert.equal(fs.readFileSync(path.join(box, 'a.js'), 'utf8'), 'one\n');
  assert.equal(fs.readFileSync(path.join(box, 'mine.js'), 'utf8'), 'before\n');
  assert.equal(fs.existsSync(path.join(box, 'new.js')), false);
  await removeWorktree(box);

  let tries = 0;
  await assert.rejects(runWithEscalation({ task: { title: 'x', agent: 'quality' }, choose: () => ({ model: 'a' }), escalate: () => 'b', attempt: async () => { tries++; throw stop; } }), { name: 'BudgetReached' });
  assert.equal(tries, 1, 'a limit on spending is not answered with a bigger model');
});

test('a proposal lands once, whatever arrives while git is at work', async () => {
  const id = createProposal({ runId: createRun('quality', 'test'), agentId: 'quality', title: 'p', files: [{ path: 'a.js', newContent: 'two\n' }], baseCommit: git(dir, 'rev-parse', 'HEAD') });
  setProposalStatus(id, 'approved');
  const first = applyProposal(id, { mode: 'branch' });
  assert.equal(getProposal(id).status, 'applied', 'recorded before anything else can run');
  await assert.rejects(applyProposal(id, { mode: 'branch' }), /'applied', expected 'approved'/);
  const { ref } = await first;
  assert.equal(git(dir, 'show', `${ref}:a.js`), 'two');
  assert.equal(git(dir, 'worktree', 'list').split('\n').length, 1);
  assert.throws(() => rejectProposal(id, 'no'), /already/);
  assert.equal(getProposal(id).status, 'applied');
});

test('a branch that moved in the meantime is not moved back', async () => {
  const start = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'branch', 'work', start);
  const make = (text, from) => {
    git(dir, 'checkout', '-q', '--detach', from);
    fs.writeFileSync(path.join(dir, 'a.js'), text);
    git(dir, 'commit', '-qam', text.trim());
    const sha = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'checkout', '-q', 'main');
    return sha;
  };
  const landed = make('theirs\n', start), late = make('mine\n', start);
  moveBranch('work', landed, start);
  let said;
  assert.throws(() => moveBranch('work', late, start), (e) => { said = e; return /work moved while/.test(e.message); });
  assert.equal(git(dir, 'rev-parse', 'work'), landed);
  assert.equal(classify(said).code, 'conflict');

  const r = await revertCommit({ branch: 'work', sha: landed });
  assert.equal(r.ok, true);
  assert.equal(git(dir, 'show', 'work:a.js'), 'one');
});

test('work set aside twice in a day is there twice', () => {
  const start = git(dir, 'rev-parse', 'main');
  const apart = (text) => { // a branch that does not come from main any more
    git(dir, 'checkout', '-q', '--orphan', 'elsewhere');
    git(dir, 'commit', '-q', '--allow-empty', '-m', text);
    const sha = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'checkout', '-qf', 'main');
    git(dir, 'branch', '-D', 'elsewhere');
    git(dir, 'branch', '-f', 'lane', sha);
    return sha;
  };
  const both = ['one', 'two'].map((text) => { const sha = apart(text); assert.equal(ensureWorkBranch('lane', 'main'), start); return sha; });
  const kept = git(dir, 'for-each-ref', '--format=%(objectname)', 'refs/heads/lane-orphaned-*').split('\n');
  assert.deepEqual(kept.sort(), both.sort());
  assert.equal(listParked().filter((p) => p.name?.startsWith('lane-orphaned-') || p.branch?.startsWith('lane-orphaned-')).length, 2);
});

test('a checkout is made and removed in the project it was asked for', async () => {
  const wanted = createSandbox([]);
  open('landing-other', other);
  const box = await wanted;
  const listed = (at) => git(at, 'worktree', 'list').split('\n').length;
  assert.deepEqual([listed(dir), listed(other)], [2, 1]);
  await removeWorktree(box);
  assert.deepEqual([listed(dir), listed(other)], [1, 1]);
  open('landing', dir);
});

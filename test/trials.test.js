import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tempDir } from './tempDir.js';

/** New instructions on half of the passes: people decide on the proposals, and the better text stays. */
await import('../src/db_iteration.js');
const D = await import('../src/db.js');
const { listNotifications } = await import('../src/db_iteration.js');
const { seedAgents } = await import('../src/agents/registry.js');
const T = await import('../src/agents/trials.js');
const { emit } = await import('../src/bus.js');

before(() => { D.openProjectDb(path.join(tempDir('trials'), 'p.db')); D.initCoreSchema(); seedAgents(); T.wireTrials(); });
after(() => D.closeProjectDb());

const versionOf = (runId) => D.db.prepare('SELECT prompt_version v FROM runs WHERE id = ?').get(runId).v;
/** A pass that proposes one thing, and what a person says of it. */
function pass(agentId, status) {
  const runId = D.createRun(agentId, 'test', '');
  const proposalId = D.createProposal({ runId, agentId, title: 't', rationale: 'r', severity: 'low', files: [], diff: '', additions: 0, deletions: 0, baseCommit: 'x' });
  D.setProposalStatus(proposalId, status);
  emit(status === 'approved' ? 'proposal.approved' : 'proposal.rejected', { proposalId, agentId });
  return runId;
}

test('the passes are shared out, and each follows its own text', () => {
  const own = D.getAgent('ux').systemPrompt;
  assert.throws(() => T.beginTrial('ux', { systemPrompt: own }), /different/);
  assert.throws(() => T.closeTrial('ux', 'new'), /Nothing is being tried/);
  T.beginTrial('ux', { systemPrompt: 'Look only at the forms.', by: 'ann@example.test' });
  assert.throws(() => T.beginTrial('ux', { systemPrompt: 'Another.' }), /already/);
  assert.equal(D.getAgent('ux').systemPrompt, own, 'those in use do not change');
  const runs = [1, 2, 3, 4].map(() => D.createRun('ux', 'test', ''));
  assert.deepEqual(runs.map((r) => D.promptOfRun(r)?.systemPrompt ?? null), ['Look only at the forms.', null, 'Look only at the forms.', null]);
  assert.equal(new Set(runs.map(versionOf)).size, 2);
  T.closeTrial('ux', 'old');
  assert.equal(T.trialOf('ux'), null);
  assert.equal(D.promptOfRun(D.createRun('ux', 'test', '')), null);
});

test('when both were judged enough times the better one stays, and people are told', () => {
  T.beginTrial('tests', { systemPrompt: 'Write one test for each branch.', by: 'ann@example.test' });
  const trial = T.trialOf('tests');
  for (let i = 0; i < T.ENOUGH * 2 && T.trialOf('tests'); i++) {
    const next = T.trialOf('tests').after.runs <= T.trialOf('tests').before.runs;
    pass('tests', next || i % 4 === 1 ? 'approved' : 'rejected');
    if (i < T.ENOUGH * 2 - 1) assert.ok(T.trialOf('tests'), `too early to say after ${i + 1}`);
  }
  assert.equal(T.trialOf('tests'), null);
  assert.equal(D.getAgent('tests').systemPrompt, 'Write one test for each branch.');
  assert.equal(versionOf(D.createRun('tests', 'test', '')), trial.after.version);
  assert.ok(listNotifications().some((n) => /the new instructions stay/.test(n.title)));
});

test('with the same results the old one stays, and other instructions end a trial', () => {
  const same = (accepted, rejected) => ({ accepted, rejected });
  assert.equal(T.verdict({ before: same(3, 3), after: same(3, 3) }), 'old');
  assert.equal(T.verdict({ before: same(3, 3), after: same(5, 0) }), null);
  T.beginTrial('docs', { systemPrompt: 'Short sentences.', by: 'x' });
  D.updateAgent('docs', { systemPrompt: 'Something else.' });
  assert.equal(T.trialOf('docs'), null);
});

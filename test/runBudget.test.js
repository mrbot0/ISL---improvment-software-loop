import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

/** What a run may spend: known before it starts, stopped when the limit is reached, taken up again afterwards. */
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const { openProjectDb, closeProjectDb, db, updateAgent, getAgent } = await import('../src/db.js');
const cost = await import('../src/core/costMeter.js');
const { estimateRun } = await import('../src/core/runEstimate.js');
const { capFor } = await import('../src/core/pace.js');
const { classify } = await import('../src/core/failure.js');
const { controller } = await import('../src/core/controller.js');
const { listSalvageable, listNotifications } = await import('../src/db_iteration.js');
const { seedAgents } = await import('../src/agents/registry.js');
const { orchestrator } = await import('../src/orchestrator.js');
const { refuseOverBudget } = await import('../src/iteration/engine.js');

openProjectDb(path.join(tempDir('budget-db'), 'project.db'));
seedAgents();
after(() => { orchestrator.stopPolling?.(); closeProjectDb(); });

const pastRun = (tokens, minutes, tasks, status = 'committed') => {
  const id = db.prepare("INSERT INTO iterations (status, tokens_in, tokens_out, started_at, finished_at) VALUES (?, ?, 0, 1000, ?)").run(status, tokens, 1000 + minutes * 60_000).lastInsertRowid;
  for (let i = 0; i < tasks; i++) db.prepare("INSERT INTO tasks (iteration_id, kind, title, status, agent, tokens) VALUES (?, 'improvement', 't', 'done', 'tests', ?)").run(id, Math.round(tokens / tasks));
  return Number(id);
};

test('a run is estimated from the ones before it, and says when to ask first', () => {
  assert.equal(estimateRun().known, false);
  pastRun(200_000, 20, 2); pastRun(300_000, 30, 3); pastRun(90_000, 9, 1); pastRun(5_000_000, 600, 1); pastRun(9e9, 1, 1, 'error');
  cost.recordUsage({ purpose: 'implement', model: 'm', promptTokens: 1000, evalTokens: 0 });
  cost.setRates({ currency: 'EUR', models: { m: { inPer1k: 0.001, outPer1k: 0.001 } } });
  const e = estimateRun({ improvements: 2, features: 1 });
  assert.deepEqual([e.known, e.tasks, e.basedOn], [true, 3, 4], 'a run that failed says nothing about what one takes');
  assert.equal(e.tokens.usual, 300_000, 'one run that went wrong does not move it');
  assert.equal(e.minutes.usual, 30);
  assert.ok(e.tokens.low <= e.tokens.usual && e.tokens.high >= e.tokens.usual);
  assert.equal(e.cost, 0.3);
  assert.equal(e.ask, false);
  cost.setBudget({ askTokens: 100_000 });
  assert.equal(estimateRun({ improvements: 2, features: 1 }).ask, true);
  cost.setBudget({ askTokens: null, askCost: 0.2 });
  assert.equal(estimateRun({ improvements: 2, features: 1 }).ask, true);
  cost.setBudget({ askCost: null });
  assert.throws(() => cost.setBudget({ askCost: -1 }), /positive/);
});

test('an agent has a limit on what it uses: chosen, or several times what it usually needs', () => {
  assert.deepEqual(capFor('tests', { task: true }), { tokens: 400_000, chosen: false });
  assert.equal(capFor('docs', { task: true }), null, 'nothing is known of it yet');
  assert.equal(capFor(null), null);
  updateAgent('docs', { maxTokens: 50_000 });
  assert.deepEqual(capFor('docs'), { tokens: 50_000, chosen: true });
  updateAgent('docs', { enabled: true });
  assert.equal(getAgent('docs').maxTokens, 50_000, 'changing something else leaves it');
  updateAgent('docs', { maxTokens: null });
  assert.equal(getAgent('docs').maxTokens, null);
  assert.throws(() => updateAgent('docs', { maxTokens: 5 }), /at least 10000/);
});

test('the limit reached half-way stops the run, which is not to blame and goes on later', async () => {
  let reason;
  const going = controller._execute((signal) => new Promise((resolve) => { signal.addEventListener('abort', () => { reason = signal.reason; resolve('stopped'); }); }), 'iteration');
  cost.setBudget({ hardTokens: 1500 });
  try {
    cost.recordUsage({ purpose: 'implement', model: 'm', promptTokens: 600 });
    assert.equal(await going, 'stopped');
    assert.equal(reason.name, 'BudgetReached');
    const f = classify(new Error('interrupted'), { aborted: true, reason, filesChanged: 2, phase: 'review' });
    assert.deepEqual([f.kind, f.code, f.resumable, f.resumeFrom], ['interruption', 'budget', true, 'review']);
    assert.equal(classify(new Error('interrupted'), { aborted: true }).code, 'cancelled');

    const id = pastRun(100, 1, 1, 'interrupted');
    db.prepare("UPDATE iterations SET failure_code = 'budget', resumable = 1, files_changed = 2, pending_diff = 'x' WHERE id = ?").run(id);
    assert.equal(listSalvageable(1)[0].id, id);

    // Nothing starts meanwhile, and it is said once.
    assert.throws(refuseOverBudget, /budget stop/);
    assert.throws(refuseOverBudget, /budget stop/);
    assert.equal(listNotifications(50).filter((n) => /budget reached/.test(n.title)).length, 1);
    const drained = await orchestrator.drain();
    assert.equal(drained.reason === 'budget' || drained.drained === 0, true);
  } finally { cost.setBudget({ hardTokens: null }); }
  assert.doesNotThrow(refuseOverBudget);
});

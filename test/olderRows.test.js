import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

/** The rows older than the first page can be reached, and the figures are counted once for everybody. */
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const D = await import('../src/db.js');
const { listIterations } = await import('../src/db_iteration.js');
const { failingChecks, passRateBy, recentMetrics } = await import('../src/managers/measures.js');
const { seedAgents } = await import('../src/agents/registry.js');
const { listBefore } = await import('../src/platform/limits.js');
const { db } = D;

const at = Date.now();
before(() => {
  D.openProjectDb(path.join(tempDir('older-db'), 'project.db'));
  seedAgents();
  for (let i = 1; i <= 7; i++) {
    db.prepare("INSERT INTO runs (agent_id, status, started_at, finished_at, trigger) VALUES ('tests', 'done', ?, ?, 'manual')").run(at, at);
    db.prepare("INSERT INTO proposals (run_id, agent_id, title, files, status, verification, created_at, updated_at) VALUES (?, 'tests', ?, ?, ?, ?, ?, ?)")
      .run(i, `p${i}`, JSON.stringify([{ path: 'src/a.js', newContent: 'x' }]), i % 2 ? 'verified' : 'failed', JSON.stringify({ checks: [{ name: 'lint', ok: false }] }), at, at);
    db.prepare("INSERT INTO iterations (status, started_at) VALUES ('committed', ?)").run(at);
    D.recordEvent('x', null, null, { n: i });
    D.writeLog({ level: i === 2 ? 'error' : 'info', source: 'loop', message: `Line ${i}` });
  }
});
after(() => D.closeProjectDb());

const ids = (rows) => rows.map((r) => r.id);

test('every list goes on from the row where the page above ended', () => {
  assert.deepEqual(ids(D.listRuns(3)), [7, 6, 5]);
  assert.deepEqual(ids(D.listRuns(3, 5)), [4, 3, 2]);
  assert.deepEqual(ids(listIterations(3, 2)), [1]);
  assert.deepEqual(ids(D.listEvents(3, 5)), [2, 3, 4], 'events and lines are read forwards');
  assert.deepEqual(ids(D.listProposals({ status: ['failed'], limit: 2, before: 6 })), [4, 2]);
  assert.deepEqual(D.listLogs({ before: 7, limit: 2 }).map((l) => l.message), ['Line 5', 'Line 6']);
  assert.deepEqual(D.listLogs({ text: 'LINE 3' }).map((l) => l.message), ['Line 3']);
  assert.deepEqual(D.listLogs({ level: 'warn', text: 'loop' }).map((l) => l.message), ['Line 2']);
  assert.deepEqual(D.listLogs({ text: '100%_' }), []);
  assert.deepEqual([listBefore('12'), listBefore('0'), listBefore('x'), listBefore(undefined), listBefore('1e99')], [12, undefined, undefined, undefined, undefined]);
});

test('the figures are worked out once, and again as soon as something changes', () => {
  const m = recentMetrics();
  assert.equal(recentMetrics(), m, 'the same answer, not another count');
  assert.equal(m.verification.passRate, 57);
  assert.deepEqual(m.byAgent.find((a) => a.agentId === 'tests'), { agentId: 'tests', proposals: 7, applied: 0, rejected: 0, pending: 7 });
  assert.equal(m.byAgent.length, db.prepare('SELECT COUNT(*) n FROM agents').get().n, 'an agent without proposals is there too');
  assert.deepEqual(failingChecks(), [{ name: 'lint', failed: 3, share: 100 }]);
  assert.equal(passRateBy().areas[0].passed, 4);

  D.setProposalStatus(1, 'applied');
  assert.notEqual(recentMetrics(), m);
  assert.equal(recentMetrics().totals.applied, 1);
  D.openProjectDb(path.join(tempDir('older-db-2'), 'project.db'));
  assert.equal(recentMetrics().totals.proposals, 0, 'another project, other figures');
});

test('the figures never open the rows that hold the code', () => {
  const plan = (sql, ...a) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...a).map((r) => r.detail).join('; ');
  assert.match(plan('SELECT status, COUNT(*) n FROM proposals WHERE updated_at >= ? GROUP BY +status', 0), /COVERING INDEX idx_proposals_figures/);
  assert.match(plan('SELECT agent_id, COUNT(*) FROM proposals WHERE updated_at >= ? GROUP BY +agent_id', 0), /COVERING INDEX idx_proposals_figures/);
  assert.match(plan('SELECT title FROM proposals WHERE agent_id = ? AND status = ? ORDER BY id DESC LIMIT 3', 'a', 'b'), /idx_proposals_agent/);
});

test('the events of one run are those that name it, in order', () => {
  D.recordEvent('iteration.phase', null, null, { iterationId: 3, phase: 'plan' });
  D.recordEvent('iteration.phase', null, null, { iterationId: 4, phase: 'plan' });
  D.recordEvent('impl.tool', null, null, { iterationId: 3, tool: 'read_file' });
  assert.deepEqual(D.eventsOfRun({ id: 3, startedAt: at, finishedAt: null }).map((e) => e.type), ['iteration.phase', 'impl.tool']);
  assert.deepEqual(D.eventsOfRun({ id: 3, startedAt: at + 3600_000, finishedAt: at + 3700_000 }), []);
});

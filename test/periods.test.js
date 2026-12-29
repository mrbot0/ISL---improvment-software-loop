import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import '../src/core/modelAssignments.js';
import '../src/db_iteration.js';
import '../src/deploy/deploymentsDb.js';
import { initCoreSchema, openProjectDb, db } from '../src/db.js';
import { ACTIVE_PROJECT_ID, resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { setRates, usageDuring } from '../src/core/costMeter.js';
import { listIterations } from '../src/db_iteration.js';
import { buildDigest } from '../src/iteration/digest.js';
import { healthReport } from '../src/iteration/healthIndex.js';
import { periodAsked, periodBefore } from '../src/platform/limits.js';
import { audit, pdb } from '../src/platform/platformDb.js';
import { changesDuring } from '../src/platform/timeline.js';
import { tempDir } from './tempDir.js';

/** The charts: from when to when, what they are compared with, and what changed meanwhile. */
const DAY = 86_400_000;
const now = Date.now();
const dir = tempDir('periods');
setActiveProjectConfig({ ...resolveProjectConfig({ id: 'shop', codePath: dir, baseBranch: 'main' }), productDirs: ['.'] });
openProjectDb(path.join(dir, 'p.db'));
initCoreSchema();

test('a period is two moments, or so many days, and nothing that makes no sense', () => {
  assert.deepEqual(periodAsked({ days: '7' }, { now }), { since: now - 7 * DAY, until: now });
  assert.deepEqual(periodAsked({ from: String(now - 9 * DAY), to: String(now - 2 * DAY) }, { now }), { since: now - 9 * DAY, until: now - 2 * DAY });
  assert.equal(periodAsked({ from: String(now - DAY), to: String(now + 5 * DAY) }, { now }).until, now, 'what is still to come has no figures');
  assert.equal(periodAsked({ from: '1' }, { now }).since, now - 366 * DAY, 'a year is the most that is read');
  for (const none of [{}, { days: '-3' }, { days: 'many' }, { from: String(now + DAY) }, { from: String(now), to: String(now - DAY) }, { from: ['1', '2'] }]) assert.equal(periodAsked(none, { now }), null, JSON.stringify(none));
  assert.deepEqual(periodAsked({ days: 'many' }, { usual: 30, now }), { since: now - 30 * DAY, until: now });
  const asking = Date.now();
  assert.ok(periodAsked({ days: 7 }).until > asking, 'what happens in the same moment as the question is in the answer');
  assert.deepEqual(periodBefore({ since: now - 7 * DAY, until: now }), { since: now - 14 * DAY, until: now - 7 * DAY });
});

test('what was used is counted day by day, a day off is a zero, and a cost nobody knows is not', () => {
  setRates({ currency: 'EUR', models: { big: { inPer1k: 1, outPer1k: 0 } } }, 'boss');
  const used = (daysAgo, model, tokens) => pdb.prepare('INSERT INTO model_usage (ts, project_id, purpose, provider, model, prompt_tokens, eval_tokens, ms) VALUES (?, ?, ?, ?, ?, ?, 0, 100)').run(now - daysAgo * DAY, ACTIVE_PROJECT_ID, 'implement', 'openai-compatible', model, tokens);
  used(2.5, 'big', 1000); used(2.4, 'free', 500); used(0.5, 'free', 200); used(5, 'big', 9000);
  const u = usageDuring({ since: now - 3 * DAY, until: now });
  assert.deepEqual([u.calls, u.tokens, u.ms, u.cost, u.unpriced], [3, 1700, 300, 1, 2]);
  assert.deepEqual(u.byDay.map((d) => [d.tokens, d.cost]), [[1500, 1], [0, 0], [200, null]]);
  assert.equal(usageDuring({ since: now - 6 * DAY, until: now - 3 * DAY }).tokens, 9000);
});

test('the runs of a period are the ones that ended in it', () => {
  const run = (status, days, score = null) => db.prepare('INSERT INTO iterations (status, started_at, finished_at, total_score) VALUES (?, ?, ?, ?)').run(status, now - days * DAY - 1000, now - days * DAY, score);
  run('committed', 10, 60); run('rolled_back', 9); run('committed', 2, 80); run('committed', 1, 90);
  assert.equal(listIterations(40).length, 4);
  assert.equal(listIterations(40, undefined, { since: now - 3 * DAY, until: now - 1.5 * DAY }).length, 1);
  const d = buildDigest({ since: now - 7 * DAY, until: now, before: true });
  assert.deepEqual([d.counts.committed, d.landRate, d.avgScore], [2, 100, 85]);
  assert.deepEqual([d.before.committed, d.before.landRate, d.before.avgScore], [1, 50, 60]);
});

test('a stretch of time that is over is measured at its end', () => {
  for (const [days, score] of [[20, 50], [15, 70], [1, 10]]) db.prepare("INSERT INTO health_snapshots (ts, score, components) VALUES (?, ?, '{}')").run(now - days * DAY, score);
  const past = healthReport({ since: now - 25 * DAY, until: now - 10 * DAY });
  assert.deepEqual([past.trend.map((t) => t.score), past.delta, past.end], [[50, 70], 20, 70]);
  const going = healthReport({ since: now - 25 * DAY, until: now });
  assert.equal(going.end, going.score);
});

test('what changed meanwhile: releases, models, instructions and the rules of this project', () => {
  db.prepare('INSERT INTO deployments (ts, commit_count) VALUES (?, 4)').run(now - 5 * DAY);
  db.prepare('INSERT INTO deployments (ts, commit_count, undoes) VALUES (?, 4, 1)').run(now - 4 * DAY);
  const model = db.prepare("INSERT INTO model_assignment_log (ts, agent, decided_by, model, kind, reason) VALUES (?, ?, 'operator', ?, 'pinned', 'chosen')");
  ['ux', 'backend', 'security', 'tests'].forEach((agent, i) => model.run(now - 3 * DAY + i * 1000, agent, 'big'));
  model.run(now - 3 * DAY + 5000, 'ux', 'small');
  db.prepare("INSERT INTO agent_prompts (agent_id, version, system_prompt, by, created_at) VALUES ('ux', 1, 'a', 'isl', ?), ('ux', 2, 'b', 'boss', ?), ('ux', 3, 'c', 'isl', ?)").run(now - 2 * DAY, now - 2 * DAY, now - 2 * DAY);
  audit('policy.updated', { actor: 'boss', target: ACTIVE_PROJECT_ID });
  audit('policy.updated', { actor: 'boss', target: ACTIVE_PROJECT_ID });
  audit('governance.gates_changed', { actor: 'boss', target: 'another' });
  audit('company.rules_changed', { actor: 'boss' });
  audit('login', { actor: 'boss' });
  const during = { since: now - 10 * DAY, until: Date.now() + 1 };
  assert.deepEqual(changesDuring(during).map((c) => [c.kind, c.what ?? c.model ?? null, c.who?.length ?? null, c.n ?? null]), [
    ['release', null, null, 4], ['undone', null, null, 1], ['model', 'big', 3, 4], ['model', 'small', 1, 1], ['instructions', null, 1, 1], ['rules', 'prices', null, null], ['rules', 'policy', null, null], ['rules', 'company', null, null],
  ]);
  assert.equal(JSON.stringify(changesDuring(during)).includes('boss'), false, 'who did it is in the record, which not everybody may read');
  assert.deepEqual(changesDuring({ since: now - 100 * DAY, until: now - 50 * DAY }), []);
});

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promptOf, startFakeModel } from './helpers/fakeModel.js';

/** Two models on the same task: the tests choose, not who was asked first. */
const model = await startFakeModel();
const { tempDir } = await import('./tempDir.js');
await import('../src/db_iteration.js');
const { closeProjectDb, initCoreSchema, openProjectDb, setSetting } = await import('../src/db.js');
const { startIteration, startTask } = await import('../src/db_iteration.js');
const config = await import('../src/config.js');
const MA = await import('../src/core/modelAssignments.js');
const { settleDuel } = await import('../src/core/modelOutcomes.js');
const { detectModels } = await import('../src/core/models.js');
const { chosen } = await import('../src/iteration/duel.js');
const { implementParallel } = await import('../src/iteration/parallelImplementer.js');
const { createSandbox, removeWorktree } = await import('../src/sandbox/worktree.js');
const { bus } = await import('../src/bus.js');
const { db } = await import('../src/db.js');

let base; let accumulator;
const heard = [];
bus.on('event', (e) => { if (e.type === 'impl.duel') heard.push(e); });

before(async () => {
  const dir = tempDir('duel');
  const repo = path.join(dir, 'repo');
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'test'));
  fs.writeFileSync(path.join(repo, 'package.json'), '{ "name": "x", "type": "module", "scripts": { "test": "node --test" } }\n');
  fs.writeFileSync(path.join(repo, 'src', 'payment.js'), 'export const total = (a, b) => a - b;\n');
  fs.writeFileSync(path.join(repo, 'test', 'payment.test.js'), "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { total } from '../src/payment.js';\ntest('adds', () => assert.equal(total(2, 3), 5));\n");
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'first');
  base = git('rev-parse', 'HEAD');
  openProjectDb(path.join(dir, 'p.db')); initCoreSchema();
  config.ollama.embedModel = '';
  config.setActiveProjectConfig({ ...config.resolveProjectConfig({ id: 'one', codePath: repo, baseBranch: 'main' }), productDirs: ['src', 'test'], codeDirs: ['src'], productWriteGlobs: ['src/**', 'test/**'], worktreeDir: path.join(dir, 'worktrees') });
  config.setModelOverrides({ default: 'first:8b' });
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => ({ ok: true, json: async () => (String(url).endsWith('/api/tags') ? { models: [['first:8b', 8], ['second:7b', 7], ['tiny:1b', 1]].map(([name, b]) => ({ name, size: b * 6e8, details: { parameter_size: `${b}B` } })) } : String(url).endsWith('/api/ps') ? { models: [] } : { capabilities: ['completion', 'tools'], model_info: {} }) });
  await detectModels();
  globalThis.fetch = real;
});
after(async () => { if (accumulator) await removeWorktree(accumulator); closeProjectDb(); await model.close(); });
beforeEach(async () => {
  if (accumulator) await removeWorktree(accumulator);
  accumulator = await createSandbox([], base);
  model.requests.length = 0; heard.length = 0;
  setSetting('modelAssignments', {});
});

const side = (more) => ({ edits: 1, broken: 0, ran: true, tests: 0, lines: 4, ...more });
test('the tests choose; then a test of its own, then the smaller change, then the first choice', () => {
  const pick = (a, b) => { const c = chosen(a, b); return [c.first, c.clear]; };
  assert.deepEqual(pick(side({ broken: 2 }), side()), [false, true]);
  assert.deepEqual(pick(side({ broken: 1 }), side({ broken: 3 })), [true, true]);
  assert.deepEqual(pick(side({ edits: 0, broken: Infinity }), side({ broken: 9 })), [false, true]);
  assert.deepEqual(pick(side(), side({ tests: 1, lines: 40 })), [false, false]);
  assert.deepEqual(pick(side({ lines: 9 }), side()), [false, false]);
  assert.deepEqual(pick(side(), side()), [true, false]);
  assert.equal(chosen(side({ edits: 0 }), side({ edits: 0 })).why, 'neither changed anything');
});

test('the other model is of a similar size, and nobody is asked twice until a person says so', () => {
  assert.equal(MA.duelsOn(), false);
  assert.equal(MA.rivalOf('quality', 'first:8b'), 'second:7b', 'a much smaller one is not worth the time');
  assert.equal(MA.setDuels(true).duels, true);
  MA.setAutoAssign(true);
  assert.equal(MA.duelsOn(), true, 'changing something else leaves it as it is');
});

test('the one that was only not chosen does not count as failed', () => {
  const id = startIteration('test');
  const t = startTask(id, { title: 't', kind: 'improvement', agent: 'quality', area: 'src', files: [] });
  const again = (loserFailed) => { settleDuel({ taskId: t, iterationId: id, winner: 'a', loser: 'b', loserFailed }); return db.prepare("SELECT model FROM model_attempts WHERE task_id = ? AND role = 'implement' ORDER BY id").all(t).map((r) => r.model); };
  assert.deepEqual(again(false), ['a']);
  assert.deepEqual(again(true), ['b', 'a'], 'of two attempts the earlier one is the failed one');
});

const run = (files = ['src/payment.js']) => implementParallel({ accumulator, base, tasks: [{ ref: 'x', kind: 'improvement', title: 'The total of a payment is wrong', agent: 'quality', area: 'src', steps: [], files }], taskIds: [], iterationId: 1, maxParallel: 1, logger: {} });
const writes = (by) => { model.answer = (r) => ({ toolCalls: [...(r.messages.some((m) => m.role === 'tool') ? [] : [{ name: 'write_file', args: { path: 'src/payment.js', content: by[r.model] } }]), { name: 'finish', args: { summary: `done by ${r.model}` } }] }); };

test('on a critical task a second model works in a copy of its own, and the change that passes the tests is kept', async () => {
  MA.setDuels(true);
  writes({ 'first:8b': 'export const total = (a, b) => a * b;\n', 'second:7b': 'export const total = (a, b) => a + b;\n' });
  const { results } = await run();
  assert.deepEqual([...new Set(model.requests.map((r) => r.model))], ['first:8b', 'second:7b']);
  assert.ok(!model.requests.filter((r) => r.model === 'second:7b').some((r) => /a \* b/.test(promptOf(r))), 'it does not see what the first one did');
  assert.match(fs.readFileSync(path.join(accumulator, 'src/payment.js'), 'utf8'), /a \+ b/);
  assert.deepEqual([heard[0].kept, heard[0].other, heard[0].why], ['second:7b', 'first:8b', 'the tests pass with it and fail with the other']);
  assert.equal(results[0].model, 'second:7b');
});

test('with the switch off one model is enough', async () => {
  writes({ 'first:8b': 'export const total = (a, b) => a + b;\n' });
  await run();
  assert.deepEqual([...new Set(model.requests.map((r) => r.model))], ['first:8b']);
  assert.equal(heard.length, 0);
});

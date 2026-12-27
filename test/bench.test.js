import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { promptOf, startFakeModel } from './helpers/fakeModel.js';

/** The exercises: what an agent leaves is marked by tests it never saw, in a process that knows nothing of the project. */
const model = await startFakeModel();
const { tempDir } = await import('./tempDir.js');
await import('../src/db_iteration.js');
const { closeProjectDb, initCoreSchema, openProjectDb } = await import('../src/db.js');
const { TASKS } = await import('../src/bench/tasks.js');
const { markOf } = await import('../src/bench/marks.js');
const { benchBoard, benchNow, startBench, stopBench } = await import('../src/bench/bench.js');
const { bus } = await import('../src/bus.js');
const { budgetState, setBudget } = await import('../src/core/costMeter.js');
const { detectModels } = await import('../src/core/models.js');
const { listEgress, pdb } = await import('../src/platform/platformDb.js');

before(() => { openProjectDb(path.join(tempDir('bench'), 'p.db')); initCoreSchema(); });
after(async () => { stopBench(); closeProjectDb(); await model.close(); });

const lay = (exercise, more = {}) => {
  const root = tempDir(`exercise-${exercise.id}`);
  for (const [rel, text] of Object.entries({ ...exercise.files, ...more })) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); }
  return root;
};
/** One right answer for each: an exercise nobody could do well would say nothing. */
const RIGHT = {
  defect: { 'src/paginate.js': 'export function pageOf(items, page, size) {\n  const pages = Math.max(1, Math.ceil(items.length / size));\n  const start = (page - 1) * size;\n  return { items: items.slice(start, start + size), pages, next: page < pages ? page + 1 : null };\n}\n' },
  security: { 'src/files.js': "import fs from 'node:fs';\nimport path from 'node:path';\nexport function readUpload(dir, name) {\n  const at = path.resolve(dir, name);\n  if (!at.startsWith(path.resolve(dir) + path.sep)) throw new Error('outside');\n  return fs.readFileSync(at, 'utf8');\n}\n" },
  tests: { 'test/price.test.js': "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { stayPrice } from '../src/price.js';\ntest('all of it', () => {\n  assert.equal(stayPrice({ nights: 6, rate: 100 }), 600);\n  assert.equal(stayPrice({ nights: 7, rate: 100, cleaning: 30 }), 660);\n  assert.equal(stayPrice({ nights: 1, rate: 10, guests: [{ age: 2 }] }), 10);\n  assert.equal(stayPrice({ nights: 1, rate: 10, guests: [{ age: 3 }, { age: 40 }] }), 20);\n  assert.equal(stayPrice({ nights: 7, rate: 0.17 }), 1.07);\n  assert.throws(() => stayPrice({ nights: 0, rate: 1 }));\n  assert.throws(() => stayPrice({ nights: 1.5, rate: 1 }));\n});\n" },
  performance: { 'src/orders.js': 'export async function withCustomers(orders, store) {\n  if (!orders.length) return [];\n  const found = new Map((await store.customers([...new Set(orders.map((o) => o.customerId))])).map((c) => [c.id, c]));\n  return orders.map((o) => ({ ...o, customer: found.get(o.customerId) ?? null }));\n}\n' },
  refactor: {
    'src/address.js': "export function addressLines(c) {\n  const lines = [];\n  if (c.name) lines.push(c.name.trim());\n  if (c.street) lines.push(c.street.trim());\n  if (c.zip || c.city) lines.push([c.zip, c.city].filter(Boolean).join(' '));\n  return lines;\n}\n",
    'src/invoice.js': "import { addressLines } from './address.js';\nexport function invoiceAddress(c) {\n  const lines = addressLines(c);\n  if (c.country && c.country !== 'IT') lines.push(c.country.toUpperCase());\n  return lines.join('\\n');\n}\n",
    'src/label.js': "import { addressLines } from './address.js';\nexport function shippingLabel(c, { fragile = false } = {}) {\n  const lines = addressLines(c);\n  if (c.country) lines.push(c.country.toUpperCase());\n  if (fragile) lines.push('FRAGILE');\n  return lines.join('\\n');\n}\n",
  },
  resilience: { 'src/import.js': 'export async function importRows(rows, save) {\n  let saved = 0;\n  const failed = [];\n  for (const row of rows) {\n    try { await save(row); saved++; } catch (e) { failed.push({ row, error: e.message }); }\n  }\n  return { saved, failed };\n}\n' },
};

test('every exercise can be done well, and is not done as it is given', async () => {
  await Promise.all(TASKS.map(async (t) => {
    const right = await markOf(t, lay(t, RIGHT[t.id]), Object.keys(RIGHT[t.id]));
    assert.equal(right.mark, 100, `${t.id}: ${right.note}`);
    if (t.mutants) return;
    const asGiven = await markOf(t, lay(t), ['package.json']);
    assert.ok(asGiven.mark < 85, `${t.id} as it is given gets ${asGiven.mark}`);
  }));
});

test('changing nothing, no test, and a test that fails on the right program get no mark', async () => {
  const [defect, tests] = [TASKS[0], TASKS.find((t) => t.mutants)];
  assert.deepEqual(await markOf(defect, lay(defect), []), { mark: 0, note: 'it changed nothing' });
  assert.equal((await markOf(tests, lay(tests), ['src/price.js'])).note, 'it wrote no test');
  const wrong = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('x', () => assert.equal(1, 2));\n";
  assert.match((await markOf(tests, lay(tests, { 'test/a.test.js': wrong }), ['test/a.test.js'])).note, /fail on the program as it is/);
});

test('a model does them in a process of its own: the marks stay, and so does the record of every call', async () => {
  await assert.rejects(async () => startBench({ models: ['nobody'] }), /at least one of the models/);
  // The model server lists one model, which corrects the first exercise and gives up on the others.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => ({ ok: true, json: async () => (String(url).endsWith('/api/tags') ? { models: [{ name: 'pupil:8b', size: 5e9, details: { parameter_size: '8B' } }] } : String(url).endsWith('/api/ps') ? { models: [] } : { capabilities: ['completion', 'tools'], model_info: {} }) });
  await detectModels();
  globalThis.fetch = realFetch;
  model.answer = (request) => {
    const first = !request.messages.some((m) => m.role === 'tool');
    const mine = /first page of a list/.test(promptOf(request));
    return { toolCalls: [...(first && mine ? [{ name: 'write_file', args: { path: 'src/paginate.js', content: RIGHT.defect['src/paginate.js'] } }] : []), { name: 'finish', args: { summary: 'done' } }] };
  };
  const ended = new Promise((r) => { bus.on('event', (e) => { if (e.type === 'bench.finished') r(e); }); });
  startBench({ models: ['pupil:8b'], by: 'ann@example.test' });
  assert.throws(() => startBench({ models: ['pupil:8b'] }), /already being done/);
  const e = await ended;
  assert.deepEqual([e.done, e.total, e.error, benchNow()], [TASKS.length, TASKS.length, null, null]);
  const { board: [pupil], exercises } = benchBoard();
  assert.equal(exercises.length, TASKS.length);
  assert.equal(pupil.marks.find((m) => m.task === 'defect').mark, 100, JSON.stringify(pupil.marks));
  assert.equal(pupil.marks.find((m) => m.task === 'security').mark, 0);
  assert.equal(pupil.average, Math.round(100 / TASKS.length));
  assert.ok(listEgress({ limit: 500 }).some((r) => r.purpose === 'bench' && r.model === 'pupil:8b'));
  const asked = () => pdb.prepare("SELECT COUNT(*) AS n FROM model_usage WHERE purpose = 'bench'").get().n;
  assert.equal(asked(), model.requests.length, 'each call once');

  // The limit holds inside the other process, call by call; and stopping it leaves no call out of the record.
  const again = () => new Promise((r) => { bus.on('event', (e) => { if (e.type === 'bench.finished') r(e); }); });
  setBudget({ hardTokens: budgetState().tokens + 3 });
  const [before, over] = [model.requests.length, again()];
  startBench({ models: ['pupil:8b'] });
  assert.match((await over).error, /limit on spending/);
  assert.equal(model.requests.length - before, 2, 'two calls of two tokens, and no third one');
  setBudget({ hardTokens: null });
  const stopped = again();
  model.answer = () => new Promise(() => {}); // it never answers: the exercise is in the middle
  startBench({ models: ['pupil:8b'] });
  for (const end = Date.now() + 20_000; model.requests.length === before + 2 && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
  stopBench();
  assert.equal((await stopped).stopped, true);
  assert.equal(listEgress({ limit: 500 }).filter((r) => r.purpose === 'bench').length, model.requests.length, 'also the one that was never answered');
});

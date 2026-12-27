import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openProjectDb, closeProjectDb, initCoreSchema, publishManagerBrief } from '../src/db.js';
import { collectInbox, modelTrouble, sortInbox } from '../src/platform/inbox.js';
import { recordAnomaly } from '../src/reliability/reliabilityDb.js';
import { replaceQuestions, listQuestions, answerQuestion } from '../src/context/contextDb.js';
import { DATA_DIR } from '../src/config.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-inbox-'));
openProjectDb(path.join(dir, 'project.db'));
initCoreSchema();
after(() => {
  closeProjectDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an unanswered question waits in the inbox and leaves it once answered', () => {
  replaceQuestions([{ question: 'Which browsers must be supported?', source: 'pending' }, { question: 'What does it do?', answer: 'It rents things', source: 'auto' }]);
  const waiting = () => collectInbox().items.filter((i) => i.kind === 'question');
  assert.deepEqual(waiting().map((i) => i.title), ['Which browsers must be supported?']);
  assert.equal(waiting()[0].to, 'context');
  answerQuestion(listQuestions()[0].id, 'The last two versions');
  assert.equal(waiting().length, 0);
});

test('the same anomaly seen many times is one entry that says how many', () => {
  for (let i = 0; i < 5; i++) recordAnomaly({ kind: 'slow_model', severity: 'warn', message: `slow ${i}` });
  recordAnomaly({ kind: 'crash', severity: 'critical', message: 'it crashed' });
  const found = collectInbox().items.filter((i) => i.kind === 'anomaly');
  assert.equal(found.length, 2);
  assert.match(found.find((i) => i.id === 'anomaly:slow_model').detail, /5 times/);
  assert.equal(found.find((i) => i.id === 'anomaly:crash').level, 'soon');
});

test('a manager is listed only while it is alarmed', () => {
  publishManagerBrief('Risk', { status: 'alert', headline: 'two vetoes', recommendations: ['look at auth'] });
  publishManagerBrief('Quality', { status: 'ok', headline: 'fine' });
  const found = collectInbox().items.filter((i) => i.kind === 'manager');
  assert.deepEqual(found.map((i) => i.title), ['Risk: two vetoes']);
});

test('a source that cannot be read is named, and does not hide the others', () => {
  const r = collectInbox({
    broken: () => { throw new Error('no such table'); },
    fine: () => [{ id: 'a', kind: 'run', level: 'soon', title: 'x\n  y', detail: '', at: 1, to: 'runs' }],
  });
  assert.deepEqual(r.unavailable, ['broken']);
  assert.equal(r.items[0].title, 'x y');
  assert.deepEqual(r.counts, { urgent: 0, soon: 1, whenever: 0 });
});

test('urgent first, then whoever has waited longest', () => {
  const order = sortInbox([
    { id: 'late', level: 'soon', at: 20 }, { id: 'never', level: 'whenever', at: 1 },
    { id: 'early', level: 'soon', at: 10 }, { id: 'now', level: 'urgent', at: 30 }, { id: 'undated', level: 'soon', at: null },
  ]).map((i) => i.id);
  assert.deepEqual(order, ['now', 'early', 'late', 'undated', 'never']);
});

test('a model server that does not answer is urgent, and a working one is silent', () => {
  const seen = (ok, chat, extra) => ({ detectedAt: 5, activeProvider: 'ollama', providers: { ollama: { ok, host: 'http://h', error: ok ? null : 'fetch failed' }, openaiCompat: null }, chatModels: chat, ...extra });
  assert.deepEqual(modelTrouble(null), []);
  assert.deepEqual(modelTrouble(seen(true, ['m:7b'])), []);
  const [down] = modelTrouble(seen(false, []));
  assert.equal(down.level, 'urgent');
  assert.match(down.title, /does not answer/);
  assert.match(down.detail, /http:\/\/h: fetch failed/);
  assert.match(modelTrouble(seen(true, []))[0].title, /No model is installed/);
  assert.match(modelTrouble(seen(true, ['m:7b'], { activeProvider: 'openai' }))[0].title, /No model server is configured/);
});

test('a test never works on the databases of the operator', () => {
  assert.ok(DATA_DIR.startsWith(os.tmpdir()), DATA_DIR);
});

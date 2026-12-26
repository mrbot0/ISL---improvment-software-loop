import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { judgeDiff, readVerdict, splitDiff, MAX_PARTS } from '../src/iteration/verdict.js';
import { planShape, IMPROVEMENT_SIGNALS } from '../src/core/answerShapes.js';
import { chat } from '../src/ollama.js';

const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; });

const fileDiff = (name, lines) => `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -1 +1,${lines} @@\n${Array.from({ length: lines }, (_, i) => `+line ${i} of ${name}`).join('\n')}\n`;
/** A model that gives each request the next answer, and remembers what it was asked. */
const model = (...answers) => {
  const asked = [];
  const ask = async (q) => {
    asked.push(q);
    const a = answers.length > 1 ? answers.shift() : answers[0];
    if (a instanceof Error) throw a;
    return { text: typeof a === 'function' ? a(q) : a, usage: { promptTokens: 10, evalTokens: 1 } };
  };
  return { ask, asked };
};
const judge = (diff, m, more = {}) => judgeDiff({ role: 'review', system: 'Judge.', diff, ask: m.ask, ...more });

test('the mark is read where it is written, not at the first number', () => {
  const score = (s) => readVerdict(s).score;
  assert.equal(score('{"score": 82, "reason": "clear"}'), 82);
  assert.equal(score('```json\n{"score":"45","reason":"x"}\n```'), 45);
  assert.equal(score('I found 3 issues. Score: 85'), 85);
  assert.equal(score('**Score:** 0'), 0);
  assert.equal(score('It is worth 70/100'), 70);
  assert.equal(score('90\nfine'), 90);
  for (const none of ['', 'I like it', '3 issues were found', 'Score: 400', '{"score": null}', '{"reason": "x"}']) assert.equal(score(none), null, none);
});

test('a long change is cut between files and nothing of it is lost', () => {
  const diff = fileDiff('a.js', 300) + fileDiff('b.js', 20) + fileDiff('c.js', 900);
  const parts = splitDiff(diff, 6000);
  assert.ok(parts.length > 2);
  assert.ok(parts.every((p) => p.length <= 6000), parts.map((p) => p.length).join());
  assert.ok(parts.every((p) => /^\+\+\+ b\//m.test(p)), 'every part says which file it is about');
  for (const [name, n] of [['a.js', 300], ['b.js', 20], ['c.js', 900]]) for (let i = 0; i < n; i++) assert.ok(parts.some((p) => p.includes(`+line ${i} of ${name}`)), `${name} ${i}`);
  assert.deepEqual(splitDiff('  '), []);
});

test('no answer is no mark', async () => {
  const gone = await judge(fileDiff('a.js', 3), model(new Error('fetch failed')));
  assert.deepEqual([gone.score, gone.unread], [null, 'fetch failed']);
  const vague = model('lovely work');
  const r = await judge(fileDiff('a.js', 3), vague);
  assert.equal(r.score, null);
  assert.match(r.unread, /answered without a score/);
  assert.equal(vague.asked.length, 2, 'asked once more before giving up');
  assert.equal(vague.asked[1].temperature, 0);
});

test('a change is as good as its worst part, and that part is named', async () => {
  const diff = fileDiff('good.js', 700) + fileDiff('bad.js', 700);
  const m = model((q) => (/PART \d+ OF \d+/.test(q.user) && q.user.includes('of bad.js') ? '{"score": 20, "reason": "broken"}' : '{"score": 95, "reason": "ok"}'));
  const r = await judge(diff, m);
  assert.deepEqual([r.score, r.reason, r.parts], [20, 'broken', 2]);
  assert.deepEqual(r.where, ['bad.js']);
  assert.ok(m.asked[0].user.includes('bad.js'), 'the first part is told what the other one touches');
  assert.equal(r.tokensIn, 20);
});

test('a mark next to the minimum is asked again, and one far from it is not', async () => {
  const near = model('{"score": 71, "reason": "just"}', '{"score": 61, "reason": "a hole"}');
  const r = await judge(fileDiff('a.js', 3), near, { floor: 70 });
  assert.deepEqual([r.score, r.reason, r.second.first, r.second.score], [66, 'a hole', 71, 61]);
  const far = model('{"score": 92, "reason": "fine"}');
  await judge(fileDiff('a.js', 3), far, { floor: 70 });
  assert.equal(far.asked.length, 1);
  const alone = await judge(fileDiff('a.js', 3), model('{"score": 71, "reason": "just"}', new Error('busy')), { floor: 70 });
  assert.equal(alone.score, 71, 'without a second opinion the first one stands');
});

test('a change nobody could read whole is not judged at all', async () => {
  const m = model('{"score": 99, "reason": "x"}');
  const r = await judge(Array.from({ length: MAX_PARTS + 2 }, (_, i) => fileDiff(`f${i}.js`, 900)).join(''), m);
  assert.equal(r.tooLong, true);
  assert.equal(r.score, null);
  assert.equal(m.asked.length, 0);
});

test('a server that takes no schema is asked in words, and only once with it', async () => {
  const sent = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/api/show')) return { ok: true, json: async () => ({}) };
    const body = JSON.parse(init.body);
    sent.push(!!body.format);
    if (body.format) return { ok: false, status: 400, text: async () => '{"error":"invalid format: expected \\"json\\""}' };
    return { ok: true, body: (async function* () { yield new TextEncoder().encode('{"message":{"content":"{}"},"done":true}\n'); })() };
  };
  const ask = () => chat({ messages: [{ role: 'user', content: 'x' }], model: 'old:1b', schema: planShape(['quality']) });
  assert.equal((await ask()).content, '{}');
  assert.equal((await ask()).content, '{}');
  assert.deepEqual(sent, [true, false, false]);
});

test('what may be missing from an answer is not required by its shape', () => {
  assert.ok(!IMPROVEMENT_SIGNALS.properties.signals.items.required.includes('patch'));
  assert.deepEqual(planShape(['docs']).properties.tasks.items.properties.agent.enum, ['docs']);
});

test('the end of a very long line is read too', () => {
  const long = `+const table = "${'x'.repeat(30_000)}"; run(secret);`;
  const parts = splitDiff(`diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n${long}\n`, 6000);
  assert.ok(parts.every((p) => p.length <= 6000));
  assert.ok(parts.at(-1).includes('run(secret);'));
  assert.ok(parts.slice(1).every((p) => p.includes('\n+[the same line goes on] ')), 'and is still an added line');
  const all = parts.join('').match(/x/g).length;
  assert.equal(all, 30_000, 'nothing of it is lost');
});

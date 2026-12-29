import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

/** The one door to every model: where the call goes, how much is read, how long the answer is, and what happens when it goes wrong. */

const HERE = { name: 'here:8b', size: 5e9, details: { parameter_size: '8B' } };
const ollama = { asked: [], answer: null, info: {}, tags: [HERE] };
const other = { asked: [], answer: null };
const line = (o) => `${JSON.stringify(o)}\n`;
const read = async (req) => { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : null; };
const local = http.createServer(async (req, res) => {
  const body = await read(req);
  if (req.url === '/api/show') return res.end(JSON.stringify(ollama.info[body.model] ?? {}));
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: ollama.tags }));
  if (req.url === '/api/ps') return res.end('{"models":[]}');
  ollama.asked.push(body);
  return ollama.answer(res, body, ollama.asked.length);
});
const compat = http.createServer(async (req, res) => {
  const body = await read(req);
  if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'there-large', context_length: 200000 }] }));
  other.asked.push(body);
  return other.answer(res, body, other.asked.length);
});
await Promise.all([local, compat].map((s) => new Promise((r) => { s.keepAliveTimeout = 0; s.listen(0, '127.0.0.1', r); })));
process.env.OLLAMA_HOST = `http://127.0.0.1:${local.address().port}`;
process.env.OLLAMA_MODEL = 'here:8b';
process.env.ISL_LLM_PROVIDER = 'ollama';
process.env.ISL_LLM_BASE_URL = `http://127.0.0.1:${compat.address().port}/v1`;

const { tempDir } = await import('./tempDir.js');
await import('../src/db_iteration.js');
const { openProjectDb, closeProjectDb } = await import('../src/db.js');
openProjectDb(`${tempDir('model-layer-db')}/project.db`);
const { chat, isTransient, answerLimit } = await import('../src/ollama.js');
const { placeOf, idFor } = await import('../src/core/modelPlace.js');
const { repeated } = await import('../src/core/repetition.js');
const ctx = await import('../src/core/modelContext.js');
const { detectModels } = await import('../src/core/models.js');
const { thinkingPace, watchTokens } = await import('../src/core/pace.js');
const cost = await import('../src/core/costMeter.js');

after(() => { closeProjectDb(); for (const s of [local, compat]) { s.closeAllConnections(); s.close(); } });

const says = (text, extra = {}) => (res) => res.end(line({ message: { content: text }, done: true, prompt_eval_count: 5, eval_count: 5, ...extra }));
const sse = (text, extra = {}) => (res) => { res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, ...extra }] })}\n\n`); res.end('data: [DONE]\n\n'); };
const hi = [{ role: 'system', content: 'RULES' }, { role: 'user', content: 'hi' }];
const reset = () => { ollama.asked.length = 0; other.asked.length = 0; };

test('a model says where it lives: two servers can be used at the same time', async () => {
  assert.deepEqual(placeOf('here:8b'), { remote: false, name: 'here:8b' });
  assert.deepEqual(placeOf('remote:there-large'), { remote: true, name: 'there-large' });
  assert.equal(idFor('there-large', true), 'remote:there-large');
  ollama.answer = says('from here');
  other.answer = sse('from there');
  reset();
  assert.equal((await chat({ messages: hi, model: 'here:8b', purpose: 'test' })).content, 'from here');
  assert.equal((await chat({ messages: hi, model: 'remote:there-large', purpose: 'test' })).content, 'from there');
  assert.equal(ollama.asked[0].model, 'here:8b');
  assert.equal(other.asked[0].model, 'there-large');
  const found = await detectModels();
  assert.deepEqual(found.models.map((m) => m.id), ['here:8b', 'remote:there-large']);
});

test('the other server is asked again too: when it is busy, after the time it says', async () => {
  reset();
  other.answer = (res, _b, n) => {
    if (n === 1) { res.statusCode = 429; res.setHeader('retry-after', '1'); return res.end('slow down'); }
    if (n === 2) { res.statusCode = 503; return res.end('restarting'); }
    return sse('at last')(res);
  };
  const t = Date.now();
  assert.equal((await chat({ messages: hi, model: 'remote:there-large', purpose: 'test' })).content, 'at last');
  assert.equal(other.asked.length, 3);
  assert.ok(Date.now() - t >= 1000, 'it waited what it was told to wait');
  assert.ok(!isTransient(new Error('LLM provider x → 429: insufficient_quota')), 'no money left: asking again does not help');
  assert.ok(!isTransient(new Error('LLM provider x → 401: no')));
});

test('an answer has a greatest length, and one that reached it says so', async () => {
  reset();
  ollama.answer = says('half an ans', { done_reason: 'length' });
  const a = await chat({ messages: hi, model: 'here:8b', purpose: 'test', maxTokens: 900 });
  assert.equal(a.cut, true);
  assert.equal(ollama.asked[0].options.num_predict, 900);
  assert.equal(answerLimit(), 16384);

  // A service that wants the limit under its newer name, or allows less of it, is still used.
  other.answer = (res, body, n) => {
    if (n === 1) { res.statusCode = 400; return res.end("Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead."); }
    if (n === 2) { res.statusCode = 400; return res.end('max_completion_tokens is too large: 16384'); }
    return sse('ok', { finish_reason: 'length' })(res);
  };
  const b = await chat({ messages: hi, model: 'remote:small-answers', purpose: 'test' });
  assert.equal(b.cut, true);
  assert.deepEqual(other.asked.map((r) => [r.max_tokens, r.max_completion_tokens]), [[16384, undefined], [undefined, 16384], [undefined, undefined]]);
});

test('a model that goes round in circles is stopped, asked once more, then given up', async () => {
  assert.equal(repeated(`Let me see. ${'I will read it again. '.repeat(200)}`)?.length, 'I will read it again. '.length);
  assert.ok(repeated(`a normal beginning.${' '.repeat(4000)}`));
  assert.equal(repeated(Array.from({ length: 900 }, (_, i) => `const v${i} = ${i * 7};`).join('\n')), null, 'code that looks alike is not the same');
  const round = (res) => {
    let n = 0;
    const t = setInterval(() => { if (res.destroyed || n++ > 400) return clearInterval(t); res.write(line({ message: { content: 'the same network words '.repeat(20) } })); }, 1);
  };
  reset();
  ollama.answer = (res, _b, n) => (n === 1 ? round(res) : says('out of it')(res));
  assert.equal((await chat({ messages: hi, model: 'here:8b', purpose: 'test' })).content, 'out of it');
  assert.ok(ollama.asked[1].options.temperature > ollama.asked[0].options.temperature);
  reset();
  ollama.answer = round;
  await assert.rejects(chat({ messages: hi, model: 'here:8b', purpose: 'test' }), /kept repeating the same text/);
  assert.equal(ollama.asked.length, 2);
});

test('each model reads what it was made for, more only if it fits, and never loses its instructions', async () => {
  const info = (max, layers = 32) => ({ 'x.context_length': max, 'x.block_count': layers, 'x.attention.head_count': 32, 'x.attention.head_count_kv': 8, 'x.embedding_length': 4096 });
  ctx.noteModel('small:3b', info(8192), 2e9);
  ctx.noteModel('wide:8b', info(262144), 5e9);
  assert.equal(ctx.usualContext('small:3b'), 8192, 'asking for more than it has loses the beginning of the prompt');
  assert.equal(ctx.usualContext('unknown'), 32768);
  assert.equal(ctx.contextFor('unknown', 900_000, 1000), 32768, 'nothing is known of it: the usual size');
  // 32 layers × 8 heads × 128 × 2 × 2 bytes = 131 KB for each token.
  assert.equal(ctx.largestFor('wide:8b', 16e9), Math.floor((16e9 * 0.7 - 5e9) / 131072));

  ctx.setChosenContexts({ 'wide:8b': 16384 });
  assert.equal(ctx.contextFor('wide:8b', 900_000, 1000), 16384, 'chosen by a person');
  ctx.setChosenContexts({});
  if (ctx.largestFor('wide:8b') >= 65536) {
    assert.equal(ctx.contextFor('wide:8b', 120_000, 1000), 49152);
    assert.equal(ctx.contextFor('wide:8b', 100, 1000), 49152, 'it does not shrink back: the model would be loaded again');
  }

  reset();
  ollama.answer = says('ok');
  await chat({ messages: [{ role: 'system', content: 'RULES' }, { role: 'user', content: `START ${'x'.repeat(90_000)} END` }], model: 'small:3b', purpose: 'test' });
  const [system, user] = ollama.asked[0].messages;
  assert.equal(ollama.asked[0].options.num_ctx, 8192);
  assert.equal(system.content, 'RULES');
  assert.ok(/^START x+\n\[… \d+ characters left out: this is all the model can read at once …\]\nx+ END$/.test(user.content), user.content.replace(/x{20,}/g, 'x…'));
  assert.ok(user.content.length < 8192 * 3.2);
  assert.ok(ollama.asked[0].options.num_predict >= 512);
});

test('who judges a change reads all of it: in smaller parts for a small model, or it gives no mark', async () => {
  const { judgeDiff, partFor } = await import('../src/iteration/verdict.js');
  const { setModelConfig, resetModelConfig } = await import('../src/core/models.js');
  ollama.tags = [HERE, { ...HERE, name: 'little:3b', details: { parameter_size: '3B' } }];
  ollama.info['little:3b'] = { model_info: { 'x.context_length': 4096 } };
  await detectModels();
  setModelConfig({ roles: { review: 'little:3b' } });
  try {
    reset();
    ollama.answer = says('{"score": 88, "reason": "fine"}');
    const file = (n) => `diff --git a/f${n}.js b/f${n}.js\n--- a/f${n}.js\n+++ b/f${n}.js\n@@ -1,1 +1,40 @@\n${Array.from({ length: 60 }, (_, i) => `+const value${n}_${i} = compute(${i});`).join('\n')}\n`;
    const diff = Array.from({ length: 8 }, (_, n) => file(n)).join('');
    const v = await judgeDiff({ role: 'review', system: 'Judge it.', diff });
    assert.equal(v.score, 88);
    assert.ok(partFor('little:3b') < 9000 && v.parts > 1);
    const read = ollama.asked.map((r) => r.messages.at(-1).content).join('\n');
    for (let n = 0; n < 8; n++) for (const i of [0, 30, 59]) assert.ok(read.includes(`value${n}_${i} `), `value${n}_${i} was read`);
    assert.ok(!/left out/.test(read));
    assert.ok(ollama.asked.every((r) => r.truncate === false));
    assert.equal((await judgeDiff({ role: 'review', system: 'x'.repeat(12_000), diff })).score, null, 'no room for the change next to the question');
  } finally { resetModelConfig(); ollama.tags = [HERE]; await detectModels(); }
  const long = (n) => [{ role: 'user', content: 'x'.repeat(n) }];
  await assert.rejects(chat({ messages: long(90_000), model: 'small:3b', whole: true, purpose: 'test' }), { name: 'DoesNotFit' });
  // The other service: it says how much it reads, or it is found out from what it says it has read.
  other.answer = sse('{"score": 90}');
  await assert.rejects(chat({ messages: long(900_000), model: 'remote:there-large', whole: true, purpose: 'test' }), { name: 'DoesNotFit' });
  other.answer = (res) => { res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '90' } }], usage: { prompt_tokens: 4096, completion_tokens: 2 } })}\n\n`); res.end('data: [DONE]\n\n'); };
  await assert.rejects(chat({ messages: long(90_000), model: 'remote:silent', whole: true, purpose: 'test' }), /read only a part/);
  assert.equal(partFor('remote:silent') < 8000, true, 'found out, and the next parts are made for it');
  assert.equal((await chat({ messages: long(9000), model: 'remote:silent', whole: true, purpose: 'test' })).content, '90');
  await assert.rejects(chat({ messages: long(17_000), model: 'remote:silent-2', whole: true, purpose: 'test' }), /4096 tokens of about 5313/);
});

test('a second opinion is of the whole part too, or the first model gives it', async () => {
  const { judgeDiff } = await import('../src/iteration/verdict.js');
  ollama.tags = [HERE, { ...HERE, name: 'narrow:8b' }];
  ollama.info['narrow:8b'] = { model_info: { 'x.context_length': 4096 } };
  await detectModels();
  try {
    const diff = `diff --git a/a.js b/a.js\n--- a/a.js\n+++ b/a.js\n@@ -1,1 +1,300 @@\n${Array.from({ length: 300 }, (_, i) => `+const value_${i} = compute(${i});`).join('\n')}\n`;
    const asked = (m) => ollama.asked.filter((r) => r.model === m).map((r) => r.messages.at(-1).content);
    // The hole is at the end, in what a model that reads less would not have seen.
    ollama.answer = (res, body) => says(JSON.stringify({ score: body.model === 'narrow:8b' && /value_299 /.test(body.messages.at(-1).content) ? 40 : 72, reason: 'r' }))(res);
    reset();
    const v = await judgeDiff({ role: 'review', system: 'Judge it.', diff, floor: 70 });
    assert.deepEqual([v.second.model, v.second.score, v.score], ['narrow:8b', 40, 56]);
    assert.equal(asked('here:8b').length, 1);
    assert.ok(asked('narrow:8b').length > 1);

    ollama.answer = (res, body) => { if (body.model === 'narrow:8b') { res.statusCode = 400; return res.end('no'); } return says(ollama.asked.length === 1 ? '{"score": 71}' : '{"score": 65}')(res); };
    reset();
    const w = await judgeDiff({ role: 'review', system: 'Judge it.', diff, floor: 70 });
    assert.deepEqual([w.second.model, w.second.score, w.score], ['here:8b', 65, 68]);

    // It stops half-way, after it has found something: that is not forgotten.
    ollama.answer = (res, body) => {
      if (body.model === 'here:8b') return says('{"score": 71}')(res);
      if (/value_10 /.test(body.messages.at(-1).content)) return says('{"score": 20, "reason": "a hole"}')(res);
      res.statusCode = 400;
      return res.end('no');
    };
    reset();
    const x = await judgeDiff({ role: 'review', system: 'Judge it.', diff, floor: 70 });
    assert.deepEqual([x.second.model, x.second.score, x.reason], ['narrow:8b', 20, 'a hole']);
  } finally { ollama.tags = [HERE]; await detectModels(); }
});

test('what a broken answer used is counted, and so is one whose service does not say', async () => {
  const { pdb } = await import('../src/platform/platformDb.js');
  const last = () => pdb.prepare('SELECT prompt_tokens p, eval_tokens e, failed f FROM model_usage ORDER BY id DESC LIMIT 1').get();
  reset();
  ollama.answer = (res) => { res.write(line({ message: { content: 'y'.repeat(3200) } })); setTimeout(() => res.end(line({ error: 'out of memory' })), 5); };
  await assert.rejects(chat({ messages: [{ role: 'user', content: 'x'.repeat(6400) }], model: 'here:8b', purpose: 'test' }), /out of memory/);
  assert.deepEqual({ ...last() }, { p: 2000, e: 1000, f: 1 });

  other.answer = sse('z'.repeat(320)); // no usage in what it sends
  const { usage } = await chat({ messages: [{ role: 'user', content: 'x'.repeat(640) }], model: 'remote:there-large', purpose: 'test' });
  assert.deepEqual(usage, { promptTokens: 200, evalTokens: 100 });
  assert.deepEqual({ ...last() }, { p: 200, e: 100, f: 0 });

  // Refused before it began: nothing was used.
  ollama.answer = (res) => { res.statusCode = 400; res.end('bad'); };
  await assert.rejects(chat({ messages: hi, model: 'here:8b', purpose: 'test' }), /400/);
  assert.deepEqual({ ...last() }, { p: 0, e: 0, f: 1 });
});

test('it thinks at length to decide, to write and after a failure, not to choose the next file to open', () => {
  const pace = thinkingPace(false);
  const read = [{ name: 'read_file', said: 'const a = 1;' }];
  assert.ok(pace.on, 'the first step');
  pace.after(read); assert.ok(!pace.on);
  pace.after(read); assert.ok(!pace.on);
  pace.after(read); assert.ok(pace.on, 'never more than two in a row without');
  pace.after(read); assert.ok(!pace.on);
  pace.after([{ name: 'read_file', said: 'Error: no such file' }]); assert.ok(pace.on);
  pace.after([...read, { name: 'edit_file', said: 'ok' }]); assert.ok(pace.on);
  pace.after(read); pace.deep(); assert.ok(pace.on);
  assert.ok((() => { const always = thinkingPace(true); always.after(read); return always.on; })());
});

test('a job past its tokens is told once to come to an end', () => {
  const over = watchTokens({ tokens: 1000 });
  assert.equal(over(900), null);
  assert.match(over(1200).say, /2 steps left/);
  assert.equal(over(1300), null);
  assert.equal(watchTokens(null)(9e9), null);
});

test('once the limit on spending is reached no model is asked for work, and Alfred still answers', async () => {
  ollama.answer = says('ok');
  cost.setBudget({ hardTokens: 12 });
  try {
    const { bus } = await import('../src/bus.js');
    const heard = [];
    const on = (e) => { if (e.type === 'budget.reached') heard.push(e.reason); };
    bus.on('event', on);
    await chat({ messages: hi, model: 'here:8b', purpose: 'chat' });
    bus.off('event', on);
    assert.match(heard[0], /hard budget reached/);
    await assert.rejects(chat({ messages: hi, model: 'here:8b', purpose: 'implement' }), { name: 'BudgetReached' });
    assert.equal((await chat({ messages: hi, model: 'here:8b', purpose: 'chat' })).content, 'ok');
    assert.ok(cost.periodEnd() > Date.now());
  } finally { cost.setBudget({ hardTokens: null }); }
  cost.setRates({ currency: 'EUR', models: { 'here:8b': { inPer1k: 1, outPer1k: 1 } } });
  assert.equal(cost.priceOfAToken().price, 0.001);
});

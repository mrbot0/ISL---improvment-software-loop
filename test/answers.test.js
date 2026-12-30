import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { bus } from '../src/bus.js';
import { ofField } from '../src/core/ofField.js';
import { numbered, wrap } from '../src/platform/answers.js';

const written = [];
bus.on('event', (e) => { if (e.type === 'log') written.push(e); });

const CODE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
const served = async (t, { passedOn = false } = {}) => {
  const app = express();
  app.use(numbered({ passedOn }));
  const say = (path, fn) => app.get(path, wrap(fn));
  say('/api/field', () => { throw ofField('name', Object.assign(new Error('Give it a name.'), { status: 400 })); });
  say('/api/plain', async () => { throw new Error('That is not possible'); });
  say('/api/again', () => { throw Object.assign(new Error('Show that it is you'), { status: 403, needsPassword: true }); });
  say('/api/mistake', () => { const nothing = undefined; return nothing.name; });
  say('/api/other', () => { throw Object.assign(new Error('The model did not answer'), { status: 502 }); });
  say('/api/far', () => fetch('http://127.0.0.1:9/')); // nobody is there
  say('/api/begun', (_req, res) => { res.write('one'); throw new Error('and then'); });
  say('/api/ready', (_req, res) => res.status(503).json({ ready: false }));
  app.get('/page', (_req, res) => res.send('page'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => { server.once('listening', r); });
  t.after(() => server.close());
  return async (path, headers) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { headers }); return { status: r.status, code: r.headers.get('x-isl-request'), body: await r.text().then((s) => { try { return JSON.parse(s); } catch { return s; } }) }; };
};
const inTheLog = (code) => written.filter((l) => l.message.includes(code));

test('a refusal says why, and which field it is about', async (t) => {
  const get = await served(t);
  assert.deepEqual((({ status, body }) => [status, body])(await get('/api/field')), [400, { error: 'Give it a name.', field: 'name' }]);
  assert.deepEqual((({ status, body }) => [status, body])(await get('/api/plain')), [400, { error: 'That is not possible' }]);
  assert.deepEqual((({ status, body }) => [status, body])(await get('/api/again')), [403, { error: 'Show that it is you', needsPassword: true }]);
});

test('a fault of ISL is not told in the words of the code, and the log has it under the number that was given', async (t) => {
  const get = await served(t);
  const { status, body, code } = await get('/api/mistake');
  assert.equal(status, 500);
  assert.doesNotMatch(body.error, /undefined|properties/);
  assert.match(code, CODE);
  assert.match(inTheLog(code)[0].message, /GET \/api\/mistake: TypeError/);
  const other = await get('/api/other');
  assert.deepEqual([other.status, other.body.error], [502, 'The model did not answer']);
  assert.equal(inTheLog(other.code).length, 1);
  const far = await get('/api/far');
  assert.deepEqual([far.status, far.body.error], [502, 'The service that was asked cannot be reached.']);
  assert.match(inTheLog(far.code)[0].message, /fetch failed \(.+\)/);
});

test('every request has a number of its own, and the log only the ones that went wrong', async (t) => {
  const get = await served(t);
  const [a, b] = [await get('/api/field'), await get('/api/field', { 'x-isl-request': 'AAAA-2222' })];
  assert.match(a.code, CODE);
  assert.notEqual(b.code, 'AAAA-2222', 'whoever asks does not choose it');
  assert.equal(inTheLog(a.code).length, 0);
  assert.equal((await get('/page')).code, null);
  const ready = await get('/api/ready');
  assert.equal(ready.status, 503);
  assert.equal(inTheLog(ready.code).length, 0, 'who watches the machines asks it all the time');
  assert.equal((await (await served(t, { passedOn: true }))('/api/field', { 'x-isl-request': 'AAAA-2222' })).code, 'AAAA-2222');
});

test('an answer that had begun is closed, and the server goes on', async (t) => {
  const get = await served(t);
  assert.equal((await get('/api/begun')).body, 'one');
  assert.equal((await get('/api/field')).status, 400);
});

test('a model server that is off is said in words, wherever it is shown', async () => {
  const { whyNoAnswer } = await import('../src/core/unreachable.js');
  const why = (go) => go.then(() => assert.fail('it answered'), whyNoAnswer);
  assert.equal(await why(fetch('http://127.0.0.1:9/')), 'it does not answer');
  assert.equal(await why(Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))), 'it does not answer');
  assert.equal(await why(Promise.reject(new Error('Unexpected end of JSON input'))), 'Unexpected end of JSON input');
});

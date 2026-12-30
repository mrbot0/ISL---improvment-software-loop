import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { startFakeModel } from './helpers/fakeModel.js';

/**
 * What a person sets must be what is in force afterwards, and every other open window must hear of it.
 */
const model = await startFakeModel({ answer: (r) => (r.model === 'dead:1b' ? '' : 'ok') });
const { bus } = await import('../src/bus.js');
const { openProjectDb, closeProjectDb, initCoreSchema, listEvents, setSetting } = await import('../src/db.js');
await import('../src/db_iteration.js');
await import('../src/memory/memoryDb.js');
const { modelFor, ROLE_KEYS } = await import('../src/config.js');
const { adoptModel } = await import('../src/core/modelPull.js');
const { getModelConfig, resetModelConfig } = await import('../src/core/models.js');
const { getScope, setScope, scopeBrief, themeBlocked } = await import('../src/core/scope.js');
const { getSchedule, setSchedule } = await import('../src/core/improvementWindows.js');
const { controller } = await import('../src/core/controller.js');
const { orchestrator } = await import('../src/orchestrator.js');
const { mountFeatureRoutes } = await import('../src/platform/featureRoutes.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-settings-'));
openProjectDb(path.join(dir, 'project.db'));
initCoreSchema();

const app = express();
app.use(express.json(), (req, _res, next) => { req.user = { id: 'a', email: 'admin@test', role: 'admin' }; next(); });
mountFeatureRoutes(app);
const server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
await new Promise((r) => { server.once('listening', r); });
const call = async (method, url, body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};
/** What `config.changed` said was changed while `fn` ran. */
const announced = async (fn) => {
  const said = [];
  const hear = (e) => said.push(e.what);
  bus.on('config.changed', hear);
  try { await fn(); } finally { bus.off('config.changed', hear); }
  return said;
};

after(async () => {
  server.closeAllConnections();
  server.close();
  await model.close();
  closeProjectDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a tested model is really given to the work it was tested for, and to nothing else', async () => {
  const r = await adoptModel('big:14b', { roles: ['review', 'plan'] });
  assert.equal(r.adopted, true);
  assert.deepEqual(getModelConfig(), { default: '', chat: '', embed: '', roles: { implement: '', review: 'big:14b', security: '', plan: 'big:14b', research: '' }, contexts: {} });
  assert.equal(modelFor('review'), 'big:14b', 'and the next call uses it');
});

test('every kind of work, and the chat, when that is what was asked', async () => {
  resetModelConfig();
  const { body } = await call('POST', '/api/models/adopt', { model: 'big:14b', chat: true });
  assert.equal(body.adopted, true);
  assert.equal(body.config.chat, 'big:14b');
  assert.deepEqual(ROLE_KEYS.filter((role) => body.config.roles[role] !== 'big:14b'), []);
});

test('only the chat, when nothing else was chosen', async () => {
  resetModelConfig();
  const { body } = await call('POST', '/api/models/adopt', { model: 'big:14b', roles: [], chat: true });
  assert.equal(body.adopted, true, body.error);
  assert.deepEqual(getModelConfig(), { default: '', chat: 'big:14b', embed: '', roles: { implement: '', review: '', security: '', plan: '', research: '' }, contexts: {} });
  assert.equal((await adoptModel('big:14b', { roles: [] })).adopted, false, 'nothing at all is still a mistake');
  assert.equal((await adoptModel('big:14b', { roles: ['nobody'], alsoChat: true })).adopted, false, 'and so is a kind of work that does not exist');
});

test('a model that does not answer changes nothing', async () => {
  const before = getModelConfig();
  assert.equal((await adoptModel('dead:1b', { roles: ['review'] })).adopted, false);
  assert.deepEqual(getModelConfig(), before);
});

test('a limit set to null is taken away, and stays away', () => {
  assert.equal(getScope().caps.tests, 25, 'a fresh project starts with one');
  const { caps } = setScope({ caps: { tests: null } });
  assert.equal('tests' in caps, false);
  assert.equal(caps.docs, 15, 'the others stay');
  assert.equal('tests' in getScope().caps, false);
  assert.equal(themeBlocked('tests', 10, 10), null);
  assert.doesNotMatch(scopeBrief(), /Tests may be at most/);
  assert.equal(setScope({ directives: 'x' }).caps.tests, undefined, 'saving something else does not bring it back');
  assert.equal(setScope({ caps: { tests: 40 } }).caps.tests, 40);
});

test('a limit that is not a number above zero is refused, and the one there was stays', async () => {
  setScope({ caps: { tests: 40, security: 30 } });
  // 0 used to bring the default 25% back for the tests, and to take the limit of the security work away.
  for (const caps of [{ tests: 0 }, { security: 0 }, { tests: -3 }, { security: 'none' }, { tests: '' }]) {
    const r = await call('POST', '/api/scope', { caps });
    assert.equal(r.status, 400, JSON.stringify(caps));
    assert.match(r.body.error, /caps\.\w+ must be a positive number/);
    assert.deepEqual([getScope().caps.tests, getScope().caps.security], [40, 30], JSON.stringify(caps));
  }
  assert.deepEqual([setScope({ caps: { security: null } }).caps.tests, setScope({ caps: { tests: 150 } }).caps.tests], [40, 100]);
});

test('a scope saved before limits could be removed still reads as it did', () => {
  setSetting('improvementScope', { focus: { ux: 30 }, caps: { ux: 50 } });
  assert.deepEqual(getScope().caps, { tests: 25, docs: 15, ux: 50 });
  setSetting('improvementScope', { caps: { tests: 100 } });
  assert.equal(getScope().caps.tests, 100);
});

test('a schedule with no day is refused, and the saved one stays', async () => {
  setSchedule({ days: [1, 2] });
  for (const days of [[], [9], ['monday']]) {
    const r = await call('POST', '/api/schedule', { enabled: true, days });
    assert.equal(r.status, 400, JSON.stringify(days));
    assert.match(r.body.error, /day/);
  }
  assert.deepEqual([getSchedule().days, getSchedule().enabled], [[1, 2], false]);
  assert.equal((await call('POST', '/api/schedule', { startHour: 3 })).status, 200, 'days that are not mentioned are not a mistake');
  assert.deepEqual(getSchedule().days, [1, 2]);
});

test('nothing at all is not midnight, and not Sunday', async () => {
  setSchedule({ days: [1, 2], startHour: 3, endHour: 5 });
  for (const days of [[null], [''], [true]]) assert.equal((await call('POST', '/api/schedule', { days })).status, 400, JSON.stringify(days));
  for (const patch of [{ startHour: '' }, { startHour: 25 }, { endHour: false }, { endHour: 4.5 }]) setSchedule(patch);
  assert.deepEqual([getSchedule().days, getSchedule().startHour, getSchedule().endHour], [[1, 2], 3, 5]);
  const { days, startHour } = setSchedule({ days: ['3'], startHour: '0' });
  assert.deepEqual([days, startHour], [[3], 0], 'a form sends numbers as text');
});

test('every setting changed by one window is announced to the others', async () => {
  const post = (url, body) => () => call('POST', url, body);
  assert.deepEqual(await announced(post('/api/goal', { text: 'Faster start' })), ['goal']);
  assert.deepEqual(await announced(post('/api/schedule', { startHour: 4 })), ['schedule']);
  assert.deepEqual(await announced(post('/api/schedule', { days: [] })), [], 'a refusal changed nothing');
  assert.deepEqual(await announced(post('/api/models/routing', { maxFiles: 2 })), ['model-routing']);
  assert.deepEqual(await announced(post('/api/models/config', { roles: { plan: 'm:1b' } })), ['models']);
  assert.deepEqual(await announced(post('/api/models/reset', {})), ['models']);
  assert.deepEqual(await announced(post('/api/scope', { directives: 'y' })), ['scope']);
  assert.deepEqual(await announced(post('/api/scope/reset', {})), ['scope']);
  let id;
  assert.deepEqual(await announced(async () => { ({ id } = (await call('POST', '/api/memory', { title: 'Keep edits small' })).body); }), ['memory']);
  assert.deepEqual(await announced(post(`/api/memory/${id}/pin`, { pinned: true })), ['memory']);
  assert.deepEqual(await announced(() => call('DELETE', `/api/memory/${id}`)), ['memory']);
});

test('the place an approved proposal goes to is part of what the settings page reads', () => {
  orchestrator.setApplyMode('direct');
  assert.equal(controller.state().fleet.applyMode, 'direct');
  orchestrator.setApplyMode('branch');
  assert.equal(controller.state().fleet.applyMode, 'branch');
});

test('the durable events are events somebody emits', () => {
  const src = (f) => fs.readFileSync(path.join(import.meta.dirname, '..', f), 'utf8');
  const durable = [...src('src/bus.js').split('const DURABLE = new Set([')[1].split(']);')[0].matchAll(/^\s*'([^']+)'/gm)].map((m) => m[1]);
  assert.ok(durable.length > 20);
  const all = fs.readdirSync(path.join(import.meta.dirname, '../src'), { recursive: true }).map(String).filter((f) => f.endsWith('.js')).map((f) => src(path.join('src', f))).join('\n');
  assert.deepEqual(durable.filter((e) => !new RegExp(`\\b(?:emit|busEmit)\\(\\s*'${e.replace('.', '\\.')}'`).test(all)), []);
  assert.ok(listEvents(50).some((e) => e.type === 'config.changed'));
});

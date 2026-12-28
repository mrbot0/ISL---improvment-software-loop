import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { how, severalProjects } from './helpers/severalProjects.js';
import { tempDir } from './tempDir.js';

/** One change that two projects make together: it goes out in both, or in none. */
let w;
let approver;
let linked;
before(async () => {
  w = await severalProjects(tempDir('linked'), ['shop', 'lamp']);
  approver = await w.person('approver@example.test', 'admin');
});
after(() => w?.stop());

test('one after the other, each told what the one before did, and none goes out alone', async () => {
  linked = await w.start({ title: 'The second version', description: 'Say VERSION 2', together: true, parts: w.parts('shop', 'lamp') });
  const c = await w.until(linked, (x) => x.ended);
  assert.deepEqual(how(c), ['shop review', 'lamp review'], JSON.stringify(c, null, 1));
  assert.equal(c.may.release, false, 'not before a person has seen every part');
  assert.equal((await w.on(linked, 'release')).status, 409);
  assert.equal(w.seen.length, 2);
  assert.doesNotMatch(w.seen[0], /shop says its version/);
  assert.match(w.seen[1], /Already done in the others:[\s\S]*shop says its version, 2/);

  await w.approve(linked, approver.cookie);
  const alone = await w.post('/api/deploy/promote', {}, approver.cookie);
  assert.match(JSON.stringify(alone.body), /goes out in all its projects together/);
  assert.doesNotMatch(w.onMain('shop'), /version/);
});

test('one that cannot go out brings back the ones that did', async () => {
  const lock = path.join(w.folder('lamp'), '.git', 'index.lock');
  fs.writeFileSync(lock, ''); // git refuses to change this checkout, and says so only when it tries
  await w.on(linked, 'release');
  let c = await w.until(linked, (x) => x.status !== 'releasing');
  assert.equal(c.status, 'open');
  assert.match(c.reason, /^lamp: /);
  assert.doesNotMatch(c.reason, /could not be taken back/);
  assert.doesNotMatch(w.onMain('shop'), /version/);
  assert.match(w.git('shop', 'log', '-1', '--format=%s', 'main'), /^Revert/, 'the history says what happened');
  assert.deepEqual(how(c), ['shop landed', 'lamp landed']);

  fs.rmSync(lock);
  await w.on(linked, 'release');
  c = await w.until(linked, (x) => x.status !== 'releasing');
  assert.deepEqual([c.status, c.reason, ...how(c)], ['released', null, 'shop released', 'lamp released'], `${c.reason}\n${w.server.said()}`);
  for (const n of ['shop', 'lamp']) assert.match(w.onMain(n), /version = 2/);
});

test('all of it can be undone, on the main branch too', async () => {
  assert.equal((await w.on(linked, 'undo')).status, 200);
  const c = await w.until(linked, (x) => x.status !== 'undoing');
  assert.deepEqual([c.status, c.reason, ...how(c)], ['undone', null, 'shop undone', 'lamp undone']);
  for (const n of ['shop', 'lamp']) assert.doesNotMatch(w.onMain(n), /version/);
});

test('who may not work in a project does not do it with a campaign, nor sees what is closed to them', async () => {
  const { cookie } = await w.person('viewer@example.test', 'viewer');
  assert.equal((await w.post('/api/projects/campaigns', { title: 'Something else', parts: w.parts('lamp') }, cookie)).status, 403);
  const before = await w.campaign(linked, cookie);
  assert.deepEqual([before.parts.length, before.hidden, Object.values(before.may).some(Boolean)], [2, 0, false]);
  assert.equal((await w.on(linked, 'undo', {}, cookie)).status, 409);
  await w.ask(`/api/projects/${w.ids.lamp}/closed`, { method: 'PUT', body: { closed: true } });
  const now = await w.campaign(linked, cookie);
  assert.deepEqual([now.parts.map((p) => p.name), now.hidden], [['shop'], 1]);
  assert.equal((await w.ask(`/api/projects/campaigns/${linked}/parts/${before.parts[1].id}`, { cookie })).status, 404);
});

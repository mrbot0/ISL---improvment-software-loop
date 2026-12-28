import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { how, severalProjects } from './helpers/severalProjects.js';
import { tempDir } from './tempDir.js';

/** The same work in three projects, with a real server and real repositories, and room for one more project at a time. */
let w;
let approver;
before(async () => {
  w = await severalProjects(tempDir('campaigns'), ['shop', 'lamp', 'desk']);
  approver = await w.person('approver@example.test', 'admin');
});
after(() => w?.stop());

let id;
test('each project does its part when there is room, and the team that came for it goes home', async () => {
  id = await w.start({ title: 'Say the version', description: 'Say VERSION 1', parts: w.parts('shop', 'lamp', 'desk') });
  const c = await w.until(id, (x) => x.ended);
  assert.deepEqual(how(c), ['shop review', 'lamp review', 'desk review'], JSON.stringify(c, null, 1));
  for (const n of ['shop', 'lamp', 'desk']) {
    assert.match(w.git(n, 'show', `agents/auto-improve:src/${n}.js`), /version = 1/);
    assert.doesNotMatch(w.onMain(n), /version/, 'nothing is released by itself');
  }
  for (let i = 0; i < 40 && (await w.ask('/api/projects')).body.teams.length; i++) await new Promise((r) => { setTimeout(r, 500); });
  assert.deepEqual((await w.ask('/api/projects')).body.teams, []);
});

test('a part is read and decided from the campaign, also where the project is closed, and not by who asked for it', async () => {
  const lamp = (await w.campaign(id)).parts[1];
  const read = await w.ask(`/api/projects/campaigns/${id}/parts/${lamp.id}`);
  assert.match(read.body.diff, /\+lamp\.version = 1/);
  assert.equal(read.body.review.status, 'pending');
  const own = await w.on(id, `parts/${lamp.id}/decide`, { verdict: 'approve' });
  assert.equal(own.status, 409, JSON.stringify(own.body));
  await w.approve(id, approver.cookie);
  assert.deepEqual(how(await w.campaign(id)), ['shop landed', 'lamp landed', 'desk landed']);
});

test('released where it is ready, each project on its own', async () => {
  assert.equal((await w.on(id, 'release')).status, 200);
  const c = await w.until(id, (x) => x.status !== 'releasing');
  assert.deepEqual([c.status, c.reason, ...how(c)], ['released', null, 'shop released', 'lamp released', 'desk released']);
  for (const n of ['shop', 'lamp', 'desk']) assert.match(w.onMain(n), /version = 1/);
});

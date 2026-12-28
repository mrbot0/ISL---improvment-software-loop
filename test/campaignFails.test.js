import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { how, severalProjects } from './helpers/severalProjects.js';
import { tempDir } from './tempDir.js';

/** When a part of a campaign does not succeed, or a person refuses it. */
let w;
before(async () => { w = await severalProjects(tempDir('campaign-fails'), ['shop', 'lamp']); });
after(() => w?.stop());

test('what fails is said, what comes after it does not start, and it can be tried again', async () => {
  w.spoil = 'shop';
  const n = await w.start({ title: 'The third version', description: 'Say VERSION 3', inTurn: true, parts: w.parts('shop', 'lamp') });
  const c = await w.until(n, (x) => x.ended);
  assert.deepEqual(how(c), ['shop failed', 'lamp stopped']);
  assert.ok(c.parts[0].reason);
  assert.match(c.parts[1].reason, /It comes after shop, which failed/);
  w.spoil = null;
  assert.equal((await w.on(n, 'again')).status, 200);
  assert.equal((await w.on(n, 'stop')).body.status, 'stopped');
  assert.equal((await w.on(n, 'again')).status, 409, 'a campaign that was stopped does not begin again');
});

test('while the plan is being thought, the part is at work, and is not taken for the run of somebody else', async () => {
  let goOn;
  w.hold = new Promise((r) => { goOn = r; });
  const n = await w.start({ title: 'The slow version', description: 'Say VERSION 5', parts: w.parts('lamp') });
  await w.until(n, (x) => x.parts[0].status === 'working');
  await w.on(n, 'pause'); await w.on(n, 'resume'); // it looks at everything again
  await new Promise((r) => { setTimeout(r, 1500); });
  const [part] = (await w.campaign(n)).parts;
  assert.deepEqual([part.status, part.reason, part.tries], ['working', null, 1]);
  goOn();
  assert.deepEqual(how(await w.until(n, (x) => x.ended)), ['lamp review']);
});

test('what a person refused is taken away and done again, knowing why', async () => {
  w.seen.length = 0;
  const n = await w.start({ title: 'The fourth version', description: 'Say VERSION 4', parts: w.parts('shop') });
  const [part] = (await w.until(n, (x) => x.ended)).parts;
  const { cookie } = await w.person('other@example.test', 'admin');
  assert.equal((await w.on(n, `parts/${part.id}/decide`, { verdict: 'reject', note: 'Say it in one line.' }, cookie)).body.status, 'rejected');
  assert.deepEqual(how(await w.campaign(n)), ['shop rejected']);
  assert.equal((await w.on(n, 'release')).status, 409);
  assert.equal((await w.on(n, 'again')).status, 200);
  const c = await w.until(n, (x) => x.ended && x.parts[0].status !== 'rejected');
  assert.deepEqual(how(c), ['shop review']);
  assert.match(w.seen.at(-1), /a person refused it: Say it in one line/);
  assert.equal(w.git('shop', 'log', '--format=%s', 'agents/auto-improve').split('\n').filter((s) => /^Revert/.test(s)).length, 1);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { by, colleague, ok, on, start, tip, w, WORK } from './helpers/onlineRequest.js';

const { controller } = await import('../src/core/controller.js');
const { db } = await import('../src/db.js');
const { decideReview, enqueueReview } = await import('../src/core/reviewQueue.js');
const { listDeployments } = await import('../src/deploy/dora.js');
const K = await import('../src/deploy/requestKeeper.js');

/** The pull request opened and merged by ISL, asked for or by itself. */
const { git } = w;

test('a merge is a release: the reasons first, then the button, then here', async () => {
  const { sha } = await start();
  on.pr.checks = [{ name: 'tests', status: 'completed', conclusion: 'failure', html_url: 'https://gh.example/c' }];
  assert.match((await K.mergeRequest({ by })).why, /some checks failed: tests/);
  on.pr.checks = [...Array(70)].map((_, i) => ({ name: `ok${i}`, status: 'completed', conclusion: 'success' })).concat({ name: 'last', status: 'completed', conclusion: 'failure' });
  assert.match((await K.mergeRequest({ by })).why, /some checks failed: last/);
  on.pr.checks = [{ name: 'tests', status: 'completed', conclusion: 'success' }];
  on.pr.refuses = true;
  assert.match((await K.mergeRequest({ by })).why, /GitHub did not merge it/);
  on.pr.refuses = false;
  const got = ok(await K.mergeRequest({ by }));
  assert.equal(got.merged, 7);
  assert.equal(tip('main'), tip('refs/heads/main', on.there));
  git(['merge-base', '--is-ancestor', sha, 'main']);
  const [d] = listDeployments(1);
  assert.ok(tip('main').startsWith(d.toSha ?? d.to));
  assert.equal(tip(WORK), tip('main'), 'the agents go on from there');
  assert.deepEqual([K.requestNow().request, K.waitsToArrive()], [null, false]);
});

test('by itself it does only what it was allowed to, and never what the rules leave to a person', async () => {
  const { t } = await start();
  colleague({ 'new.js': 'export const n = 1;\n' });
  const before = tip(WORK);
  await K.keepRequest();
  assert.equal(tip(WORK), before, 'it was only allowed to look');
  assert.throws(() => K.setKeep('everything', by), /Choose what ISL does/);
  K.setKeep('bring', by);
  ok(await K.keepRequest());
  assert.notEqual(tip(WORK), before);
  on.pr.checksAt(tip(WORK));
  on.pr.checks = [{ name: 'tests', status: 'completed', conclusion: 'success' }];
  K.setKeep('merge', by);
  await K.keepRequest();
  assert.equal(on.pr.merged, undefined, 'nobody has judged how risky the change of the run is');
  assert.equal(t.keep, 'look');
});

test('the request is opened with what it holds, and a run in progress is not disturbed', async () => {
  await start({ open: false });
  const got = ok(await K.openRequest({ by }));
  assert.equal(got.number, 7);
  assert.match(on.pr.title, /^\[ISL\] cart\.js/);
  assert.match(on.pr.body, /1 commit\(s\)/);
  assert.equal(tip(`refs/heads/${WORK}`, on.there), tip(WORK));
  controller.running = true;
  try { await assert.rejects(K.bringIn({ by, mayRelease: true }), /a run is in progress/); } finally { controller.running = false; }
});

test('what somebody approved is merged by itself, unless the company wants a person', async () => {
  const { sha } = await start();
  on.pr.checks = [{ name: 'tests', status: 'completed', conclusion: 'success' }];
  const run = db.prepare('SELECT id FROM iterations WHERE commit_sha = ?').get(sha).id;
  const made = enqueueReview({ iterationId: run, agent: 'implementer', title: 'Cart', commitSha: sha, filesChanged: 1, files: ['cart.js'], toSee: 'to be seen' });
  K.setKeep('merge', by);
  await K.keepRequest();
  assert.equal(on.pr.merged, undefined, 'nobody has seen it yet');
  decideReview(made.id ?? made, 'approve', 'bob@example.test');
  ok(await K.keepRequest());
  assert.equal(on.pr.merged, true);
  assert.equal(tip('main'), on.pr.as);
});

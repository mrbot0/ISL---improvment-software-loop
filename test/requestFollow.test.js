import { test } from 'node:test';
import assert from 'node:assert/strict';
import { by, colleague, mergeThere, ok, on, read, start, tip, w, WORK } from './helpers/onlineRequest.js';

const { db } = await import('../src/db.js');
const { addFeature } = await import('../src/db_iteration.js');
const { decideReview, enqueueReview } = await import('../src/core/reviewQueue.js');
const { listDeployments } = await import('../src/deploy/dora.js');
const K = await import('../src/deploy/requestKeeper.js');

/** What was merged there arrives here, also when a person did it on the site and many commits became one. */
const { git, doneOnBranch } = w;

test('a person merged it there as one commit: the runs stay tied to it, and what is newer goes on top', async () => {
  const { sha } = await start();
  await K.lookAtRequest();
  mergeThere('squash');
  const newer = doneOnBranch(addFeature({ title: 'After' }), 'after.js');
  assert.equal(K.waitsToArrive(), false);
  await K.lookAtRequest();
  assert.equal(K.waitsToArrive(), true);
  const got = ok(await K.bringIn({ by, mayRelease: true }));
  assert.equal(tip('main'), on.pr.as);
  assert.equal(read(WORK, 'after.js').length > 0, true);
  assert.equal(git(['rev-list', '--count', `main..${WORK}`]), '1');
  assert.match(got.aside, /^isl-parked\//);
  git(['merge-base', '--is-ancestor', newer, got.aside]);
  const kept = db.prepare('SELECT sha, iteration_id FROM deployment_commits').all();
  const run = db.prepare('SELECT id FROM iterations WHERE commit_sha = ?').get(sha)?.id;
  assert.ok(kept.some((c) => c.sha === on.pr.as && c.iteration_id === run), JSON.stringify(kept));
});

test('what a person rejected does not arrive hidden in one commit, and a role that may not release takes nothing', async () => {
  const { sha } = await start();
  await K.lookAtRequest();
  const run = db.prepare('SELECT id FROM iterations WHERE commit_sha = ?').get(sha).id;
  const made = enqueueReview({ iterationId: run, agent: 'implementer', title: 'Cart', commitSha: sha, filesChanged: 1, files: ['cart.js'], toSee: 'to be seen' });
  decideReview(made.id, 'reject', 'bob@example.test');
  mergeThere('squash');
  // The agents start again from the main branch: what was merged is not on their branch any more.
  git(['branch', '-f', WORK, 'main']);
  const before = tip('main');
  assert.match((await K.bringIn({ by, mayRelease: false })).why, /your role in this project does not allow it/);
  assert.match((await K.bringIn({ by, mayRelease: true })).why, /^it was merged there, and not here: /);
  assert.equal(tip('main'), before);
});

test('merged there before ISL ever saw it: it is a release all the same, for who may make one', async () => {
  const { sha } = await start();
  mergeThere();
  const held = ok(await K.bringIn({ by, mayRelease: false }));
  assert.match(held.note, /takes the right to release/);
  assert.equal(listDeployments(5).length, 0);
  assert.deepEqual([tip('main') === on.pr.as, K.requestNow().late], [false, true]);
  const got = ok(await K.bringIn({ by, mayRelease: true }));
  assert.deepEqual([got.note, got.nothing, tip('main'), K.requestNow().late], [null, false, on.pr.as, false]);
  assert.equal(listDeployments(5).length, 1);
  git(['merge-base', '--is-ancestor', sha, 'main']);
});

test('one commit that says nothing of the agents, merged before ISL saw the request, is judged too', async () => {
  const { sha } = await start();
  const run = db.prepare('SELECT id FROM iterations WHERE commit_sha = ?').get(sha).id;
  const made = enqueueReview({ iterationId: run, agent: 'implementer', title: 'Cart', commitSha: sha, filesChanged: 1, files: ['cart.js'], toSee: 'to be seen' });
  decideReview(made.id, 'reject', 'bob@example.test');
  mergeThere('squash');
  const before = tip('main');
  assert.match(ok(await K.bringIn({ by })).note, /takes the right to release/, 'nobody said they may: they may not');
  assert.match(ok(await K.bringIn({ by, mayRelease: true })).note, /^it changes files the agents changed too, and their work cannot go out: /);
  assert.equal(tip('main'), before);
  // The agents started again from the main branch: what was sent is what is judged.
  git(['branch', '-f', WORK, 'main']);
  for (let i = 0; i < 3; i++) assert.match((await K.bringIn({ by, mayRelease: true })).note, /^it changes files the agents changed too/, `asking again (${i}) does not make it go`);
  assert.equal(tip('main'), before);
  // A person takes it by hand, and says so: from then on it is not in the way of anything.
  git(['merge', '-q', '--ff-only', 'refs/isl/there/main']);
  ok(await K.bringIn({ by, mayRelease: true }));
  colleague({ 'cart.js': 'export const changed = 1;\n' });
  assert.equal(ok(await K.bringIn({ by, mayRelease: true })).note, null);
});

test('with nobody asking, what a person merged there arrives only when it could have gone out alone', async () => {
  await start();
  K.setKeep('bring', by);
  await K.lookAtRequest();
  mergeThere();
  assert.match((await K.keepRequest()).why, /^it was merged there, and not here: [0-9a-f]{8}: nobody has judged how risky it is/);
  ok(await K.bringIn({ by, mayRelease: true }));
  assert.equal(tip('main'), on.pr.as, 'somebody who may asked for it');
});

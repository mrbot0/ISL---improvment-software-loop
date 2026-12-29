import { test } from 'node:test';
import assert from 'node:assert/strict';
import { by, mergeThere, ok, on, read, start, tip, w, WORK } from './helpers/onlineRequest.js';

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
  const got = ok(await K.bringIn({ by }));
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
  assert.match((await K.bringIn({ by })).why, /^it was merged there, and not here: /);
  assert.equal(tip('main'), before);
});

test('merged there before ISL ever saw it: it is a release all the same, for who may make one', async () => {
  const { sha } = await start();
  mergeThere();
  const held = ok(await K.bringIn({ by, mayRelease: false }));
  assert.match(held.note, /your role does not allow a release/);
  assert.equal(listDeployments(5).length, 0);
  assert.deepEqual([tip('main') === on.pr.as, K.requestNow().late], [false, true]);
  const got = ok(await K.bringIn({ by }));
  assert.deepEqual([got.note, got.nothing, tip('main'), K.requestNow().late], [null, false, on.pr.as, false]);
  assert.equal(listDeployments(5).length, 1);
  git(['merge-base', '--is-ancestor', sha, 'main']);
});

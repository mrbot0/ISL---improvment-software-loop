import { test } from 'node:test';
import assert from 'node:assert/strict';
import { by, colleague, model, ok, on, read, start, tip, w, WORK } from './helpers/onlineRequest.js';

const { db } = await import('../src/db.js');
const { listDeployments } = await import('../src/deploy/dora.js');
const K = await import('../src/deploy/requestKeeper.js');

/** What is seen of the pull request, and the main branch there joined to the work of the agents. */
const { git } = w;

test('a look says what is new there, who changes the same lines and what the request waits for, and moves nothing', async () => {
  await start({ base: { 'shared.js': 'export const one = 1;\n', 'package.json': '{ "name": "s", "dependencies": { "left": "1.0.0" } }\n' }, file: 'shared.js', text: 'export const one = 2;\n' });
  colleague({ 'shared.js': 'export const one = 3;\n' }, { branch: 'theirs', message: 'three' });
  colleague({ 'far.js': 'export const far = 1;\n' }, { branch: 'far' });
  colleague({ 'new.js': 'export const n = 1;\n' });
  on.pr.others = [{ number: 3, branch: 'theirs', title: 'Three' }, { number: 4, branch: 'far', title: 'Far' }];
  on.pr.body = 'Depends on #4';
  const before = [tip('main'), tip(WORK)];
  const seen = await K.lookAtRequest();
  assert.deepEqual([seen.request.number, seen.ahead, seen.behind, seen.clash], [7, 1, 1, []]);
  assert.deepEqual(seen.others.map((o) => [o.number, o.files, o.clash, o.before]), [[3, ['shared.js'], ['shared.js'], true]]);
  assert.deepEqual(seen.waitsFor.map((o) => o.number), [4]);
  assert.match(seen.against.join(' | '), /something new.*number 4, which is still open/);
  assert.deepEqual([tip('main'), tip(WORK)], before);
  await assert.rejects(K.mergeRequest({ by }).then((r) => { assert.equal(r.ok, false); throw new Error(r.why); }), /bring it in first/);
});

test('what is new there is joined to the work of the agents and sent, and the main branch here follows', async () => {
  const { sha } = await start();
  const theirs = colleague({ 'new.js': 'export const n = 1;\n' });
  const got = ok(await K.bringIn({ by, mayRelease: true }));
  assert.deepEqual([got.brought, got.note, got.sent], [1, null, true]);
  assert.equal(tip('main'), theirs);
  git(['merge-base', '--is-ancestor', sha, WORK]); git(['merge-base', '--is-ancestor', theirs, WORK]);
  assert.equal(tip(`refs/heads/${WORK}`, on.there), tip(WORK));
  assert.equal(listDeployments(5).length, 0, 'what others merged is not a release of the agents');
  on.pr.checksAt(tip(WORK));
  assert.equal(ok(await K.bringIn({ by, mayRelease: true })).nothing, true);
});

test('lines changed on both sides: a rule where there is one, the agent where there is none, and then a person looks', async () => {
  await start({ base: { 'price.js': 'export const price = 1;\n' }, file: 'price.js', text: 'export const price = 1 + 2;\n' });
  colleague({ 'price.js': 'export const price = Math.round(1);\n' }, { message: 'prices are whole' });
  const before = tip(WORK);
  model.answer = () => JSON.stringify({ places: [{ n: 1, sure: false, why: 'two different prices', lines: '' }] });
  const no = await K.bringIn({ by, mayRelease: true });
  assert.equal(no.ok, false);
  assert.deepEqual(no.left.map((l) => l.file), ['price.js']);
  assert.equal(tip(WORK), before, 'nothing moved');
  assert.match(K.requestNeeds().why, /a person has to choose/);

  model.answer = () => JSON.stringify({ places: [{ n: 1, sure: true, why: 'the whole of the sum', lines: 'export const price = Math.round(1 + 2);\n' }] });
  const yes = ok(await K.bringIn({ by, mayRelease: true }));
  assert.equal(read(WORK, 'price.js'), 'export const price = Math.round(1 + 2);');
  assert.equal(yes.solved[0].by, 'model');
  assert.match(JSON.stringify(model.requests.at(-1).messages), /prices are whole/, 'the agent reads why each side did it');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM review_queue WHERE commit_sha = ?').get(tip(WORK)).n, 1);
  assert.equal(K.requestNow().last.byModel, true);
});


test('two halves that work alone and not together: nothing moves, and it is said', async () => {
  await start({
    base: { 'package.json': '{ "name": "s", "scripts": { "test": "node --test" } }\n', 'one.test.js': "require('node:test')('only one', () => { if (require('node:fs').readdirSync('.').filter((f) => f.startsWith('x')).length > 1) throw new Error('two'); });\n" },
    file: 'x1.js', text: '1;\n',
  });
  colleague({ 'x2.js': '2;\n' });
  const before = [tip(WORK), tip('main')];
  const got = await K.bringIn({ by, mayRelease: true });
  assert.match(got.why, /^together they do not work: 1 suite\(s\) fail/);
  assert.deepEqual([tip(WORK), tip('main')], before);
  assert.equal(git(['worktree', 'list']).split('\n').length, 1, 'the copy is gone');
  assert.match(K.requestNeeds().why, /together they do not work/);
});

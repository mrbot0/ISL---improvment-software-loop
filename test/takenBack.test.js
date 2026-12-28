import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { outside } from './outsideServer.js';
import '../src/core/reviewQueue.js';
import { db } from '../src/db.js';
import { rejectedComesBack, saysItUndoes, stillIn, undoesOthers, undoneAmong } from '../src/iteration/takenBack.js';

/** Which commit undoes which: read from messages that anybody can write, and from the lines where it matters. */
const { git, commit, repo } = outside('taken-back');
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const c = (sha, message) => ({ sha, message });

test('an undoing is recognised however it was written', () => {
  const git1 = saysItUndoes(`Revert "the cart"\n\nThis reverts commit ${A}.`);
  assert.deepEqual(git1, { shas: [A], titles: ['the cart'], vague: false });
  assert.deepEqual(saysItUndoes(`Tidy\n\n* Revert "x" (#4)\n  > This reverts commits ${A}, bbbbbbb and CCCCCCCC`), { shas: [A, 'bbbbbbb', 'cccccccc'], titles: ['x'], vague: false });
  assert.deepEqual(saysItUndoes('revert(cart)!: the total').titles, ['the total']);
  assert.equal(saysItUndoes('Merge\n\nReverts acme/shop#11').vague, true);
  assert.deepEqual(saysItUndoes('Add a button\n\nRevert to the old one from the settings.'), { shas: [], titles: [], vague: false }, 'a sentence about reverting is not one');
});

test('a commit that undoes an undoing brings the change back, and one that is not clear settles nothing', () => {
  const one = c(A, 'the cart');
  const two = c(B, `Revert "the cart"\n\nThis reverts commit ${A}.`);
  assert.deepEqual([...undoneAmong([two, one])], [A]);
  for (const third of [`This reverts commit ${B.slice(0, 8)}.`, 'Revert "Revert "the cart"" (#9)']) assert.deepEqual([...undoneAmong([c(C, third), two, one])], [B], third);
  for (const third of ['Reverts acme/shop#11', 'Revert "something nobody has seen"']) assert.equal(undoneAmong([c(C, third), two, one]).size, 0, third);
  assert.equal(undoneAmong([c(C, 'This reverts commit aaaaaaa'), c(`aaaaaaa1${'0'.repeat(32)}`, 'x'), one]).size, 0, 'a short name that fits two of them');
  assert.deepEqual([...undoneAmong([c(C, `This reverts commit ${'d'.repeat(40)}`), two, one])], [A], 'it is about something older');

  assert.equal(undoesOthers([two, one]), false);
  assert.equal(undoesOthers([two]), true);
  assert.equal(undoesOthers([c(C, 'Revert "the cart" (#3)'), one]), false);
});

test('the lines say it even where the message does not', async () => {
  const start = git(['rev-parse', 'HEAD']);
  const rejected = commit('pay.js', 'export const price = 3;\nexport const fee = 12;\n}\n', 'a fee nobody wanted');
  const removed = commit('pay.js', 'export const cost = 3;\n}\n', 'Tidy up');
  const other = commit('other.js', 'export const other = 1;\n');
  assert.equal(stillIn(rejected, rejected, start), true);
  assert.equal(stillIn(rejected, removed, start), false, 'a bracket is in every file');
  assert.equal(stillIn('f'.repeat(40), removed, start), true, 'not knowing is not a yes');

  assert.equal(await rejectedComesBack({ from: rejected, to: removed }), null, 'nobody rejected it');
  db.prepare("INSERT INTO review_queue (iteration_id, title, commit_sha, risk, decision, status, created_at) VALUES (1, 'a fee', ?, 'low', 'review', 'rejected', 1), (2, 'gone', ?, 'low', 'review', 'rejected', 1)").run(rejected, 'e'.repeat(40));
  assert.equal(await rejectedComesBack({ from: rejected, to: removed }), 'a fee');
  assert.equal(await rejectedComesBack({ from: removed, to: other }), null);
  assert.equal(await rejectedComesBack({ from: rejected, to: 'f'.repeat(40) }).catch(() => 'not known'), 'not known');
  assert.equal(await rejectedComesBack({ from: rejected, to: removed, except: [rejected] }), null, 'it goes back with the rest');
});

test('what a rejected change took away counts, and so does a file with no lines to compare', async () => {
  const REJECTED = "INSERT INTO review_queue (iteration_id, title, commit_sha, risk, decision, status, created_at) VALUES (3, ?, ?, 'low', 'review', 'rejected', 1)";
  const guarded = commit('door.js', 'if (!allowed(user)) return refuse();\nopen();\n');
  const without = commit('door.js', 'open();\n', 'no check at the door');
  const back = commit('door.js', 'if (!allowed(user)) return refuse();\nopen();\n', 'Tidy up');
  assert.equal(stillIn(without, without, guarded), true, 'the check is still missing');
  assert.equal(stillIn(without, back, guarded), false);
  db.prepare(REJECTED).run('no check at the door', without);
  assert.equal(await rejectedComesBack({ from: without, to: back }), 'no check at the door');

  const before = git(['rev-parse', 'HEAD']);
  const picture = commit('logo.png', 'PNG\u0000\u0001', 'a picture');
  const other = commit('logo.png', 'PNG\u0000\u0002', 'another');
  assert.equal(stillIn(picture, other, before), true, 'nobody can tell from its lines');
  const words = commit('logo.png', 'a text now, with a line\n', 'no picture');
  assert.equal(stillIn(words, other, before), true, 'nor from the lines of what goes out');

  const run = (file, message) => { git(['update-index', '--chmod=+x', file]); git(['commit', '-q', '-m', message]); return git(['rev-parse', 'HEAD']); };
  commit('run.sh', 'echo one of them\n');
  const plain = commit('run.sh', 'echo another one\n');
  fs.writeFileSync(path.join(repo, 'run.sh'), 'echo another one\necho and a third\n'); git(['add', 'run.sh']);
  const open = run('run.sh', 'anybody can run it');
  fs.writeFileSync(path.join(repo, 'run.sh'), 'echo another one\necho something else\n'); git(['add', 'run.sh']);
  const later = run('run.sh', 'the line is gone, the permission is not');
  assert.equal(stillIn(open, later, plain), true);
  db.prepare(REJECTED).run('a picture', picture);
  assert.equal(await rejectedComesBack({ from: picture, to: other }), 'a picture');
});

test('every rejected change is looked at, not only the latest', async () => {
  const old = commit('old.js', 'export const old = true;\n');
  const gone = commit('old.js', '\n', 'Tidy up');
  db.exec('DELETE FROM review_queue');
  const put = db.prepare("INSERT INTO review_queue (iteration_id, title, commit_sha, risk, decision, status, created_at) VALUES (4, ?, ?, 'low', 'review', 'rejected', 1)");
  put.run('the first of all', old);
  for (let i = 0; i < 250; i++) put.run('x', i.toString(16).padStart(40, '0'));
  assert.equal(await rejectedComesBack({ from: old, to: gone }), 'the first of all');
});

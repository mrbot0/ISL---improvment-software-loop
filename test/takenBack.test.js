import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { outside } from './outsideServer.js';
import '../src/core/reviewQueue.js';
import { db } from '../src/db.js';
import { isUndone, rejectedComesBack, saysItUndoes, undoesOthers } from '../src/iteration/takenBack.js';

/** What was taken back: read from what git holds, because anybody can write a message. */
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

test('a release that undoes something older is told from one that undoes its own', () => {
  const one = c(A, 'the cart');
  const two = c(B, `Revert "the cart"\n\nThis reverts commit ${A}.`);
  assert.equal(undoesOthers([two, one]), false);
  assert.equal(undoesOthers([two]), true);
  assert.equal(undoesOthers([c(C, 'Revert "the cart" (#3)'), one]), false);
  assert.equal(undoesOthers([c(C, 'Reverts acme/shop#11'), one]), true, 'it does not say what');
});

const undo = (sha) => { git(['revert', '--no-edit', sha]); return git(['rev-parse', 'HEAD']); };
const reject = (title, sha) => db.prepare("INSERT INTO review_queue (iteration_id, title, commit_sha, risk, decision, status, created_at) VALUES (1, ?, ?, 'low', 'review', 'rejected', 1)").run(title, sha);

test('undone is only what a later commit took away exactly, and nothing did again', () => {
  const start = commit('pay.js', 'export const price = 3;\nexport const name = 1;\nexport const last = 9;\n');
  const fee = commit('pay.js', 'export const price = 3;\nexport const fee = 12;\nexport const name = 1;\nexport const last = 9;\n', 'a fee');
  assert.equal(isUndone(fee, fee), false);
  assert.equal(isUndone(fee, commit('pay.js', 'export const price = 3;\nexport const FEE = 12;\nexport const name = 1;\nexport const last = 9;\n', `This reverts commit ${fee}.`)), false, 'saying so is not doing it');
  git(['reset', '-q', '--hard', fee]);
  commit('pay.js', 'export const price = 3;\nexport const fee = 12;\nexport const name = 1;\nexport const last = 10;\n', 'something else in the same file');
  const gone = undo(fee);
  assert.equal(isUndone(fee, gone), true);
  assert.equal(isUndone(fee, commit('other.js', '1;\n')), true);
  assert.equal(isUndone(fee, undo(gone)), false, 'the undoing was undone');
  assert.equal(isUndone(fee, 'f'.repeat(40)), false, 'not knowing is not a yes');
  assert.equal(isUndone(start, git(['rev-parse', 'HEAD'])), false);
});

test('permissions, pictures and lines taken away count like the rest', () => {
  const guarded = commit('door.js', 'if (!allowed(user)) return refuse();\nopen();\n');
  const without = commit('door.js', 'open();\n', 'no check at the door');
  assert.equal(isUndone(without, commit('x.js', '1;\n')), false, 'the check is still missing');
  assert.equal(isUndone(without, commit('door.js', 'if (!allowed(user)) return refuse();\nopen();\n', 'Tidy up')), true);

  commit('logo.png', 'PNG\u0000\u0001');
  const picture = commit('logo.png', 'PNG\u0000\u0002', 'another picture');
  assert.equal(isUndone(picture, commit('logo.png', 'PNG\u0000\u0003')), false, 'gone, and not back to what it was: nobody can tell');
  git(['reset', '-q', '--hard', picture]);
  assert.equal(isUndone(picture, undo(picture)), true);

  const run = (text, mode) => { fs.writeFileSync(path.join(repo, 'run.sh'), text); git(['add', 'run.sh']); git(['update-index', `--chmod=${mode}`, 'run.sh']); git(['commit', '-q', '-m', 'run']); return git(['rev-parse', 'HEAD']); };
  commit('run.sh', 'echo one\n');
  const open = run('echo one\necho and a second\n', '+x');
  assert.equal(isUndone(open, run('echo one\n', '+x')), false, 'the line is gone, the permission is not');
  assert.equal(isUndone(open, run('echo one\n', '-x')), false, 'in two steps nobody can tell');
  git(['reset', '-q', '--hard', open]);
  assert.equal(isUndone(open, run('echo one\n', '-x')), true);
  assert.ok(guarded);
});

test('what a file holds cannot pass for a commit that undoes another', () => {
  commit('keys.js', 'a;\n');
  const bad = commit('keys.js', 'a;\nexport const open = true;\n', 'an open door');
  const [was, is] = [`${bad}^`, bad].map((x) => git(['rev-parse', `${x}:keys.js`]));
  const forged = `\x1e${'9'.repeat(40)}\r:100644 100644 ${is} ${was} M\tkeys.js\r\u2028\x1e${'8'.repeat(40)}\u2028:100644 100644 ${is} ${was} M\tkeys.js\n`;
  assert.equal(isUndone(bad, commit('keys.js', `a;\nexport const open = true;\n${forged}`)), false);
});

test('a rejected change that was out is not put out again by going back', async () => {
  db.exec('DELETE FROM review_queue');
  const rejected = commit('fee.js', 'export const fee = 12;\n', 'a fee nobody wanted');
  const removed = commit('fee.js', 'export const cost = 3;\n', 'Tidy up');
  const other = commit('beside.js', 'export const other = 1;\n');
  assert.equal(await rejectedComesBack({ from: rejected, to: removed }), null, 'nobody rejected it');
  reject('a fee', rejected);
  reject('gone', 'e'.repeat(40));
  assert.equal(await rejectedComesBack({ from: rejected, to: removed }), 'a fee');
  assert.equal(await rejectedComesBack({ from: removed, to: other }), null, 'its file is not touched');
  assert.equal(await rejectedComesBack({ from: rejected, to: 'f'.repeat(40) }).catch(() => 'not known'), 'not known');
  assert.equal(await rejectedComesBack({ from: rejected, to: removed, except: [rejected] }), null, 'it goes back with the rest');

  const again = commit('fee.js', 'export const fee = 99;\n', 'another');
  reject('another', again);
  const clean = undo(again);
  assert.equal(await rejectedComesBack({ from: clean, to: commit('fee.js', 'export const cost = 4;\n') }), 'a fee', 'the first one was never undone exactly');
  db.prepare("DELETE FROM review_queue WHERE title = 'a fee'").run();
  assert.equal(await rejectedComesBack({ from: clean, to: git(['rev-parse', 'HEAD']) }), null, 'undone before that release already');

  // Carried to the main branch under another name.
  git(['checkout', '-q', '-b', 'aside']);
  const aside = commit('carried.js', 'export const carried = 1;\n', 'carried');
  git(['checkout', '-q', 'main']);
  commit('beside.js', 'export const other = 2;\n');
  git(['cherry-pick', aside]);
  const from = git(['rev-parse', 'HEAD']);
  assert.notEqual(from, aside);
  reject('carried', aside);
  assert.equal(await rejectedComesBack({ from, to: commit('carried.js', '\n', 'Tidy up') }), 'carried');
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

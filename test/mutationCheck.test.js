import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { breakLine, mutationCheck, mutationVeto } from '../src/iteration/mutationCheck.js';
import { tempDir } from './tempDir.js';

const SOURCE = 'export function late(days) {\n  return days > 30;\n}\nexport function free(age) {\n  return age < 6 || age > 65;\n}\n';
let root;
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
function change() {
  root = tempDir('mutation');
  git('init', '-q');
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"x","type":"module","scripts":{"test":"node --test"}}');
  git('add', '-A'); git('commit', '-qm', 'first');
  fs.writeFileSync(path.join(root, 'fees.js'), SOURCE);
  git('add', '-A');
  return git('diff', '--cached');
}
const green = [{ project: '.', ok: true, ms: 100 }];
const run = (answer) => { const seen = []; return { seen, run: async (dir) => { const text = fs.readFileSync(path.join(dir, 'fees.js'), 'utf8'); seen.push(text); return { exitCode: answer(text), output: '' }; } }; };

test('a line is broken where the code is, never in a text or a comment', () => {
  assert.equal(breakLine('a.js', '  if (a === b) go();').text, '  if (a !== b) go();');
  assert.equal(breakLine('a.js', '  const s = "a === b"; // a === b'), null);
  assert.equal(breakLine('a.js', "import { a } from 'b';"), null);
  assert.equal(breakLine('a.py', '    if a and b:').text, '    if a or b:');
  assert.equal(breakLine('a.js', 'const f = (x) => x;'), null, 'an arrow is not a comparison');
  assert.equal(breakLine('a.ts', '  const n: Map<string, number> = go();'), null);
  assert.equal(breakLine('a.ts', '  return first + last;'), null, 'it may join two texts, and would not compile');
});

test('tests that notice nothing are found out, and the file is left as it was', async () => {
  const diff = change();
  const blind = run(() => 0);
  const r = await mutationCheck({ root, diff, changed: ['fees.js'], results: green, run: blind.run });
  assert.deepEqual([r.checked, r.noticed, r.tried > 1], [true, 0, true]);
  assert.equal(r.missed.length, r.tried);
  assert.ok(mutationVeto(r));
  assert.ok(blind.seen.every((t) => t !== SOURCE), 'the code really was broken each time');
  assert.equal(fs.readFileSync(path.join(root, 'fees.js'), 'utf8'), SOURCE);
});

test('tests that notice are left alone', async () => {
  const diff = change();
  const r = await mutationCheck({ root, diff, changed: ['fees.js'], results: green, run: run((t) => (t.includes('days <= 30') ? 1 : 0)).run });
  assert.equal(r.noticed, 1);
  assert.equal(mutationVeto(r), false);
});

test('what was not tried is said, and does not count as a pass or a fail', async () => {
  const diff = change();
  const why = async (o) => { const r = await mutationCheck({ root, diff, changed: ['fees.js'], results: green, run: run(() => 0).run, ...o }); assert.equal(r.checked, false); assert.equal(mutationVeto(r), false); return r.reason; };
  assert.match(await why({ results: [{ project: '.', ok: false }] }), /no suite passed/);
  assert.match(await why({ results: [{ project: '.', ok: true, ms: 90_000 }] }), /too slow/);
  assert.match(await why({ diff: '' }), /no line that can be broken/);
});

test('a run that blows up half way still puts the file back', async () => {
  const diff = change();
  await assert.rejects(mutationCheck({ root, diff, changed: ['fees.js'], results: green, run: async () => { throw new Error('disk full'); } }), /disk full/);
  assert.equal(fs.readFileSync(path.join(root, 'fees.js'), 'utf8'), SOURCE);
});

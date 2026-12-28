import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const { openProjectDb, closeProjectDb } = await import('../src/db.js');
const { classifyChange } = await import('../src/core/reviewQueue.js');
const { checkCopied, copiedInProject, copiedMode, copiedToDecide, piecesOf, setCopiedMode } = await import('../src/iteration/copiedCode.js');

/** Code that a library has too, and the marks a copy leaves. */
openProjectDb(path.join(tempDir('copied-db'), 'project.db'));
after(closeProjectDb);
const root = tempDir('copied');
const home = tempDir('copied-home');
const write = (rel, text) => { const at = path.join(root, rel); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text); };
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });

const BODY = (name) => `function ${name}(input, limit) {
  const seen = new Map();
  let total = 0;
  for (const item of input) {
    const key = String(item.name).toLowerCase().trim();
    if (!seen.has(key)) seen.set(key, { count: 0, weight: item.weight || 1 });
    const entry = seen.get(key);
    entry.count += 1;
    total += entry.weight * entry.count;
    if (total > limit) throw new RangeError('over the limit: ' + key);
  }
  return [...seen.entries()].sort((a, b) => b[1].count - a[1].count);
}
`;
write('package.json', JSON.stringify({ name: 'shop', dependencies: { tally: '1.0.0', freely: '2.0.0' } }));
write('package-lock.json', JSON.stringify({ name: 'shop', lockfileVersion: 3, packages: { '': { name: 'shop' }, 'node_modules/tally': { version: '1.0.0' }, 'node_modules/freely': { version: '2.0.0' } } }));
write('node_modules/tally/package.json', '{"name":"tally","version":"1.0.0","license":"GPL-3.0-only"}');
write('node_modules/tally/lib/rank.js', `'use strict';\n\n${BODY('rank')}\nmodule.exports = rank;\n`);
write('node_modules/freely/package.json', '{"name":"freely","version":"2.0.0","license":"MIT"}');
const FREE = BODY('rank').replace(/weight/g, 'price').replace(/entry/g, 'line').replace('RangeError', 'TypeError').replace("'over the limit: '", "'too much of '").replace(/seen/g, 'known').replace(/total/g, 'sum');
write('node_modules/freely/index.js', `${FREE}\nmodule.exports = rank;\n`);
write('.gitignore', 'node_modules\n');
write('src/old.js', '// Copyright 2019 Our Company\nexport const one = 1;\n');
git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'first');

/** The change that adds a file, or changes one. */
const changed = (files) => {
  for (const [rel, text] of Object.entries(files)) write(rel, text);
  git('add', '-A');
  const diff = git('diff', '--cached');
  git('reset', '-q', '--hard'); git('clean', '-qfd', 'src');
  return diff;
};
const look = (files) => checkCopied(changed(files), { sandbox: root, root, home });
/** The same words with other spaces, comments and line breaks. */
const disguised = (text) => text.replace(/\n {2}/g, '\n\n        ').replace('let total = 0;', 'let total = 0; // the sum so far').replace('/* */', '');

test('a function of a library is found with its licence, however it is laid out', async () => {
  const r = await look({ 'src/rank.js': `export const x = 1;\n\nexport ${disguised(BODY('rank'))}` });
  assert.deepEqual([r.checked, r.found.length, r.marks.length, r.packages], [true, 1, 0, 2]);
  const [f] = r.found;
  assert.deepEqual([f.file, f.from.name, f.from.version, f.from.licence, f.from.kind, f.from.file], ['src/rank.js', 'tally', '1.0.0', 'GPL-3.0-only', 'copyleft', 'lib/rank.js']);
  assert.ok(f.line >= 3 && f.line <= 5 && f.lastLine > f.line + 10, `lines ${f.line}-${f.lastLine}`);
  assert.match(r.serious, /^code of somebody else: src\/rank\.js \(tally, GPL-3\.0-only\)$/);
});

test('a licence that allows it is reported and stops nobody; code of our own is not somebody else\'s', async () => {
  const free = await look({ 'src/free.js': `export ${FREE}` });
  assert.deepEqual([free.found[0].from.name, free.found[0].from.kind, free.serious], ['freely', 'permissive', null]);
  const own = await look({ 'src/mine.js': "export function greet(name) {\n  return `hello ${name}`;\n}\n" });
  assert.deepEqual([own.checked, own.found, own.marks, own.serious], [true, [], [], null]);
});

test('code this change only moves was not copied now', async () => {
  write('src/there.js', BODY('rank')); git('add', '-A'); git('commit', '-qm', 'it was here before');
  const r = await look({ 'src/there.js': 'export const empty = true;\n', 'src/here.js': `export ${BODY('rank')}` });
  assert.deepEqual([r.checked, r.found], [true, []]);
  git('rm', '-q', 'src/there.js'); git('commit', '-qm', 'away');
});

test('the marks of a copy are read: a licence, a copyright, the address of an answer', async () => {
  const r = await look({ 'src/a.js': '// SPDX-License-Identifier: GPL-2.0-or-later\n// Copyright (c) 2014-2020 Jane Roe and others. All rights reserved.\n// from https://stackoverflow.com/a/12345/67\nexport const a = 1;\n' });
  assert.deepEqual(r.marks.map((m) => [m.line, m.what, m.text, m.kind]), [
    [1, 'licence', 'GPL-2.0-or-later', 'copyleft'], [2, 'copyright', 'Jane Roe and others', 'unknown'], [3, 'address', 'stackoverflow.com/a/12345', 'copyleft']]);
  assert.match(r.serious, /src\/a\.js \(GPL-2\.0-or-later/);
  // What the project already says of itself is not a copy, and neither is a list of licences in a document.
  const ours = await look({ 'src/b.js': '// Copyright 2026 Our Company\nexport const b = 1;\n', 'src/NOTICE.md': 'Copyright 2020 Somebody Else\n' });
  assert.deepEqual(ours.marks, []);
});

test('without the libraries it says so, and the marks are still read', async () => {
  const r = await checkCopied(changed({ 'src/a.js': '// SPDX-License-Identifier: AGPL-3.0-only\n' }), { sandbox: root, root: path.join(root, 'nowhere'), home });
  assert.deepEqual([r.packages, r.marks.length], [0, 1]);
  assert.ok(r.serious);
});

test('only what is added is looked for, with the lines it has in the new file', () => {
  const { added, removed } = piecesOf('--- a/x.js\n+++ b/x.js\n@@ -4,3 +10,4 @@\n same\n-old\n+new\n+more\n same\n+last\n--- a/gone.js\n+++ /dev/null\n@@ -1 +0,0 @@\n-bye\n');
  assert.deepEqual(added, [{ file: 'x.js', line: 11, text: 'new\nmore\n' }, { file: 'x.js', line: 14, text: 'last\n' }]);
  assert.deepEqual(removed, [{ file: 'x.js', text: 'old\n' }, { file: 'gone.js', text: 'bye\n' }]);
  assert.deepEqual(piecesOf(null), { added: [], removed: [] });
});

test('the whole project can be searched, one search at a time', async () => {
  write('src/there.js', BODY('rank')); git('add', '-A'); git('commit', '-qm', 'an old copy');
  const first = copiedInProject({ root, home });
  await assert.rejects(copiedInProject({ root, home }), /searching already/);
  const r = await first;
  assert.deepEqual([r.total, r.found[0].file, r.found[0].from.name], [1, 'src/there.js', 'tally']);
});

test('a person decides on a licence, whatever the agent has earned', () => {
  // A search that did not see everything is not a change without copies.
  const half = { serious: null, missed: 'the search stopped' };
  assert.equal(copiedToDecide({ ...half, mode: 'advisory' }), null);
  assert.match(copiedToDecide({ ...half, mode: 'enforce' }), /^it is not known .*: the search stopped$/);
  assert.equal(copiedToDecide({ ...half, serious: 'code of somebody else: a.js', mode: 'enforce' }), 'code of somebody else: a.js');
  assert.equal(copiedToDecide({ serious: null, missed: null, mode: 'enforce' }), null);
  assert.equal(copiedToDecide(null), null);
  const d = classifyChange({ agent: 'quality', copied: 'code of somebody else: a.js (tally, GPL-3.0-only)' });
  assert.equal(d.decision, 'review');
  assert.ok(d.reasons.some((r) => r.startsWith('code of somebody else')));
  assert.equal(copiedMode(), 'advisory');
  assert.equal(setCopiedMode('enforce'), 'enforce');
  assert.throws(() => setCopiedMode('maybe'), /off, advisory or enforce/);
});

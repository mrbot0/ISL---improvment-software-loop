import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './tempDir.js';
import { countLines, readDiff } from '../src/core/readDiff.js';
import { addedLinesByFile, changedPaths } from '../src/iteration/changedLines.js';
import { checkConflictMarkers } from '../src/iteration/conflictGate.js';
import { countInDiff, diffByFile } from '../src/iteration/intentGate.js';
import { scanSafety } from '../src/iteration/safetyGate.js';
import { scanDiff } from '../src/iteration/securityGate.js';

/** A change is read once for every check, and a line of code is never taken for the name of a file. */
const diffOf = (path_, lines, before = 0) => `diff --git a/${path_} b/${path_}\n--- ${before ? `a/${path_}` : '/dev/null'}\n+++ b/${path_}\n@@ -${before ? 1 : 0},${before} +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n`;

test('a line of code that starts with ++ or -- is code, for every check', () => {
  const hidden = diffOf('src/run.js', ['let calls = 0;', '++calls; eval(input);', '++calls; await db.query("DROP TABLE users");', '++ b/docs/notes.md', 'fs.rmSync(home, { recursive: true });']);
  const [f, ...others] = readDiff(hidden);
  assert.deepEqual([f.path, f.isNew, f.added.length, others.length], ['src/run.js', true, 5, 0]);
  assert.deepEqual(f.added.map((l) => l.line), [1, 2, 3, 4, 5]);
  assert.deepEqual(changedPaths(hidden), ['src/run.js'], 'it cannot name a file that is not there');
  assert.deepEqual([...addedLinesByFile(hidden).get('src/run.js')], [1, 2, 3, 4, 5]);
  assert.ok(scanDiff(hidden).findings.some((x) => x.file === 'src/run.js' && /eval/i.test(x.kind + x.message)));
  assert.deepEqual(scanSafety(hidden).findings.map((x) => [x.kind, x.file]), [['sql-drop', 'src/run.js'], ['fs-recursive-delete', 'src/run.js']]);
  assert.deepEqual(countLines(hidden), { additions: 5, deletions: 0 });
  const gone = '--- a/q.sql\n+++ b/q.sql\n@@ -1,2 +1 @@\n--- a/old userPrefs\n-select 1;\n+++ b/new userPrefs\n';
  assert.deepEqual(readDiff(gone).map((x) => [x.path, x.removed.map((l) => l.text), x.added.map((l) => l.text)]), [['q.sql', ['-- a/old userPrefs', 'select 1;'], ['++ b/new userPrefs']]]);
  assert.deepEqual(countInDiff(gone, 'userPrefs'), { added: 1, removed: 1 });
});

test('files that are new, changed, renamed and gone, as git writes them, with any name', () => {
  const root = tempDir('read-diff');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write('a file.js', 'one\ntwo\nthree\n'); write('gone.js', 'requireAuth(app);\n'); write('caffè.js', 'uno\n'); write('moved.js', 'a\nb\nc\nd\ne\nf\ng\nh\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'first');
  write('a file.js', 'one\n2\nthree\nfour'); fs.rmSync(path.join(root, 'gone.js')); write('caffè.js', 'uno\ndue\n'); write('new/così.js', '<<<<<<< HEAD\n');
  fs.renameSync(path.join(root, 'moved.js'), path.join(root, 'here.js')); fs.appendFileSync(path.join(root, 'here.js'), 'i\n');
  git('add', '-A');
  for (const quoted of ['true', 'false']) {
    const diff = git('-c', `core.quotePath=${quoted}`, 'diff', '--cached', '-M');
    const files = Object.fromEntries(readDiff(diff).map((f) => [f.path, f]));
    assert.deepEqual(Object.keys(files).sort(), ['a file.js', 'caffè.js', 'gone.js', 'here.js', 'new/così.js'].sort(), quoted);
    assert.deepEqual(files['a file.js'].added, [{ line: 2, text: '2' }, { line: 4, text: 'four' }]);
    assert.deepEqual([files['gone.js'].isGone, files['gone.js'].removed.length, files['new/così.js'].isNew, files['here.js'].isNew], [true, 1, true, false]);
    assert.deepEqual(changedPaths(diff).includes('gone.js'), false);
    assert.equal(checkConflictMarkers(diff).findings[0].file, 'new/così.js');
    assert.ok(diffByFile(diff).get('gone.js').includes('-requireAuth(app);'));
    // The guard went away with its file, and nothing took its place.
    assert.deepEqual(scanDiff(diff).findings.map((x) => [x.kind, x.file]), [['weakened-security', 'gone.js']]);
  }
  const found = (rel, text) => { write(rel, text); git('add', '-A'); const r = scanDiff(git('diff', '--cached', '--no-renames')); git('rm', '-qf', rel); return r.findings.map((x) => x.kind); };
  // A note about it, a test and a comment do not protect anything.
  for (const [rel, text] of [
    ['why.md', 'requireAuth is gone\n'], ['tests/a.js', 'requireAuth(app);\n'], ['b.js', '// requireAuth(app) was here\n'], ['b.js', 'go();//requireAuth\n'],
    ['b.js', '/* it was\n requireAuth(app)\n here */\n'], ['b.js', '/* requireAuth(app)\n'], ['b.js', ' * requireAuth(app)\n'], ['b.js', 'requireAuth(app)\n still a note */\n'],
    ['b.js', 'const s = "requireAuth(app)";\n'], ['b.js', 'const r = /`/;\n// requireAuth(app)\nconst q = `x`;\n'], ['b.py', 'go() #requireAuth\n'], ['b.py', '"""\nrequireAuth(app)\n"""\n'],
    ['b.tf', '// requireAuth\n'], ['b.sql', '/* requireAuth */ select 1;\n'], ['b.hs', '{- requireAuth -}\n'], ['b.clj', '(go) ; requireAuth\n'], ['b.erl', 'go() % requireAuth\n'],
    ['b.vb', "Go() ' requireAuth\n"], ['b.lua', 'go() -- requireAuth\n'], ['b.rs', '/* a /* b */ requireAuth */\n'],
  ]) assert.deepEqual(found(rel, text), ['weakened-security'], `${rel}: ${text}`);
  for (const [rel, text] of [
    ['other.js', 'requireAuth(app);\n'], ['other.js', '/* who may */ requireAuth(app); // all\n'], ['other.js', '/**\n * Who may.\n */\nconst list = a[b[0]];\nrequireAuth(app);\n'],
    ['other.py', 'def f():\n    """Who may."""\n    requireAuth(app)\n'],
  ]) assert.deepEqual(found(rel, text), [], `it was only moved: ${rel}`);
  // Of what goes away, everything counts.
  const swapped = (before, after) => scanDiff(`--- a/w.js\n+++ b/w.js\n@@ -1 +1 @@\n-${before}\n+${after}\n`).findings.length;
  for (const [before, after] of [['#auth = requireAuth(app); // why', '// requireAuth'], ['--n || requireAuth(app); // why', '// requireAuth'], ['go(requireAuth);', 'go(`${/[{]/.test(a)} requireAuth ${/[}]/.test(a)}`);'], ['go(requireAuth);', 'go(/`/, `requireAuth`);'], ['go(requireAuth);', 'go(/`/, `requireAuth`, /`/);'], ['go(requireAuth);', 'go(/`/, `x`, `requireAuth`, /`/, 1);'], ['go(requireAuth);', 'go(/"/, "requireAuth", /"/);'],
    ['if (/[//]/.test(url)) requireAuth(app);', '// requireAuth'], ['x = /a//b; requireAuth(app); // requireAuth', '// requireAuth'], ['*/ app.use(requireAuth);', '// requireAuth'], ["use('requireAuth'); // requireAuth", '// requireAuth'],
    ['go(requireAuth) // why', '// requireAuth'], ['go(requireAuth);', 'go(`${/[{]/.test(a)} requireAuth`);'], ['app.use(requireAuth); // requireAuth', '// requireAuth'], ['; app.use(requireAuth)', '// requireAuth'], ['i-- && requireAuth()', '// requireAuth'], ['<!-- a --> {requireAuth()}', '// requireAuth'],
    ['go(`${pick({ a: 1 }, requireAuth)}`);', 'go("requireAuth");'], ['x`; app.use(requireAuth);', 'go("requireAuth");'], ["app.use('/api/*', requireAuth);", '// requireAuth'], ["app.use('#', requireAuth);", '// requireAuth'], ['app.use(requireAuth);', '//\u2028 requireAuth'], ['app.use(requireAuth);', 'go(`requireAuth`);'],
    ['app.use(requireAuth);', 'go(`x requireAuth'], ["app.use(requireAuth);", "go('requireAuth');"], ['app.use(requireAuth);', '// a\r requireAuth']]) assert.equal(swapped(before, after), 1, `${before} -> ${after}`);
  for (const line of ['app.use(/* first */ requireAuth);', 'const n = 2 * requireAuth.length;', 'x = 1 // requireAuth']) {
    assert.deepEqual(scanDiff(`--- a/w.js\n+++ b/w.js\n@@ -1 +1 @@\n-${line}\n+go();\n`).findings.map((x) => x.kind), ['weakened-security'], line);
  }
  // A text that begins after what may be a pattern, and goes on in the lines below.
  assert.equal(scanDiff('--- a/w.js\n+++ b/w.js\n@@ -1 +1,3 @@\n-requireAuth(app);\n+go(/"/, `\n+requireAuth(app);\n+`);\n').findings.length, 1);
  // The comment a new line falls in was opened before it.
  const beside = (above, line) => scanDiff(`--- a/w.js\n+++ b/w.js\n@@ -1,2 +1,2 @@\n ${above}\n-app.use(requireAuth);\n+${line}\n`).findings.length;
  assert.deepEqual([beside('/* old', 'app.use(requireAuth);'), beside('/* old */', 'app.use(requireAuth);'), beside('go();', '  app.use(requireAuth, again);')], [1, 0, 0]);
  // What was there only as a name between quotes may come back as one.
  assert.deepEqual(scanDiff("--- a/w.js\n+++ b/w.js\n@@ -1 +1 @@\n-const b = require('bcrypt');\n+import b from 'bcrypt';\n").findings, []);
  // And a note may be written again.
  for (const [before, after] of [['go(); // escape the text', 'go(1); // escape the text'], ['// escape it', '// escape it twice'], ['/* escape it */', '/* escape them */'], ["// call 'escape'", "// call 'escape' first"], ['a = `${b ? `<i>${escape(x)}</i>` : 1}`;', 'a = `${c ? `<i>${escape(x)}</i>` : 1}`;'], ['a = `<b>${escape(x)}</b>`;', 'a = `<i>${escape(x)}</i>`;'], ['  <b>${escape(x)}</b>', '  <i>${escape(x)}</i>`;'], ['  "authorization": 1,', '    "authorization": 1,']]) assert.deepEqual(scanDiff(`--- a/w.js\n+++ b/w.js\n@@ -1 +1 @@\n-${before}\n+${after}\n`).findings, [], after);
});

test('a protection that comes back inside a text that goes on from the line before does not count', () => {
  const put = (removed, ...added) => scanDiff(`--- a/w.js\n+++ b/w.js\n@@ -1 +1,${added.length} @@\n-${removed}\n${added.map((l) => `+${l}`).join('\n')}\n`).findings.length;
  for (const mark of ["'", '"']) {
    assert.ok(put('  res.send(escape(x));', '  res.send(x);', `  const a = ${mark}one \\`, `  escape(x) ${mark};`), mark);
    assert.ok(put('  res.send(escape(x));', '  res.send(x);', `  const a = ${mark}one \\\r`, `  escape(x) ${mark};`), `${mark} and the ends of the lines of Windows`);
    assert.ok(put('  res.send(escape(x));', '  res.send(x);', `  const a = b / 2 + ${mark}one \\`, `  escape(x) ${mark};`), `${mark} after a bar`);
  }
  assert.equal(put('  res.send(escape(x));', "  // don't send it as it is", '  res.send(escape(x), 1);'), 0, 'a word with an apostrophe is not one');
});

test('code that git was told not to show is refused, a picture is not', () => {
  const root = tempDir('read-diff-binary');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  fs.writeFileSync(path.join(root, '.gitattributes'), '*.js -diff\n');
  fs.writeFileSync(path.join(root, 'Dockerfile'), 'FROM x\0\n');
  fs.writeFileSync(path.join(root, 'quiet.js'), 'eval(input);\n');
  fs.writeFileSync(path.join(root, 'logo.png'), Buffer.from([0x89, 0x50, 0, 0, 1]));
  git('add', '-A');
  const r = scanDiff(git('diff', '--cached'));
  assert.deepEqual([r.veto, r.findings.map((x) => [x.kind, x.file])], [true, [['unreadable-code', 'Dockerfile'], ['unreadable-code', 'quiet.js']]]);
  git('-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-qm', 'first');
  git('rm', '-q', 'quiet.js', 'logo.png');
  assert.deepEqual(scanDiff(git('diff', '--cached')).findings.map((x) => x.file), ['quiet.js'], 'nor what it held');
});

test('a file that changed place is read whole where it is now, and does not make the change bigger', async () => {
  const root = tempDir('read-diff-moved');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
  const { PRODUCT_DIRS } = await import('../src/config.js');
  const dir = PRODUCT_DIRS[0] ?? 'src';
  fs.mkdirSync(path.join(root, dir, 'fixtures'), { recursive: true });
  fs.writeFileSync(path.join(root, dir, 'fixtures/run.js'), 'export const run = (x) => eval(x);\nexport const two = 2;\n');
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'first');
  fs.renameSync(path.join(root, dir, 'fixtures/run.js'), path.join(root, dir, 'run.js'));
  const { stageProductAndDiff } = await import('../src/sandbox/worktree.js');
  const r = await stageProductAndDiff(root);
  assert.deepEqual([r.files.sort(), r.additions, r.deletions], [[`${dir}/fixtures/run.js`, `${dir}/run.js`], 0, 0]);
  assert.ok(scanDiff(r.diff).findings.some((x) => x.file === `${dir}/run.js`), JSON.stringify(scanDiff(r.diff)));
});

test('pieces without a name, blocks that say the wrong number of lines, and nothing at all', () => {
  assert.deepEqual(readDiff(''), []);
  assert.deepEqual(readDiff(null), []);
  assert.deepEqual(readDiff('+one\n-two').map((f) => [f.path, f.added.length, f.removed.length]), [[null, 1, 1]]);
  const short = `${diffOf('a.js', ['x']).replace('+1,1', '+1,9')}${diffOf('b.js', ['y', 'z'])}`;
  assert.deepEqual(readDiff(short).map((f) => [f.path, f.added.length]), [['a.js', 1], ['b.js', 2]]);
  const long = `${diffOf('a.js', ['x', 'y', 'z']).replace('+1,3', '+1')}--- a/b.js\n+++ b/b.js\n@@ -1 +1 @@\n-k\n+w\n`;
  assert.deepEqual(readDiff(long).map((f) => [f.path, f.added.map((l) => l.line)]), [['a.js', [1, 2, 3]], ['b.js', [1]]]);
  assert.deepEqual(readDiff('--- a/c.js\r\n+++ b/c.js\r\n@@ -4,2 +3,0 @@\r\n-a\r\n-b\r\n').map((f) => [f.path, f.removed.length]), [['c.js', 2]]);
});

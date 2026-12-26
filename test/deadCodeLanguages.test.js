import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findDeadCode, unusedCreatedFiles } from '../src/iteration/deadCode.js';
import { grepCode } from '../src/iteration/sandboxTools.js';
import { tempDir } from './tempDir.js';

/** A finding here throws the whole change away, so half of these cases are files that look unused and are not. */

let root;
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
function repo(files) {
  root = tempDir('dead');
  git('init', '-q');
  add(files);
  git('add', '-A');
  git('commit', '-qm', 'first', '--allow-empty');
}
const add = (files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); } };
/** What is dead in a change that writes these files. */
async function dead(files) {
  add(files);
  git('add', '-A');
  return (await findDeadCode({ diff: git('diff', '--cached'), sandboxRoot: root })).map((f) => (f.kind === 'unused-file' ? f.file : `${f.file}#${f.symbol}`));
}

before(() => { repo({ 'a.txt': '' }); });

test('a file nobody names is dead in every language', async () => {
  repo({ 'pkg/main.py': 'import used\n', 'go/main.go': 'package main\n\nfunc main() {}\n', 'src/main.rs': 'fn main() {}\n' });
  assert.deepEqual((await dead({
    'pkg/used.py': 'def a(): ...\n', 'pkg/lonely.py': 'def b(): ...\n',
    'go/helper.go': 'package main\n\nfunc Unused() {}\n',
    'src/lonely.rs': 'pub fn c() {}\n',
    'java/Thing.java': 'public class Thing { }\n',
  })).sort(), ['go/helper.go', 'java/Thing.java', 'pkg/lonely.py', 'src/lonely.rs']);
});

test('used by the name of what is inside, where that is how it is used', async () => {
  repo({ 'go/main.go': 'package main\n\nfunc main() { Lend() }\n', 'java/Main.java': 'class Main { Desk d; }\n' });
  assert.deepEqual(await dead({ 'go/loans.go': 'package main\n\nfunc Lend() {}\n', 'java/Desk.java': 'public class Desk { }\n' }), []);
});

test('what a framework finds by its place is not dead, and only where that framework is used', async () => {
  const page = { 'web/app/desks/page.tsx': 'export default function Page() { return null; }\n' };
  repo({ 'web/package.json': '{"dependencies":{"next":"15.0.0"}}' });
  assert.deepEqual(await dead(page), []);
  repo({ 'web/package.json': '{"dependencies":{}}' });
  assert.deepEqual(await dead(page), ['web/app/desks/page.tsx']);
  repo({ 'manage.py': '' });
  assert.deepEqual(await dead({ 'desks/management/commands/tidy.py': 'class Command: ...\n', 'desks/oddities.py': 'def x(): ...\n' }), ['desks/oddities.py']);
  repo({ 'pom.xml': '' });
  assert.deepEqual(await dead({ 'src/x/Desks.java': '@RestController\npublic class Desks { }\n' }), []);
});

test('a folder that is read as a whole, or whose files nobody names, says nothing', async () => {
  repo({ 'src/load.js': "const all = import.meta.glob('./plugins/*.js');\nexport default all;\n", 'src/main.js': "import './load.js';\n" });
  assert.deepEqual(await dead({ 'src/plugins/one.js': 'export default 1;\n' }), []);
  repo({ 'src/main.js': '', 'src/jobs/first.js': '', 'src/jobs/second.js': '', 'src/jobs/third.js': '' });
  assert.deepEqual(await dead({ 'src/jobs/fourth.js': 'export default 1;\n' }), [], 'the others are used in some way not seen from here');
});

test('a new name nobody uses is dead, one under a decorator is not', async () => {
  repo({ 'src/main.js': "import { a } from './lib.js';\na();\n", 'src/lib.js': 'export function a() {}\n', 'api/main.py': 'import views\n', 'api/views.py': 'x = 1\n' });
  assert.deepEqual((await dead({ 'src/lib.js': 'export function a() {}\nexport function lonely() {}\n', 'api/views.py': 'x = 1\n\n@app.get("/")\ndef home(): ...\n\ndef forgotten(): ...\n' })).sort(), ['api/views.py#forgotten', 'src/lib.js#lonely']);
});

test('a search that cannot be made finds nothing dead', async () => {
  const out = tempDir('nogit');
  fs.writeFileSync(path.join(out, 'lonely.js'), 'export const x = 1;\n');
  assert.deepEqual(await unusedCreatedFiles(out, ['lonely.js']), []);
});

test('an agent searching for code gets its text read as text', async () => {
  repo({ 'src/a.js': 'call(x[0]);\nif (a.b) {}\n' });
  assert.deepEqual((await grepCode(root, 'call(x[0])')).lines, ['src/a.js:1:call(x[0]);']);
  assert.deepEqual((await grepCode(root, 'a.b')).lines.length, 1);
  assert.deepEqual((await grepCode(root, 'c.ll', [], { regex: true })).lines.length, 1);
  assert.deepEqual(await grepCode(root, 'nowhere'), { lines: [] });
  assert.ok((await grepCode(root, '(', [], { regex: true })).error, 'a wrong expression is an error, not "nothing found"');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import '../src/db_iteration.js';
import { tempDir } from './tempDir.js';
import { solveConflicts } from '../src/deploy/solveConflicts.js';

/** Two versions of the same lines, in a real repository where a merge was begun. */
const run = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
let n = 0;
/** @param files  name → [before, the agents, the others]; null is a file that is not there */
function begun(files) {
  const dir = tempDir(`conflict-${n++}`);
  const write = (i) => { for (const [f, v] of Object.entries(files)) { const at = path.join(dir, f); if (v[i] === null) fs.rmSync(at, { force: true }); else { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, v[i]); } } run(dir, 'add', '-A'); run(dir, 'commit', '-q', '--allow-empty', '-m', `v${i}`); };
  run(dir, 'init', '-q', '-b', 'main');
  for (const [k, v] of [['user.email', 'a@example.test'], ['user.name', 'A'], ['core.autocrlf', 'false']]) run(dir, 'config', k, v);
  write(0); run(dir, 'branch', 'work'); write(2); run(dir, 'checkout', '-q', 'work'); write(1);
  try { run(dir, 'merge', '--no-commit', '--no-ff', 'main'); } catch { /* the conflict */ }
  return { dir, read: (f) => fs.readFileSync(path.join(dir, f), 'utf8'), open: () => run(dir, 'diff', '--name-only', '--diff-filter=U').trim() };
}
const json = (o) => `${JSON.stringify(o, null, 2)}\n`;

test('two libraries added in the same place, and one moved twice: the newer version', async () => {
  const deps = (d) => json({ name: 'shop', dependencies: d });
  const m = begun({ 'package.json': [deps({ b: '^1.0.0' }), deps({ a: '^2.0.0', b: '^1.2.0' }), deps({ b: '^1.10.0', c: '^3.0.0' })] });
  const { solved, left } = await solveConflicts(m.dir);
  assert.deepEqual([left, solved[0].by, m.open()], [[], 'rule', '']);
  assert.deepEqual(JSON.parse(m.read('package.json')).dependencies, { a: '^2.0.0', b: '^1.10.0', c: '^3.0.0' });
  assert.match(solved[0].how, /b \^1\.10\.0 instead of \^1\.2\.0/);
});

test('the imports of both sides are kept, and two lines for the same module are not joined by a rule', async () => {
  const body = '\nexport const z = 1;\n';
  const m = begun({ 'a.js': [`import x from './x.js';${body}`, `import x from './x.js';\nimport p from './p.js';${body}`, `import x from './x.js';\nimport q from './q.js';${body}`] });
  assert.deepEqual((await solveConflicts(m.dir)).left, []);
  assert.match(m.read('a.js'), /p\.js/); assert.match(m.read('a.js'), /q\.js/);
  const two = begun({ 'a.js': [`import { x } from './x.js';${body}`, `import { x, p } from './x.js';${body}`, `import { x, q } from './x.js';${body}`] });
  assert.match((await solveConflicts(two.dir)).left[0].why, /in two ways/);
});

test('who decides writes only the lines in conflict; what does not compile is asked again, then left to a person', async () => {
  const text = (v) => `const first = 1;\nconst price = ${v};\nconst last = 9;\n`;
  const files = () => ({ 'a.js': [text('1'), text('1 + tax'), text('round(1)')] });
  const m = begun(files());
  const asked = [];
  const answers = ['const price = round(1 + tax;\n', 'const price = round(1 + tax);\n'];
  const { solved } = await solveConflicts(m.dir, { ask: async (q) => { asked.push(q); return [{ n: 1, sure: true, why: 'both', lines: answers.shift() }]; } });
  assert.equal(m.read('a.js'), text('round(1 + tax)'));
  assert.deepEqual([solved[0].by, asked.length, m.open()], ['model', 2, '']);
  assert.match(asked[1].wrong, /a\.js/);
  const unsure = begun(files());
  const r = await solveConflicts(unsure.dir, { ask: async () => [{ n: 1, sure: false, why: 'two prices', lines: '' }] });
  assert.match(r.left[0].why, /two prices/);
  assert.equal(unsure.open(), 'a.js');
});

test('what was deleted on one side, what is not a text and what holds secrets waits for a person', async () => {
  let asked = 0;
  const m = begun({ 'gone.js': ['1;\n', null, '2;\n'], 'x.bin': ['\0a', '\0b', '\0c'], '.env': ['A=1\n', 'A=2\n', 'A=3\n'] });
  const { left, solved } = await solveConflicts(m.dir, { ask: async () => { asked++; return null; } });
  assert.deepEqual([solved, left.map((l) => l.file).sort(), asked], [[], ['.env', 'gone.js', 'x.bin'], 0]);
});

test('the list of a package manager is the one of the side whose libraries stayed', async () => {
  const lock = (v) => json({ lockfileVersion: 3, packages: { 'node_modules/b': { version: v } } });
  const deps = (d) => json({ name: 'shop', dependencies: d });
  const m = begun({ 'package.json': [deps({ b: '1.0.0' }), deps({ b: '1.0.0' }), deps({ b: '2.0.0' })], 'package-lock.json': [lock('1.0.0'), lock('1.0.1'), lock('2.0.0')] });
  assert.deepEqual((await solveConflicts(m.dir)).left, []);
  assert.equal(m.read('package-lock.json'), lock('2.0.0'));
});

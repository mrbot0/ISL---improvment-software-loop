import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, surfaceOf } from '../src/iteration/regression.js';

/**
 * The gate compares a change with the commit it started from. It used to compare it with a list that the
 * first run took from its own result, so what that run removed was never seen, and what a person removed
 * later was blamed on every run that followed.
 */

let root;
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const verdict = () => { git('add', '-A'); return check({ root, logger: {} }); };

before(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-regression-'));
  git('init', '-q');
  write('src/loans.js', 'export function lend() {}\nexport const giveBack = () => 1;\napp.get("/loans", lend);\n');
  write('src/types.ts', 'export interface Loan { id: string }\nexport type Id = string;\n');
  write('core/fees.py', 'def fee():\n    return 1\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
});

after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* held */ } });

test('the very first run is judged too', () => {
  write('src/loans.js', 'export const giveBack = () => 1;\napp.get("/loans", giveBack);\n');
  const r = verdict();
  assert.equal(r.veto, true);
  assert.deepEqual(r.removed, ['src/loans.js#lend']);
});

test('what was removed on purpose and committed is not blamed on the next change', () => {
  git('commit', '-qm', 'lend is gone on purpose');
  write('src/loans.js', 'export const giveBack = () => 2;\nexport const renew = () => 3;\napp.get("/loans", giveBack);\n');
  const r = verdict();
  assert.equal(r.veto, false);
  assert.equal(r.added, 1);
});

test('a name moved behind export *, and a route moved to another file, are still there', () => {
  write('src/loans.js', "export * from './moved.js';\n");
  write('src/moved.js', 'export const giveBack = () => 2;\nexport const renew = () => 3;\nrouter.get("/loans", giveBack);\n');
  assert.deepEqual(verdict().removed, []);
});

test('TypeScript is read, and a language that is not is named instead of passed', () => {
  write('src/types.ts', 'export type Id = string;\n');
  write('core/fees.py', 'def charge():\n    return 1\n');
  const r = verdict();
  assert.deepEqual(r.removed, ['src/types.ts#Loan']);
  assert.match(r.summary, /1 changed file\(s\) in languages/);
});

test('a deleted file takes its surface with it', () => {
  fs.rmSync(path.join(root, 'src/types.ts'));
  assert.deepEqual(verdict().removed.sort(), ['src/types.ts#Id', 'src/types.ts#Loan']);
});

test('the name a caller sees is the exposed one', () => {
  assert.deepEqual([...surfaceOf('const a = 1;\nexport { a as rate, a };\nexport default a;')], ['rate', 'a', 'default']);
});

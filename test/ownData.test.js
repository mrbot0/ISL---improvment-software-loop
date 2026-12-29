import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

/** A test never opens the databases ISL works with, however it is started: `node --test`, or `node` and the file alone. */
const ROOT = path.resolve(import.meta.dirname, '..');
const LIVE = path.join(ROOT, '.data');
const config = pathToFileURL(path.join(ROOT, 'src/config.js')).href;

function dataOf(t, name, script, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-own-data-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const file = path.join(dir, name);
  fs.writeFileSync(file, script);
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(NODE_TEST_CONTEXT|ISL_.*)$/.test(k)));
  return execFileSync(process.execPath, [file], { cwd: ROOT, encoding: 'utf8', env: { ...clean, ...env } }).trim();
}
const says = `const { DATA_DIR } = await import(${JSON.stringify(config)}); console.log(DATA_DIR);`;

test('a test file started without --test keeps away from the real databases', (t) => {
  const dir = dataOf(t, 'thing.test.mjs', says);
  assert.notEqual(dir, LIVE);
  assert.ok(dir.startsWith(path.join(os.tmpdir(), 'isl-test-data')), dir);
});

test('and so does what it starts', (t) => {
  const child = `await import(${JSON.stringify(config)}); const { execFileSync } = await import('node:child_process');
    process.stdout.write(execFileSync(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(says)}], { encoding: 'utf8' }));`;
  assert.notEqual(dataOf(t, 'thing.test.mjs', child), LIVE);
});

test('a folder that was asked for is the one that is used, and a program that is no test has the real one', (t) => {
  const asked = path.join(os.tmpdir(), 'isl-asked-for');
  assert.equal(dataOf(t, 'thing.test.mjs', says, { ISL_DATA_DIR: asked }), asked);
  assert.equal(dataOf(t, 'latest.mjs', says), LIVE); // only the path is asked for: nothing is opened
});

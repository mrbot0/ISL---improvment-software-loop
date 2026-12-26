import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chat } from '../src/ollama.js';
import { normaliseMessages } from '../src/openaiProvider.js';
import { resolveBin } from '../src/core/resolveBin.js';
import { run } from '../src/sandbox/worktree.js';
import { parseCheckAll, toolMissing } from '../src/iteration/langRunners.js';

const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; });

test('a model without a reasoning mode still answers, and is asked for it only once', async () => {
  const asked = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/api/show')) return { ok: true, json: async () => ({}) };
    const body = JSON.parse(init.body); asked.push(body.think);
    if (body.think) return { ok: false, status: 400, text: async () => '{"error":"\\"plain:8b\\" does not support thinking"}' };
    return { ok: true, body: (async function* () { yield new TextEncoder().encode('{"message":{"content":"hi"},"done":true}\n'); })() };
  };
  const messages = [{ role: 'user', content: 'x' }];
  assert.equal((await chat({ messages, model: 'plain:8b', think: true })).content, 'hi');
  assert.equal((await chat({ messages, model: 'plain:8b', think: true })).content, 'hi');
  assert.deepEqual(asked, [true, false, false]);
});

test('a tool result names the call it answers, also when the same tool is called twice', () => {
  const call = (id, name) => ({ id, type: 'function', function: { name, arguments: '{}' } });
  const out = normaliseMessages([
    { role: 'assistant', content: '', tool_calls: [call('c1', 'read_file'), call('c2', 'glob'), call('c3', 'read_file')] },
    { role: 'tool', tool_name: 'read_file', content: 'A' }, { role: 'tool', tool_name: 'glob', content: 'B' }, { role: 'tool', tool_name: 'read_file', content: 'C' },
  ]);
  assert.deepEqual(out.slice(1).map((m) => m.tool_call_id), ['c1', 'c2', 'c3']);
});

test('the end of a long output is kept: that is where a test runner explains the failure', async () => {
  const r = await run(process.execPath, ['-e', "console.log('START');for(let i=0;i<9000;i++)console.log('line '+i);console.log('FAILED: the reason')"], { cwd: os.tmpdir() });
  assert.match(r.output, /^START/); assert.match(r.output, /FAILED: the reason$/); assert.match(r.output, /output trimmed/);
  assert.ok(r.output.length < 30_000);
});

test('a program planted in the working folder is never the one that runs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-bin-'));
  const ext = process.platform === 'win32' ? '.exe' : '';
  fs.writeFileSync(path.join(dir, 'isl-planted' + ext), '');
  const cwd = process.cwd();
  try {
    process.chdir(dir);
    assert.equal(resolveBin('isl-planted', { env: { PATH: ['.', '', 'bin'].join(path.delimiter) } }), null);
    assert.equal(resolveBin('isl-planted', { env: { PATH: dir } }), path.join(dir, 'isl-planted' + ext));
  } finally { process.chdir(cwd); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a suite that prints "command not found" while failing has failed: it is not a missing tool', async () => {
  const r = await run(process.execPath, ['-e', "console.log('sh: vitest: command not found\\nx: y: No such file or directory\\nspawn foo ENOENT');process.exit(1)"], { cwd: os.tmpdir() });
  assert.equal(r.exitCode, 1); assert.equal(toolMissing(r), false);
  assert.equal(toolMissing(await run('isl-no-such-tool', [], { cwd: os.tmpdir() })), true);
});

test('a valid JSON-with-comments config and a YAML with custom tags are not syntax errors', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-parse-'));
  try {
    fs.writeFileSync(path.join(dir, 'tsconfig.json'), '{ // comment\n "a": 1, }');
    fs.writeFileSync(path.join(dir, 'broken.json'), '{ "a": }');
    fs.writeFileSync(path.join(dir, 'stack.yml'), 'Value: !Ref Thing\n---\nsecond: doc\n');
    const r = await parseCheckAll(dir, ['tsconfig.json', 'broken.json', 'stack.yml']);
    assert.equal(r.issues.length, 1); assert.match(r.issues[0], /broken\.json/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Windows wrapper scripts (gradlew.bat, mvnw.cmd) really run', { skip: process.platform !== 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl bat '));
  try {
    fs.writeFileSync(path.join(dir, 'gradlew.bat'), '@echo off\r\necho ran %*\r\nexit /b 3\r\n');
    const r = await run(path.join(dir, 'gradlew.bat'), ['test', '--console=plain'], { cwd: dir });
    assert.deepEqual([r.exitCode, r.output], [3, 'ran test --console=plain']);
    const evil = await run(path.join(dir, 'gradlew.bat'), ['x&calc'], { cwd: dir });
    assert.equal(evil.spawnError, true, 'an argument cmd.exe would interpret is refused');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

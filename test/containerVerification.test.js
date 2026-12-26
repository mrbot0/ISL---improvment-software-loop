import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runVerification } from '../src/sandbox/container.js';
import { setEngineForTests } from '../src/core/containerEngine.js';
import { run } from '../src/sandbox/worktree.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-verify-'));
test.after(() => { setEngineForTests(null); fs.rmSync(dir, { recursive: true, force: true }); });

/** A stand-in for the engine and the host: records what was launched, answers as told. */
function machine({ created = true, exitCode = 0, output = '', inImage = true, spawnError } = {}) {
  setEngineForTests({ running: true, runtime: 'docker', bin: '/engine' });
  const host = [];
  const hostRun = async (cmd, args) => {
    if (cmd !== '/engine') { host.push(cmd); return { exitCode: 0, output: 'host', ms: 1 }; }
    if (args.includes('--entrypoint')) return { exitCode: inImage ? 0 : 127, output: '', ms: 1 };
    if (created) fs.writeFileSync(args[args.indexOf('--cidfile') + 1], 'abc');
    return { exitCode, output, ms: 1, ...(spawnError ? { spawnError } : {}) };
  };
  return { host, verify: (command, language = 'python') => runVerification({ worktree: dir, command, language }, hostRun) };
}

test('a suite that ends with an engine-like code, or prints an engine-like error, is not run again on the host', async () => {
  for (const [i, exitCode] of [125, 126, 127, 1].entries()) {
    const m = machine({ exitCode, output: 'Unable to find image; pull access denied' });
    const r = await m.verify(`suite-${i}`);
    assert.deepEqual([r.exitCode, r.isolated, m.host.length], [exitCode, true, 0]);
  }
});

test('when the engine never created the container the host verifies, and says it was not isolated', async () => {
  const m = machine({ created: false, exitCode: 125 });
  const r = await m.verify('pytest');
  assert.equal(r.isolated, false); assert.match(r.isolationReason, /could not create/); assert.equal(m.host.length, 1);
});

test('a command missing from the image: the host decides for our image, never for the one the repository declares', async () => {
  const ours = machine({ exitCode: 127, inImage: false });
  assert.match((await ours.verify('tool-a')).isolationReason, /does not contain/);
  fs.mkdirSync(path.join(dir, '.devcontainer'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.devcontainer', 'devcontainer.json'), '{ "image": "theirs:1" }');
  const theirs = machine({ exitCode: 127, inImage: false });
  const r = await theirs.verify('tool-b');
  assert.deepEqual([r.exitCode, r.isolated, theirs.host.length], [127, true, 0]);
  assert.match(r.output, /does not exist in theirs:1/);
});

test('no exit code can claim that the program was not installed', async () => {
  const r = await run(process.execPath, ['-e', 'process.exit(9009)'], { cwd: dir });
  assert.equal(r.spawnError, undefined);
  assert.notEqual(r.exitCode, 0);
});

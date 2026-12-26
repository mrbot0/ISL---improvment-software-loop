import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCreateArgs, insideContainer, isImageReference, isolationStatus, resolveImage, runVerification } from '../src/sandbox/container.js';
import { setEngineForTests } from '../src/core/containerEngine.js';
import { run } from '../src/sandbox/worktree.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-verify-'));
test.after(() => { setEngineForTests(null); fs.rmSync(dir, { recursive: true, force: true }); });

/** A stand-in for the engine and the host: records what was launched, answers as told. */
function machine({ created = true, copied = true, exitCode = 0, output = '', inImage = true, fetchExit = 0 } = {}) {
  setEngineForTests({ running: true, runtime: 'docker', bin: '/engine' });
  const host = [];
  const engine = [];
  let last = null;
  const hostRun = async (cmd, args) => {
    if (cmd !== '/engine') { host.push(cmd); return { exitCode: 0, output: 'host', ms: 1 }; }
    engine.push(args);
    if (args[0] === 'run') return { exitCode: inImage ? 0 : 127, output: '', ms: 1 };
    if (args[0] === 'create') { last = args; return created ? { exitCode: 0, output: 'a'.repeat(64), ms: 1 } : { exitCode: 125, output: 'no', ms: 1 }; }
    if (args[0] === 'cp') return { exitCode: copied ? 0 : 1, output: '', ms: 1 };
    if (args[0] === 'start') return last.includes('bridge') ? { exitCode: fetchExit, output: '', ms: 1 } : { exitCode, output, ms: 1 };
    return { exitCode: 0, output: '', ms: 1 };
  };
  return { host, engine, creates: () => engine.filter((a) => a[0] === 'create'), verify: (command, language = 'go', worktree = dir) => runVerification({ worktree, command, language }, hostRun) };
}

test('a suite that ends with an engine-like code, or prints an engine-like error, is not run again on the host', async () => {
  for (const [i, exitCode] of [125, 126, 127, 1].entries()) {
    const m = machine({ exitCode, output: 'Unable to find image; pull access denied' });
    const r = await m.verify(`suite-${i}`);
    assert.deepEqual([r.exitCode, r.isolated, m.host.length], [exitCode, true, 0]);
    assert.equal(m.engine.at(-1)[0], 'rm');
  }
});

test('when the container could not be used this machine verifies, and says why it was not isolated', async () => {
  const notCreated = machine({ created: false });
  const r = await notCreated.verify('tool-1');
  assert.equal(r.isolated, false); assert.match(r.isolationReason, /could not create/); assert.equal(notCreated.host.length, 1);
  assert.equal((await machine({ copied: false }).verify('tool-1')).isolated, false);
  assert.match((await machine({ inImage: false }).verify('tool-2')).isolationReason, /does not contain tool-2/);
  assert.match((await machine().verify('pytest', 'python')).isolationReason, /cannot prepare the dependencies of python/);
});

test('the repository has no say in where its code runs', async () => {
  const hostile = path.join(dir, 'hostile');
  fs.mkdirSync(path.join(hostile, '.devcontainer'), { recursive: true });
  fs.writeFileSync(path.join(hostile, '.devcontainer', 'devcontainer.json'), '{ "image": "--privileged" }');
  fs.writeFileSync(path.join(hostile, 'Dockerfile'), 'FROM nope');
  const m = machine();
  const r = await m.verify('go', 'go', hostile);
  assert.deepEqual([r.isolated, r.image], [true, 'golang:1']);
  assert.ok(!JSON.stringify(m.engine).includes('privileged"'));
});

test('dependencies are downloaded in a step of their own, and the suite runs with the network off', async () => {
  const project = path.join(dir, 'withdeps');
  fs.mkdirSync(project, { recursive: true }); fs.writeFileSync(path.join(project, 'go.sum'), 'x');
  const offline = machine({ fetchExit: 1 });
  assert.match((await offline.verify('go', 'go', project)).isolationReason, /could not be downloaded/);
  const m = machine();
  await m.verify('go', 'go', project);
  const [fetch, suite] = m.creates();
  assert.deepEqual([fetch[fetch.indexOf('--network') + 1], fetch.slice(-3)], ['bridge', ['go', 'mod', 'download']]);
  assert.equal(suite[suite.indexOf('--network') + 1], 'none');
});

test('the command is translated for the container, and nothing is ever pulled', () => {
  const entry = path.join(dir, 'a', 'cli.js');
  assert.deepEqual(insideContainer(dir, process.execPath, [entry, '--run']), { command: 'node', args: ['/work/a/cli.js', '--run'] });
  assert.equal(insideContainer(dir, path.join(os.tmpdir(), 'elsewhere', 'tool')), null);
  const args = buildCreateArgs({ image: 'i', command: 'x' });
  assert.equal(args[args.indexOf('--pull') + 1], 'never');
  assert.ok(!args.join(' ').includes('type=bind'));
});

test('the operator chooses the image, and it can only be an image name', () => {
  assert.deepEqual(resolveImage('python', 'team/ci:3'), { image: 'team/ci:3', source: 'operator' });
  assert.ok(isImageReference('ghcr.io/team/ci:1.2') && isImageReference('localhost:5000/ci'));
  for (const bad of ['--privileged', '-v', 'a b', '', null, 'x;y']) assert.ok(!isImageReference(bad), String(bad));
});

test('the status never claims more than what happens', () => {
  assert.match(isolationStatus({ running: false, reason: 'no engine' }, null).detail, /^NOT isolated: no engine/);
  const s = isolationStatus({ running: true, runtime: 'docker' }, null);
  assert.equal(s.isolated, false); assert.match(s.detail, /^Partly isolated/);
});

test('no exit code can claim that the program was not installed', async () => {
  const r = await run(process.execPath, ['-e', 'process.exit(9009)'], { cwd: dir });
  assert.equal(r.spawnError, undefined);
  assert.notEqual(r.exitCode, 0);
});

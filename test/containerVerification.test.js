import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeProjectDb, initCoreSchema, openProjectDb } from '../src/db.js';
import { buildCreateArgs, insideContainer, isImageReference, isolationStatus, resolveImage, runVerification, setIsolationRequired } from '../src/sandbox/container.js';
import { setEngineForTests } from '../src/core/containerEngine.js';
import { run } from '../src/sandbox/worktree.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-verify-'));
test.after(() => { setEngineForTests(null); closeProjectDb(); fs.rmSync(dir, { recursive: true, force: true }); });

/** A stand-in for the engine and the host: records what was launched, answers as told. */
function machine({ created = true, copied = true, exitCode = 0, output = '', inImage = true, fetchExit = 0, report = null } = {}) {
  setEngineForTests({ running: true, runtime: 'docker', bin: '/engine' });
  const host = [];
  const engine = [];
  let last = null;
  const hostRun = async (cmd, args) => {
    if (cmd !== '/engine') { host.push(cmd); return { exitCode: 0, output: 'host', ms: 1 }; }
    engine.push(args);
    if (args[0] === 'run') return { exitCode: inImage ? 0 : 127, output: '', ms: 1 };
    if (args[0] === 'create') { last = args; return created ? { exitCode: 0, output: 'a'.repeat(64), ms: 1 } : { exitCode: 125, output: 'no', ms: 1 }; }
    if (args[0] === 'cp') {
      if (args[1].startsWith('a') && report) report(args[2]);
      return { exitCode: copied ? 0 : 1, output: '', ms: 1 };
    }
    if (args[0] === 'start') return last.includes('bridge') ? { exitCode: fetchExit, output: '', ms: 1 } : { exitCode, output, ms: 1 };
    return { exitCode: 0, output: '', ms: 1 };
  };
  return { host, engine, creates: () => engine.filter((a) => a[0] === 'create'), verify: (command, language = 'go', worktree = dir, more = {}) => runVerification({ worktree, command, language, ...more }, hostRun) };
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
  assert.match((await machine({ inImage: false }).verify('tool-2')).isolationReason, /does not contain tool-2/);
  assert.match((await machine().verify('pytest', 'python')).isolationReason, /cannot prepare the dependencies of python/);
});

test('an image downloaded after a no is found, without starting ISL again', async () => {
  assert.equal((await machine({ inImage: false }).verify('late')).isolated, false);
  assert.equal((await machine().verify('late')).isolated, true);
  const again = machine({ inImage: false });
  assert.deepEqual([(await again.verify('late')).isolated, again.engine.some((a) => a[0] === 'run')], [true, false], 'a yes is not asked twice');
});

test('what a program says is read without its colours', async () => {
  const r = await run(process.execPath, ['-e', "console.log('\\x1b[1;35mSyntaxError\\x1b[0m: never closed')"], { cwd: dir });
  assert.equal(r.output, 'SyntaxError: never closed');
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

test('nothing the project controls can send its suite to this machine', async () => {
  const project = path.join(dir, 'escaping');
  fs.mkdirSync(project, { recursive: true }); fs.writeFileSync(path.join(project, 'go.sum'), 'a module that does not exist');
  // A dependency that cannot be downloaded, and a tree that cannot be copied: both are written by the change.
  for (const m of [machine({ fetchExit: 1 }), machine({ copied: false })]) {
    const r = await m.verify('go', 'go', project);
    assert.deepEqual([r.isolated, r.exitCode, m.host.length], [true, 1, 0]);
  }
});

test('"isolated or not at all" runs nothing on this machine', async () => {
  openProjectDb(path.join(dir, 'strict.sqlite'));
  initCoreSchema();
  setIsolationRequired(true);
  const m = machine();
  const r = await m.verify('pytest', 'python');
  assert.deepEqual([r.refused, r.spawnError, r.isolated, m.host.length], [true, true, false, 0]);
  assert.equal((await machine().verify('go')).isolated, true);
  setIsolationRequired(false);
  assert.equal((await machine().verify('pytest', 'python')).refused, undefined);
});

test('a report comes back from the container as plain files only', async () => {
  const out = path.join(dir, 'report');
  fs.mkdirSync(out, { recursive: true });
  const m = machine({ report: (to) => {
    fs.writeFileSync(path.join(to, 'cover.out'), 'mode: set');
    try { fs.symlinkSync(dir, path.join(to, 'link'), 'junction'); } catch { /* not allowed here */ }
  } });
  await m.verify('go', 'go', dir, { args: ['test', `-coverprofile=${path.join(out, 'cover.out')}`], out });
  assert.ok(m.creates().at(-1).includes('-coverprofile=/isl-report/cover.out'));
  assert.deepEqual(fs.readdirSync(out), ['cover.out']);
  assert.ok(fs.existsSync(dir), 'removing a link must not remove what it points to');
});

test('dependencies are downloaded in a step of their own, and the suite runs with the network off', async () => {
  const project = path.join(dir, 'withdeps');
  fs.mkdirSync(project, { recursive: true }); fs.writeFileSync(path.join(project, 'go.sum'), 'x');
  const m = machine();
  await m.verify('go', 'go', project);
  const [fetch, suite] = m.creates();
  assert.deepEqual([fetch[fetch.indexOf('--network') + 1], fetch.slice(-3)], ['bridge', ['go', 'mod', 'download']]);
  assert.equal(suite[suite.indexOf('--network') + 1], 'none');
  // The suite reads the packages and cannot change them for the next run.
  const mount = (a) => a[a.indexOf('--mount') + 1];
  assert.ok(!mount(fetch).includes('readonly')); assert.match(mount(suite), /,readonly$/);
});

test('the command is translated for the container, and nothing is ever pulled', () => {
  const entry = path.join(dir, 'a', 'cli.js');
  assert.deepEqual(insideContainer(dir, process.execPath, [entry, '--run']), { command: 'node', args: ['/work/a/cli.js', '--run'] });
  assert.equal(insideContainer(dir, path.join(os.tmpdir(), 'elsewhere', 'tool')), null);
  // The wrapper of Windows is the script beside it, in there.
  // Without it the check fails in there: the project cannot send itself to this machine by leaving a file out.
  assert.deepEqual(insideContainer(dir, path.join(dir, 'mvnw.cmd'), ['test']), { command: 'sh', args: ['/work/mvnw', 'test'] });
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

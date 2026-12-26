import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngineProbe as realProbe } from '../src/core/containerEngine.js';
import { isolationStatus } from '../src/sandbox/container.js';

// The names are resolved to absolute paths first; these tests are about what happens after that.
const createEngineProbe = (o) => realProbe({ resolve: (bin) => bin, ...o });

const enoent = () => Object.assign(new Error('spawn docker ENOENT'), { code: 'ENOENT' });
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

test('reading the status never waits for the container daemon', () => {
  const slow = deferred(); // a `docker info` that has not answered yet
  const probe = createEngineProbe({ run: () => slow.promise });
  const t0 = performance.now();
  const s = probe.snapshot();
  assert.ok(performance.now() - t0 < 50, 'snapshot() must return at once');
  assert.equal(s.running, false);
  assert.equal(s.pending, true, 'and it must say it does not know yet, rather than claim there is no engine');
  slow.resolve('29.0.0');
});

test('concurrent readers share one probe instead of starting one each', async () => {
  let calls = 0;
  const probe = createEngineProbe({ run: async () => { calls++; return '29.0.0'; } });
  probe.snapshot(); probe.snapshot();
  await Promise.all([probe.refresh(), probe.refresh()]);
  assert.equal(calls, 1);
  assert.equal(probe.snapshot().running, true);
  assert.equal(probe.snapshot().version, '29.0.0');
});

test('a stale value is served while a new one is fetched', async () => {
  let clock = 0; let version = '1';
  const probe = createEngineProbe({ run: async () => version, ttlMs: 1000, now: () => clock });
  await probe.refresh();
  clock = 5000; version = '2';
  assert.equal(probe.snapshot().version, '1', 'the last known answer, immediately');
  await probe.refresh();
  assert.equal(probe.snapshot().version, '2');
});

test('not installed, not running and too slow are three different answers', async () => {
  const none = await createEngineProbe({ run: async () => { throw enoent(); } }).refresh();
  assert.equal(none.installed, false);

  const down = await createEngineProbe({ run: async () => { throw Object.assign(new Error('x'), { stderr: 'Cannot connect to the Docker daemon' }); } }).refresh();
  assert.deepEqual([down.installed, down.running], [true, false]);
  assert.match(down.reason, /not reachable/);

  const slow = await createEngineProbe({ run: async () => { throw Object.assign(new Error('x'), { killed: true }); } }).refresh();
  assert.match(slow.reason, /did not answer/);
});

test('an engine that answers without a server version is not running', async () => {
  const s = await createEngineProbe({ run: async () => '  \n' }).refresh();
  assert.equal(s.running, false);
});

test('a recent yes is reused, a no is always asked again', async () => {
  let calls = 0; let up = false;
  const probe = createEngineProbe({ run: async () => { calls++; return up ? '29' : ''; } });
  await probe.current(); await probe.current();
  assert.equal(calls, 2, 'the engine was down: ask again each time');
  up = true;
  await probe.current(); await probe.current(); await probe.current();
  assert.equal(calls, 3, 'the engine is up: one more probe, then reuse it');
});

test('podman is used only when docker is absent', async () => {
  const seen = [];
  const s = await createEngineProbe({ run: async (bin) => { seen.push(bin); if (bin !== 'podman') throw enoent(); return '5.0'; } }).refresh();
  assert.equal(s.runtime, 'podman');
  assert.equal(seen.at(-1), 'podman');
});

test('isolation is never claimed while verification runs on the host', () => {
  // `runVerification()` has no caller: every test and syntax check runs on this machine. The status
  // used to say "verification runs in a docker container ... network off" as soon as Docker was up.
  const s = isolationStatus({ installed: true, running: true, runtime: 'docker', version: '29.0.0' });
  assert.equal(s.isolated, false);
  assert.equal(s.engineAvailable, true);
  assert.match(s.detail, /NOT isolated/);
});

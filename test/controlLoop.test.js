import { after, afterEach, before, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tempDir } from './tempDir.js';

/**
 * The control of the loop: one run at a time, whoever asks; a run that hangs is noticed and a run that does not end is
 * said out loud; the runs asked to start again are seen, can be forgotten and survive a restart of the server.
 */
const { iteration } = await import('../src/config.js');
const { listNotifications } = await import('../src/db_iteration.js');
const { closeProjectDb, db, getSetting, initCoreSchema, openProjectDb, setSetting } = await import('../src/db.js');
const { bus, emit, pulse } = await import('../src/bus.js');
const { controller } = await import('../src/core/controller.js');
const { leadershipStatus, WORKER_ID } = await import('../src/core/workQueue.js');

const ROLE = 'iteration-loop';
const later = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const untilStopped = (signal) => new Promise((resolve) => { signal.addEventListener('abort', () => resolve({ status: 'interrupted', why: signal.reason }), { once: true }); });
const { restart, runOnce } = controller;

iteration.maxMinutes = 2;
before(() => { openProjectDb(path.join(tempDir('control'), 'p.sqlite')); initCoreSchema(); });
after(() => closeProjectDb());
afterEach(() => {
  controller.restart = restart;
  controller.runOnce = runOnce;
  controller.onStuck = null;
  controller.stop();
  controller.setWaiting([]);
  db.prepare('DELETE FROM leadership').run();
});

test('a run asked for by hand holds the role while it works and gives it back at the end', async () => {
  const going = controller._execute(untilStopped, 'run');
  assert.equal(leadershipStatus(ROLE).holder, WORKER_ID);
  controller.stop();
  assert.equal(leadershipStatus(ROLE).holder, WORKER_ID, 'stopping the loop does not take the branch from the run that is writing on it');
  controller.cancel();
  assert.equal((await going).status, 'interrupted');
  assert.equal(leadershipStatus(ROLE).holder, null);
});

test('with another ISL at work on the project nothing starts here, by hand either', async () => {
  db.prepare('INSERT INTO leadership (role, holder, lease_until, since) VALUES (?, ?, ?, ?)').run(ROLE, 'another-machine:1:x', Date.now() + 60_000, Date.now());
  let began = false;
  assert.deepEqual(await controller._execute(() => { began = true; }, 'run'), { busy: true, leader: 'another-machine:1:x' });
  assert.equal(began, false);
  assert.equal(controller.state().running, false);
});

test('only what the run itself does says that it is alive', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const minute = 60_000;
  let tell;
  const going = controller._execute((signal) => { tell = { word: () => pulse(), step: () => emit('iteration.phase', { phase: 'plan' }) }; return untilStopped(signal); }, 'run');
  // From outside the run: the managers and the assistant never stop talking.
  for (let i = 0; i < 6; i++) { emit('manager.note', {}); t.mock.timers.tick(minute / 3); }
  const r = await going;
  assert.equal(r.why.name, 'Stalled');
  assert.ok(tell);
});

test('a run that says something now and then is left alone, however long it takes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let end;
  const words = [];
  const going = controller._execute(async (signal) => {
    let stopped = false;
    signal.addEventListener('abort', () => { stopped = true; });
    for (let i = 0; i < 8; i++) { await new Promise((r) => { words.push(r); }); pulse(); }
    end = stopped;
    return { status: 'committed' };
  }, 'run');
  for (let i = 0; i < 8; i++) { t.mock.timers.tick(60_000); words[i](); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); }
  assert.equal((await going).status, 'committed');
  assert.equal(end, false);
});

test('a run that does not end after it was stopped is said, and the server starts again where it can', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let finish;
  const said = [];
  controller.onStuck = (why) => said.push(why);
  const going = controller._execute(() => new Promise((r) => { finish = r; }), 'run');
  controller.cancel();
  assert.equal(controller.state().stuck, null, 'it has some time to put things in order');
  t.mock.timers.tick(6 * 60_000);
  assert.deepEqual(said, ['a run did not end']);
  assert.equal(controller.state().stuck.label, 'run');
  assert.match(listNotifications(5)[0].title, /does not end/);
  finish({ status: 'interrupted' });
  await going;
  assert.equal(controller.state().stuck, null, 'in the end it ended');
});

test('the runs that start again are in a queue that is seen, says how each one went, and can be forgotten', async () => {
  const done = [];
  const heard = new Promise((r) => { bus.once('control.restart_all_done', r); });
  let release;
  controller.restart = (id) => controller._execute(async () => {
    if (id === 1) await new Promise((r) => { release = r; });
    done.push(id);
    return { status: id === 2 ? 'rolled_back' : 'committed' };
  }, `restart of #${id}`);
  assert.equal(controller.restartMany([1, 2, 2, 3, 4]).queued, 4);
  assert.equal(controller.restartMany([3]).queued, 0, 'it is already there');
  await later();
  assert.deepEqual(controller.state().waiting, [1, 2, 3, 4]);
  assert.deepEqual(getSetting('control.waitingRestarts'), [1, 2, 3, 4], 'written down: a restart of the server goes on with it');
  controller.setWaiting([1, 2, 3]);
  release();
  const { count, how } = await heard;
  assert.deepEqual([count, how], [3, { committed: [1, 3], rolled_back: [2] }]);
  assert.deepEqual(done, [1, 2, 3]);
  assert.deepEqual(controller.forgetWaiting(), { forgotten: 0 });
});

test('who stops the loop does not want the runs that are waiting either, now or after a restart', async () => {
  controller.restart = async () => ({ busy: true, leader: 'another' });
  controller.restartMany([1, 2]);
  await later();
  controller.stop({ persist: false });
  assert.deepEqual(getSetting('control.waitingRestarts'), [1, 2], 'a server that goes off for a moment keeps them');
  controller.stop();
  assert.deepEqual([controller.state().waiting, getSetting('control.waitingRestarts')], [[], []]);
});

test('what was waiting when the server went off starts again with it', async () => {
  setSetting('control.waitingRestarts', [7]);
  const done = [];
  controller.restart = async (id) => { done.push(id); return { status: 'committed' }; };
  controller.takeUpWaiting();
  await later();
  assert.deepEqual(done, [7]);
  assert.deepEqual(getSetting('control.waitingRestarts'), []);
});

test('changing the pause does not start a run nor say that the loop is off', () => {
  let runs = 0;
  controller.runOnce = async () => { runs++; return { status: 'empty' }; };
  controller.start();
  const began = runs;
  const heard = [];
  const listen = (e) => { if (e.type === 'control.loop') heard.push(e.running); };
  bus.on('event', listen);
  controller.setInterval(120);
  bus.off('event', listen);
  assert.deepEqual([runs - began, heard, getSetting('loopDesired'), controller.looping], [0, [], true, true]);
});

test('started again while a run is ending, the loop goes on as soon as it has ended', async () => {
  let runs = 0;
  controller.runOnce = async () => { runs++; return { status: 'empty' }; };
  controller.start();
  await later();
  const began = runs;
  const going = controller._execute(untilStopped, 'run');
  controller.restartLoop();
  assert.equal(runs, began, 'one run at a time');
  await going;
  await later(20);
  assert.equal(runs, began + 1, 'without waiting for the whole pause');
});

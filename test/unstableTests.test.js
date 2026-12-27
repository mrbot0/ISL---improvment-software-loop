import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { openProjectDb, db } from '../src/db.js';
import { listFeatures } from '../src/db_iteration.js';
import { excusedFailures, listFlakyTests, noteFlakyTests, releaseFlakyTest, releaseRepaired, setQuarantine } from '../src/iteration/flaky.js';
import { failingTests, fileOfTest } from '../src/iteration/failingTests.js';
import { tempDir } from './tempDir.js';

before(() => { openProjectDb(path.join(tempDir('flaky'), 'p.sqlite')); });
beforeEach(() => { db.exec('DELETE FROM flaky_tests; DELETE FROM features; DELETE FROM settings;'); });

const at = { project: 'web', suite: 'vitest' };
const OPEN = 'src/desk.test.js > desk > opens';
const SHUT = 'src/desk.test.js > desk > shuts';
const failed = (...names) => `${names.map((n) => ` FAIL  ${n}`).join('\n')}\n\n Test Files  1 failed (1)\n      Tests  ${names.length} failed | 4 passed (9)\n`;

test('each runner is read in its own words, and a list with something missing is not the whole story', () => {
  const read = (runner, out) => failingTests(runner, out);
  assert.deepEqual(read('vitest', failed(OPEN)), { names: [OPEN], complete: true });
  assert.equal(read('vitest', failed(OPEN).replace('1 failed | 4', '2 failed | 4')).complete, false, 'two failed and one is named');
  assert.equal(read('vitest', `${failed(OPEN)}\nUnhandled Errors\n`).complete, false);
  assert.deepEqual(read('jest', '  ● desk › opens\n\n  boom\n\nTests:       1 failed, 3 passed, 4 total\n'), { names: ['desk › opens'], complete: true });
  assert.deepEqual(read('pytest', 'FAILED tests/test_desk.py::test_open - AssertionError\n=== 1 failed, 3 passed in 0.1s ===\n'), { names: ['tests/test_desk.py::test_open'], complete: true });
  assert.deepEqual(read('go', '--- FAIL: TestOpen (0.01s)\nFAIL\n'), { names: ['TestOpen'], complete: true });
  assert.deepEqual(read('node-test', '✖ opens (3.2ms)\nℹ fail 1\n✖ failing tests:\n✖ opens (3.2ms)\n'), { names: ['opens'], complete: true });
  assert.deepEqual(read('something-else', 'FAILED x'), { names: [], complete: false });
  assert.equal(fileOfTest(OPEN, 'vitest'), 'src/desk.test.js');
  assert.equal(fileOfTest('tests/test_desk.py::test_open', 'pytest'), 'tests/test_desk.py');
  for (const none of ['desk › opens', 'com.shop.DeskTest.opens', 'DeskTest > opens()', 'Shop.Tests.DeskTest.Opens', 'README.md > x']) assert.equal(fileOfTest(none, 'vitest'), null, none);
  for (const [name, runner] of [['com.shop.DeskTest.go', 'maven'], ['desk.js > opens', 'node-test'], ['Desk.dart opens', 'flutter']]) assert.equal(fileOfTest(name, runner), null, 'this runner does not say the file');
  assert.equal(fileOfTest('web/specs/desk.js > opens', 'vitest'), 'web/specs/desk.js', 'a file is a file wherever it is kept');
});

test('a test seen unstable twice no longer stops a change, and repairing it goes on the list', () => {
  assert.deepEqual(noteFlakyTests({ ...at, names: [OPEN] }), []);
  assert.equal(excusedFailures({ ...at, output: failed(OPEN) }), null, 'once can be the machine');
  assert.deepEqual(noteFlakyTests({ ...at, names: [OPEN] }), [OPEN]);
  assert.deepEqual(excusedFailures({ ...at, output: failed(OPEN) }), [OPEN]);
  assert.equal(excusedFailures({ ...at, output: failed(OPEN, SHUT) }), null, 'the other failure is real');
  assert.equal(excusedFailures({ project: 'api', suite: 'vitest', output: failed(OPEN) }), null);
  assert.equal(excusedFailures({ ...at, output: failed(OPEN), changedPaths: ['web/src/desk.test.js'] }), null, 'who edits a test has to make it pass');
  assert.equal(listFlakyTests()[0].excused, 1);
  assert.match(listFeatures({ limit: 5 })[0].title, /^Stabilise the unstable test: src\/desk\.test\.js/);
});

test('many at once are the machine, not the tests', () => {
  const many = Array.from({ length: 6 }, (_, i) => `a.test.js > t${i}`);
  noteFlakyTests({ ...at, names: many });
  noteFlakyTests({ ...at, names: many });
  assert.deepEqual(listFlakyTests(), []);
});

test('a test decides again when somebody says so, when its file is repaired, or when the rule is off', () => {
  const twice = () => { noteFlakyTests({ ...at, names: [OPEN] }); noteFlakyTests({ ...at, names: [OPEN] }); };
  twice();
  assert.equal(releaseFlakyTest(listFlakyTests()[0].id), true);
  assert.equal(excusedFailures({ ...at, output: failed(OPEN) }), null);
  twice();
  assert.deepEqual(releaseRepaired(['web/src/other.js']), []);
  assert.deepEqual(releaseRepaired(['web/src/desk.test.js']), [OPEN]);
  twice();
  setQuarantine(false);
  assert.equal(excusedFailures({ ...at, output: failed(OPEN) }), null);
  assert.equal(releaseFlakyTest(999), false);
});

test('a test whose file the runner does not say is judged whenever a test of that project was edited', () => {
  const web = { project: 'web', suite: 'jest' };
  const out = '  ● desk › opens\n\n  boom\n\nTests:       1 failed, 3 passed, 4 total\n';
  setQuarantine(true);
  for (let i = 0; i < 2; i++) noteFlakyTests({ ...web, names: ['desk › opens'] });
  assert.deepEqual(excusedFailures({ ...web, output: out, changedPaths: ['web/src/desk.js', 'api/test/x.test.js'] }), ['desk › opens']);
  assert.equal(excusedFailures({ ...web, output: out, changedPaths: ['web/src/desk.test.js'] }), null, 'it may be this one');
  assert.deepEqual(releaseRepaired(['api/test/x.test.js']), []);
  assert.deepEqual(releaseRepaired(['web/src/desk.test.js']), ['desk › opens']);
  // A class name is not the path of a file.
  const jvm = { project: '.', suite: 'maven' };
  const said = '[ERROR]   com.shop.DeskTest.opens:12 boom\n[ERROR] Tests run: 4, Failures: 1, Errors: 0, Skipped: 0\n';
  for (let i = 0; i < 2; i++) noteFlakyTests({ ...jvm, names: ['com.shop.DeskTest.opens'] });
  assert.deepEqual(excusedFailures({ ...jvm, output: said, changedPaths: ['src/main/java/com/shop/Desk.java'] }), ['com.shop.DeskTest.opens']);
  assert.equal(excusedFailures({ ...jvm, output: said, changedPaths: ['src/test/java/com/shop/DeskTest.java'] }), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findTestFile, isTestPath, testPathFor } from '../src/iteration/implementer.js';
import { mayMoveTest, testMark } from '../src/iteration/testMoves.js';

/**
 * Where a test file lives beside its source.
 *
 * The planner now states, per candidate, whether a test file already exists — the fact that stops it
 * proposing "add unit tests for X" against files that have them. That check is only as good as this
 * mapping: get the path wrong and every file looks untested, which is exactly the state that
 * produced eleven wasted agent turns.
 *
 * Verified against the real backlog when this landed: 3 of the next 10 candidates were correctly
 * identified as already having tests, including the file that had failed nine runs in a row.
 */

test('a plain source file maps to __tests__ beside it', () => {
  assert.equal(testPathFor('backend/server/lib/crypto.js'), 'backend/server/lib/__tests__/crypto.test.js');
});

test('a JSX component keeps its extension', () => {
  // `.test.js` beside a `.jsx` component would not be picked up by a JSX-aware runner config.
  assert.equal(testPathFor('frontend/app/pages/Login.jsx'), 'frontend/app/pages/__tests__/Login.test.jsx');
  assert.equal(testPathFor('src/Button.tsx'), 'src/__tests__/Button.test.tsx');
});

test('.mjs, .cjs and .ts collapse to .test.js', () => {
  assert.equal(testPathFor('lib/util.mjs'), 'lib/__tests__/util.test.js');
  assert.equal(testPathFor('lib/util.cjs'), 'lib/__tests__/util.test.js');
  assert.equal(testPathFor('lib/util.ts'), 'lib/__tests__/util.test.js');
});

test('a file at the repo root still resolves', () => {
  // Without the `.` branch this produced `/__tests__/…`, an absolute path that exists nowhere —
  // so a root-level file would always read as untested.
  assert.equal(testPathFor('index.js'), './__tests__/index.test.js');
});

test('backslashes are normalised', () => {
  // Paths reach this from git, from the DB and from Windows APIs; only one of those uses forward
  // slashes, and a mismatched separator makes the existence check silently false.
  assert.equal(testPathFor('backend\\server\\lib\\crypto.js'), 'backend/server/lib/__tests__/crypto.test.js');
});

test('a name containing a dot is not truncated at it', () => {
  assert.equal(testPathFor('lib/api.v2.js'), 'lib/__tests__/api.v2.test.js');
});

test('every other language gets the place its own tools look in', () => {
  assert.equal(testPathFor('rates/tax.go'), 'rates/tax_test.go');
  assert.equal(testPathFor('lending/rates.py'), 'lending/test_rates.py');
  assert.equal(testPathFor('lib/rates.rb'), 'spec/rates_spec.rb');
  assert.equal(testPathFor('src/main/java/desk/Loan.java'), 'src/test/java/desk/LoanTest.java');
  assert.equal(testPathFor('Desk/Loan.cs'), 'Desk/LoanTests.cs');
});

test('an existing test is found wherever the project keeps it', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-testpath-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const f of ['tests/test_rates.py', 'rates/tax_test.go', 'src/test/java/desk/LoanTest.java', 'lib/__tests__/crypto.test.js', 'pkg/test/util.test.js', 'test/index.test.js', 'src/contest.js']) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), '');
  }
  assert.equal(findTestFile(root, 'src/lending/rates.py'), 'tests/test_rates.py');
  assert.equal(findTestFile(root, 'rates/tax.go'), 'rates/tax_test.go');
  assert.equal(findTestFile(root, 'src/main/java/desk/Loan.java'), 'src/test/java/desk/LoanTest.java');
  assert.equal(findTestFile(root, 'lib/crypto.js'), 'lib/__tests__/crypto.test.js');
  assert.equal(findTestFile(root, 'pkg/src/util.js'), 'pkg/test/util.test.js');
  assert.equal(findTestFile(root, 'src/desk/index.js'), null, 'the test of another index.js is not the test of this one');
  assert.equal(findTestFile(root, 'src/con.js'), null);
  // A project with a tests/ folder gets its new test there.
  assert.equal(testPathFor('src/lending/fines.py', root), 'tests/test_fines.py');
});

test('a test file is recognised in any language, and ordinary names are not', () => {
  for (const f of ['a/test_x.py', 'a/x_test.go', 'spec/x_spec.rb', 'a/LoanTest.java', 'a/__tests__/x.js', 'tests/x.rs', 'a/x.spec.ts']) assert.ok(isTestPath(f), f);
  for (const f of ['src/contest.js', 'src/latest.py', 'src/attestation/x.go', 'src/Protest.java']) assert.ok(!isTestPath(f), f);
});

test('the mark of a test is what its suite looks for', () => {
  const marks = { 'tests/test_x.py': 'test_', 'x.spec.py': '', 'a/conftest.py': 'conftest.py', 'a/x_test.go': '_test', 'a/LoanTest.java': 'Test', 'a/LoanTests.cs': 'Tests', 'a/x.test.ts': '.test', 'src/contest.py': '', 'tests/x.js': '', 'x.test.old.js': '', 'test_x.test.js': '.test', 'pkg/util_test.py': '_test' };
  for (const [file, mark] of Object.entries(marks)) assert.equal(testMark(file), mark, file);
});

test('a test goes only where its suite finds it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moves-'));
  const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
  for (const f of ['test/price.test.js', 'src/a.test.js', 'tests/test_x.py', 'pkg/one.js', 'pkg/util_test.go', 'tests/unit/test_y.py', 'src/test/java/LoanTest.java', 'src/main/java/Loan.java', 'test/price.js', 'test/helpers/setup.js', 'test/fixtures/old.test.js', 'app/pages/x.test.js']) {
    fs.mkdirSync(path.join(root, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), '');
  }
  git('init', '-q'); git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x');
  fs.writeFileSync(path.join(root, 'pkg/new.test.js'), ''); // written now: it says nothing about where the suite looks
  const may = (from, to) => mayMoveTest(root, from, to);
  for (const to of ['test/cost.test.js', 'src/price.test.js']) assert.ok(may('test/price.test.js', to), to);
  for (const to of ['test/price.spec.js', 'test/price.test.old.js', 'test/price.js', 'pkg/price.test.js', 'test/money/price.test.js', 'test/_price.test.js', 'test/fixtures/price.test.js', 'test/node_modules/price.test.js', 'test/.old/price.test.js', 'price.test.ts']) {
    assert.ok(!may('test/price.test.js', to), to);
  }
  for (const to of ['tests/x.spec.py', 'tests/conftest.py', 'tests/x_test.py']) assert.ok(!may('tests/test_x.py', to), to);
  assert.ok(may('tests/test_x.py', 'tests/unit/test_x.py'));
  for (const to of ['windows', 'sparc64', 'zos', 'whatever']) assert.ok(!may('pkg/util_test.go', `pkg/util_${to}_test.go`), to);
  assert.ok(may('pkg/util_test.go', 'pkg/cost_test.go'));
  assert.ok(may('pkg/asm_amd64_test.go', 'pkg/sum_amd64_test.go'));
  assert.ok(!may('pkg/asm_amd64_test.go', 'pkg/asm_windows_amd64_test.go'));
  assert.ok(may('test/price.test.js', 'app/pages/price.test.js'));
  // Only the folder says that these are tests, so no other folder is known to be as good.
  assert.ok(may('test/price.js', 'test/cost.js'));
  assert.ok(!may('test/price.js', 'test/helpers/price.js'));
  assert.ok(!may('src/test/java/LoanTest.java', 'src/main/java/LoanTest.java'));
  fs.rmSync(root, { recursive: true, force: true });
});

import fs from 'node:fs';
import path from 'node:path';
import { isTestPath } from '../core/projectRoots.js';
import { getSetting, setSetting } from '../db.js';
import { runSuite } from '../sandbox/runSuite.js';
import { gitAsync } from '../sandbox/worktree.js';
import { testFileCommand, toolMissing } from './langRunners.js';
import { testMark } from './testMoves.js';

/**
 * THE TESTS THAT SPEAK OF A CHANGE, BEFORE ALL THE OTHERS.
 *
 * A suite of ten minutes says after ten minutes that the function just written returns the wrong thing, and the test
 * that knows it takes one second. So where the whole suite is slow, the few test files that name what was changed run
 * first. One that fails is an answer, and the rest can wait; when they pass, everything runs as always.
 */

const SLOW_MS = 20_000; // below this, running everything once is quicker than running anything twice
const AT_MOST = 4;
const TIMES = 'tests.times';
const known = () => { try { return getSetting(TIMES, {}) || {}; } catch { return {}; } }; // no project open: nothing is known
const keyOf = (dir, suite) => `${dir}|${suite.id}`;

/** How long the whole suite took the last time it passed: the only way to know whether it is a slow one. */
export function noteFullRun(dir, suite, ms) {
  const times = known();
  if (Math.abs((times[keyOf(dir, suite)] ?? 0) - ms) > 1000) try { setSetting(TIMES, { ...times, [keyOf(dir, suite)]: Math.round(ms) }); } catch { /* the same */ }
}
const fullRun = (dir, suite) => known()[keyOf(dir, suite)] ?? 0;

/** The name other files know this one by: `cart` for `src/cart.js`, `orders` for `orders/index.js`. */
function nameOf(file) {
  const stem = path.posix.basename(file).replace(/\.[^.]+$/, '');
  return /^(index|mod|__init__|main)$/.test(stem) ? path.posix.basename(path.posix.dirname(file)) : stem;
}

/** The test files nearest to a change, the closest first: those changed with it, those called after it, those that name it. */
export async function testsNear(root, changed, { max = AT_MOST } = {}) {
  const points = new Map();
  const add = (file, n) => points.set(file, (points.get(file) ?? 0) + n);
  for (const f of changed) if (isTestPath(f)) add(f, 100);
  for (const f of changed.filter((c) => !isTestPath(c)).slice(0, 12)) {
    const name = nameOf(f);
    if (name.length < 3) continue;
    const named = await gitAsync(['grep', '-lwF', '--untracked', '-z', '-e', name], root).then((out) => out.split('\0').filter(Boolean), () => []);
    for (const t of named) if (isTestPath(t)) add(t, path.posix.basename(t).toLowerCase().includes(name.toLowerCase()) ? 10 : 1);
  }
  return [...points].sort((a, b) => b[1] - a[1]).map(([f]) => f)
    .filter((f) => testMark(f) && fs.existsSync(path.join(root, f)) && testFileCommand(root, f)) // a helper in the folder of the tests is not a test
    .slice(0, max);
}

/**
 * The first of the nearest tests that fails, when the suite of this project is slow. Null when none does, or when there
 * is no reason to look: then everything has to run.
 *
 * @param {(run:{file, suite, output}) => Promise<boolean>} really  whether that failure is this change's
 */
export async function nearFailure(root, { dir, suite, changed, really = async () => true }) {
  const full = fullRun(dir, suite);
  if (full < SLOW_MS) return null;
  const until = Date.now() + full / 3;
  for (const file of await testsNear(root, changed)) {
    const one = testFileCommand(root, file);
    if (one.id !== suite.id || one.cwd !== suite.cwd) continue;
    const res = await runSuite(root, one);
    if (!toolMissing(res) && res.exitCode !== 0 && await really({ file, suite: one, output: res.output || '' })) return { file, suite: one, ...res };
    if (Date.now() > until) break;
  }
  return null;
}

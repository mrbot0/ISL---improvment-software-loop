import fs from 'node:fs';
import path from 'node:path';
import { runSuite } from '../sandbox/runSuite.js';
import { toolMissing } from '../iteration/langRunners.js';

/** The mark of an exercise, from the files the agent left. The code is not trusted: it runs where the suites of a change run. */

const runTest = (root, file) => runSuite(root, { id: 'node-test', bin: process.execPath, args: ['--test', '--test-reporter=tap', file], cwd: root }, { timeoutMs: 60_000 });
const count = (out, word) => Number([...String(out).matchAll(new RegExp(`^# ${word} (\\d+)\\s*$`, 'gm'))].at(-1)?.[1] ?? 0);
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const notRun = (r) => Object.assign(new Error(r.isolationReason ? `the tests could not be run: ${r.isolationReason}` : 'the tests could not be run'), { name: 'NotRun' });

/** @returns {Promise<{mark:number, note:string}>} from 0 to 100 */
export async function markOf(exercise, root, changed) {
  if (!changed.length) return { mark: 0, note: 'it changed nothing' };
  return exercise.mutants ? marksForTests(exercise, root, changed) : marksForCode(exercise, root);
}

async function marksForCode(exercise, root) {
  const file = 'test/unseen.test.js';
  put(root, file, exercise.hidden);
  const all = exercise.hidden.match(/^test\(/gm).length;
  const r = await runTest(root, file);
  if (toolMissing(r)) throw notRun(r);
  const passed = Math.min(all, count(r.output, 'pass'));
  return { mark: Math.round((passed / all) * 100), note: `${passed} of ${all} tests pass` };
}

/** Tests are good when they pass on the right program and fail on the wrong ones. */
async function marksForTests({ mutants, files }, root, changed) {
  const mine = changed.filter((f) => /\.test\.[cm]?js$/.test(f));
  if (!mine.length) return { mark: 0, note: 'it wrote no test' };
  const right = files[mutants.file];
  const passes = async () => {
    for (const f of mine) {
      const r = await runTest(root, f);
      if (toolMissing(r)) throw notRun(r);
      if (r.exitCode !== 0 || !count(r.output, 'pass')) return false;
    }
    return true;
  };
  put(root, mutants.file, right); // whatever it did to the program
  if (!await passes()) return { mark: 0, note: 'its tests fail on the program as it is' };
  let noticed = 0;
  for (const [from, to] of mutants.changes) {
    put(root, mutants.file, right.replace(from, to));
    if (!await passes()) noticed++;
  }
  put(root, mutants.file, right);
  return { mark: Math.round((noticed / mutants.changes.length) * 100), note: `${noticed} of ${mutants.changes.length} errors noticed` };
}

import fs from 'node:fs';
import path from 'node:path';
import { runSuite } from '../sandbox/runSuite.js';
import { put } from '../tools/measure.js';
import { testFileCommand, toolMissing, whyNotRun } from './langRunners.js';

/**
 * Does this test show the defect? It has to fail on the code as it was, and pass on the code as it is now.
 *
 * A test that passes on both proves nothing about the repair: the defect it speaks of was never there, or the test
 * looks somewhere else.
 *
 * @param {Map<string, string|null>} before  every file of the change, as it was: null when it did not exist
 * @returns {{status: 'proved'|'passes_before'|'fails_now'|'not_run', why: string}}
 */
export async function provesRepair(root, before, test, { run = runSuite } = {}) {
  let probe = testFileCommand(root, test);
  if (!probe) return { status: 'not_run', why: `${test} cannot be run on its own here` };
  const code = new Map([...before].filter(([rel]) => rel !== test));
  if (!code.size) return { status: 'not_run', why: 'only the test has changed' };
  const now = new Map([...code.keys()].map((rel) => { const abs = path.join(root, rel); return [rel, fs.existsSync(abs) ? fs.readFileSync(abs) : null]; }));
  const once = async () => {
    let res = await run(root, probe);
    if (toolMissing(res) && probe.alt) { probe = { ...probe, bin: probe.alt, alt: null }; res = await run(root, probe); }
    return res;
  };
  const after = await once();
  if (toolMissing(after)) return { status: 'not_run', why: whyNotRun(after, probe.id) };
  if (after.exitCode !== 0) return { status: 'fails_now', why: `${test} fails on the code as it is now` };
  try {
    put(root, code);
    const was = await once();
    return was.exitCode === 0
      ? { status: 'passes_before', why: `${test} also passes on the code as it was, so it does not show the defect` }
      : { status: 'proved', why: `${test} fails on the code as it was and passes now` };
  } finally {
    put(root, now);
  }
}

import path from 'node:path';
import { run } from './worktree.js';
import { languageOfSuite, runVerification } from './container.js';

/**
 * RUN A TEST SUITE. The only way to do it.
 *
 * The first run of a suite went through the container, while its retries, the comparison with the base
 * commit and the bisect ran it again straight on this machine. A change only had to fail once inside
 * the sandbox to be executed outside it. The coverage measurement did the same.
 *
 * @param {string} worktree  root of the sandbox
 * @param {{id:string, bin:string, args:string[], cwd:string}} suite  from `testCommandFor`
 */
export function runSuite(worktree, suite, { timeoutMs = 300_000, out = null } = {}) {
  return runVerification({
    worktree,
    out,
    projectDir: path.relative(worktree, suite.cwd).replace(/\\/g, '/') || '.',
    command: suite.bin,
    args: suite.args,
    language: languageOfSuite(suite.id),
    timeoutMs,
  }, run).catch((e) => ({ exitCode: -1, spawnError: true, output: String(e.message), ms: 0, isolated: false, isolationReason: e.message }));
}

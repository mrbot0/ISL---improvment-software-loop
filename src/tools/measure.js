import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { projectRoots } from '../core/projectRoots.js';
import { runSuite } from '../sandbox/runSuite.js';
import { createSandbox, git, removeWorktree } from '../sandbox/worktree.js';
import { testFileCommand, toolMissing, whyNotRun } from '../iteration/langRunners.js';

/**
 * How long something takes before a change and after it.
 *
 * The same program runs on the code as it was and on the code as it is now, one after the other and more than once:
 * a machine is never equally busy twice, and two numbers taken apart say more about it than about the change. What
 * the program prints is reported too, because the number that counts is often not a time (the queries made, the
 * rows read).
 */
const ROUNDS = 5;
const BUDGET_MS = 120_000;
const ONE_RUN_MS = 60_000;

const SCRIPTS = {
  js: { id: 'node-test', bin: process.execPath, ext: 'mjs' },
  py: { id: 'pytest', bin: 'python', alt: 'python3', ext: 'py' },
};

/** Is there a file with exactly this name in the commit the copy was made from? When git cannot say, no. */
function inCommit(root, rel) {
  try { return git(['ls-tree', '--name-only', '-z', 'HEAD', '--', rel], root).split('\0').includes(rel); } catch { return false; }
}

const median = (list) => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const lastLine = (out) => String(out || '').trim().split('\n').pop().trim().slice(0, 200);

export function put(root, version) {
  for (const [rel, content] of version) {
    const abs = path.join(root, rel);
    if (content === null) fs.rmSync(abs, { force: true });
    else { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, content); }
  }
}

/**
 * @param {string} root      the copy with the change in it: it is left as it was found
 * @param {Map}    before    each changed file as it was before the change, null when it did not exist
 * @param {object} what      { script, language } a small program of the agent, or { test } a test file of the project
 */
export async function measure(root, before, { script = null, language = 'js', test = null, project = '.' } = {}, { run = runSuite, now = Date.now, tracked = inCommit } = {}) {
  if (!before.size) return 'Nothing has changed yet, so there is no before and after. Make the change first, then measure.';
  let probe;
  let temporary = null;
  if (test) {
    probe = testFileCommand(root, test);
    if (!probe) return `${test} cannot be run on its own here.`;
  } else {
    const kind = SCRIPTS[String(language).toLowerCase().replace(/^javascript$/, 'js').replace(/^python$/, 'py')];
    if (!kind) return 'A script can be in "js" or "py". For another language give the path of a test file in "test".';
    // A Python script runs outside the container that a JavaScript one gets. It is for who changed Python that was already
    // there, whose tests run in the same place: a file the agent has just written opens nothing. The commit says what was
    // there, not what this task remembers, and by its exact name.
    if (kind.ext === 'py' && ![...before.keys()].some((f) => f.endsWith('.py') && tracked(root, f))) return 'You have not changed any Python file of the project. Write the script in "js", or give the path of a test file in "test".';
    if (typeof script !== 'string' || !script.trim()) return 'Give a small program in "script", or the path of a test file in "test".';
    const dir = String(project).replace(/\\/g, '/').replace(/\/+$/, '') || '.';
    if (dir !== '.' && !projectRoots(root).includes(dir)) return `There is no project in "${dir}".`;
    const name = `isl-measure-${crypto.randomBytes(4).toString('hex')}.${kind.ext}`;
    temporary = path.join(root, dir, name);
    probe = { ...kind, args: [name], cwd: path.join(root, dir) };
  }

  const after = new Map([...before.keys()].map((rel) => { const abs = path.join(root, rel); return [rel, fs.existsSync(abs) ? fs.readFileSync(abs) : null]; }));
  const taken = { before: [], after: [] };
  const printed = { before: null, after: null };
  const started = now();
  try {
    if (temporary) fs.writeFileSync(temporary, script);
    // The first round is thrown away: it also pays for what the machine has not read yet.
    for (let round = 0; round <= ROUNDS; round++) {
      if (round > 1 && now() - started > BUDGET_MS) break;
      for (const [when, version] of [['before', before], ['after', after]]) {
        put(root, version);
        let res = await run(root, probe, { timeoutMs: ONE_RUN_MS });
        if (toolMissing(res) && probe.alt) { probe = { ...probe, bin: probe.alt, alt: null }; res = await run(root, probe, { timeoutMs: ONE_RUN_MS }); }
        if (toolMissing(res)) return `It could not be measured: ${whyNotRun(res, path.basename(probe.bin))}.`;
        if (res.exitCode !== 0) {
          return `It does not run on the code as it ${when === 'before' ? 'was BEFORE the change: use only what existed then' : 'is now'}.\n--- output (tail) ---\n${String(res.output || '').slice(-1500)}`;
        }
        printed[when] = lastLine(res.output);
        if (round > 0) taken[when].push(res.ms);
      }
    }
  } finally {
    put(root, after);
    if (temporary) fs.rmSync(temporary, { force: true });
  }
  return report(taken, printed, !!test);
}

function report(taken, printed, isTest) {
  const say = (name, when) => `${name.padEnd(6)} median ${median(taken[when])} ms over ${taken[when].length} run(s), from ${Math.min(...taken[when])} to ${Math.max(...taken[when])}${!isTest && printed[when] ? `, it printed: ${printed[when]}` : ''}`;
  const [a, b] = [median(taken.before), median(taken.after)];
  // Told apart only when the two do not overlap: anything less is the machine, not the change.
  const verdict = Math.max(...taken.after) < Math.min(...taken.before) ? `The change makes it faster: ${a} ms → ${b} ms.`
    : Math.min(...taken.after) > Math.max(...taken.before) ? `The change makes it SLOWER: ${a} ms → ${b} ms.`
    : 'The times overlap, so this measure shows no difference. Do not claim one: do more work in each run, or count something (queries, rows, calls) and print it.';
  return `${say('BEFORE', 'before')}\n${say('AFTER', 'after')}\n${verdict}\nThe times include starting the program.`;
}

/** The same for an agent that only drafts its changes: they are put in a copy that is then thrown away. */
export async function measureDrafts(drafts, what, commit) {
  const dir = await createSandbox(drafts.map((d) => ({ path: d.path, newContent: d.newContent })), commit);
  try {
    return await measure(dir, new Map(drafts.map((d) => [d.path, d.isNew ? null : d.oldContent])), what);
  } finally {
    await removeWorktree(dir);
  }
}

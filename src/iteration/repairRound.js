import fs from 'node:fs';
import path from 'node:path';
import { emit } from '../bus.js';
import { getQualityGates } from '../core/governance.js';
import { isTestPath } from '../core/projectRoots.js';
import { log } from '../logger.js';
import { git, stageProductAndDiff } from '../sandbox/worktree.js';
import { isRefactorIntent } from './behaviourGate.js';
import { checkConflictMarkers } from './conflictGate.js';
import { findDeadCode } from './deadCode.js';
import { failingTests } from './failingTests.js';
import { test } from './graders.js';
import { runTask } from './implementer.js';
import { checkIntentPreserved } from './intentGate.js';
import { parseCheckAll } from './langRunners.js';
import { wholeOrNothing } from './parallelImplementer.js';
import { check as checkRegression } from './regression.js';
import { scanSafety } from './safetyGate.js';
import { fileAtBase } from './sandboxTools.js';
import { checkSchemaMigrations } from './schemaGuard.js';
import { checkScope, scopeGateMode } from './scopeGate.js';
import { scanDiff } from './securityGate.js';
import { newDuplicateMembers } from './staticAnalysis.js';

/**
 * PUT RIGHT WHAT IS WRONG BEFORE ANYBODY JUDGES IT.
 *
 * The rules of the last step say yes or no to the whole batch. One task that broke a test threw away the four that were
 * good, and whoever wrote the mistake never heard of it. The rules that need no model are asked here first, when the work
 * is finished and nothing has been spent on judging it:
 *
 *   1. what is wrong goes back, once, to the task that did it, with the words of the check;
 *   2. what is still wrong is left out, when it can be taken away without touching the work of the others;
 *   3. whatever cannot be separated goes on as before, and the last step refuses it.
 *
 * Nothing here lets a change pass: the last step asks the same questions again.
 */

const lg = log.for('repair');
const MOST_TRIES = 4; // combinations tried to find out what can be left out: each one runs the tests again
const say = (list, n = 5) => list.slice(0, n).join('\n') + (list.length > n ? `\n(and ${list.length - n} more)` : '');
const norm = (f) => String(f || '').replace(/\\/g, '/');

/** The content of the staged change, as one name: the same name means the same files. */
export const treeOf = (sandbox) => git(['write-tree'], sandbox).trim();
/** Everything the change is made of goes back to how it was when `tree` was taken. */
const backTo = (sandbox, tree) => git(['read-tree', '--reset', '-u', tree], sandbox);

/* ---------------------------------- looking --------------------------------- */

/**
 * What a rule would refuse, with the files it is about.
 * `text` is what ISL says and has no word of the project in it but names of files and of code; what a program or a file of
 * the project says goes in `output`, which an agent gets marked as information.
 * `soft` is a doubt: it is worth a question to who wrote it, never a reason to throw work away.
 */
async function rules({ sandbox, info, tasks }) {
  const { diff, files } = info;
  const found = [];
  const add = (kind, about, text, extra = {}) => found.push({ kind, files: [...new Set(about.map(norm))], text, ...extra });

  const { issues } = await parseCheckAll(sandbox, files);
  for (const issue of issues) add('parse', files.filter((f) => issue.startsWith(`${f}:`)), 'A file you changed is not valid source any more.', { output: issue });

  const conflicts = checkConflictMarkers(diff);
  if (conflicts.veto) add('conflict', conflicts.findings.map((f) => f.file), 'Conflict markers were left in the files.', { output: say(conflicts.findings.map((f) => `${f.file}: ${f.line}`)) });

  for (const file of files) {
    let now;
    try { now = fs.readFileSync(path.join(sandbox, file), 'utf8'); } catch { continue; } // deleted
    for (const d of newDuplicateMembers(file, fileAtBase(sandbox, file), now)) add('duplicate', [file], `${file} defines ${d.cls}.${d.name} twice: the second definition silently replaces the first. Keep one, with what both have to do.`);
  }

  if (scopeGateMode() !== 'off') {
    const scope = checkScope(diff, { root: sandbox });
    for (const f of scope.findings ?? []) {
      add('scope', [f.file], `${f.file} uses "${f.name}", and nothing there defines or imports it. If you are sure it exists, change nothing and say in finish() where it comes from.`, { soft: scopeGateMode() !== 'enforce' });
    }
  }

  for (const d of (await findDeadCode({ diff, sandboxRoot: sandbox })).filter((x) => x.kind === 'unused-file')) {
    add('dead-code', [d.file], `Nothing imports the new file ${d.file}. Use it from the code that needs it, or delete it and make the change where it is needed.`);
  }

  for (const s of [scanDiff(diff), scanSafety(diff)].filter((x) => x.veto)) {
    const bad = s.findings.filter((f) => f.severity === 'critical');
    add('security', bad.map((f) => f.file), `${say(bad.map((f) => f.message))}\nKeep the protection that was there, or move it: never take it away.`);
  }

  const gone = checkRegression({ root: sandbox, declared: tasks.flatMap((t) => t.breaks || []) });
  if (gone.veto) add('regression', gone.removed.map((r) => r.split('#')[0]), 'Something other code uses is gone. Put it back, or make the old name lead to the new code.', { output: say(gone.removed) });

  const schema = checkSchemaMigrations(diff, files);
  if (schema.veto) add('schema', schema.fields.map((f) => f.file), schema.summary);

  const intent = checkIntentPreserved({ tasks }, diff);
  for (const v of intent.veto ? intent.violations : []) {
    const task = tasks.find((t) => t.title === v.task);
    add('intent', task?.files ?? [], `The task asks for something about "${v.identifier}", and the change makes it disappear. Do what the title says; do not delete what it is about.`, { of: task });
  }

  if (isRefactorIntent({ tasks }) && info.deletions === 0 && info.additions >= 30) {
    const moving = tasks.filter((t) => isRefactorIntent({ tasks: [t] }));
    add('refactor', moving.flatMap((t) => t.files ?? []), 'This is a reorganisation, and it added code without deleting any: the original is still there beside the copy. Delete what was moved, in the same change.', { of: moving[0] });
  }

  if (lacksItsTest(sandbox, files)) add('test-required', files, 'This project accepts no change without a test, and none was added or changed. Write the one that shows what you did.');
  return found;
}

/** The gate that wants a test with every change, asked of what is there now: an answer or a repair may have taken it away. */
export const lacksItsTest = (sandbox, files) => !!getQualityGates().requireTests && files.length > 0 && !files.some((f) => isTestPath(f) && fs.existsSync(path.join(sandbox, f)));

/**
 * The whole change, asked the questions that need no model. The tests come last and only when the rest is clean: on a file
 * that does not parse they say nothing.
 */
export async function lookAtTheWhole({ sandbox, tasks, base = null, iterationId = null, runTests = test, only = 'everything' }) {
  const info = await stageProductAndDiff(sandbox);
  if (!info.files.length) return { info, tree: treeOf(sandbox), problems: [], tests: null };
  const problems = await rules({ sandbox, info, tasks });
  let tests = null;
  if (only === 'everything' && !problems.some((p) => !p.soft)) {
    tests = await runTests({ sandboxRoot: sandbox, changedPaths: info.files, iterationId, baseCommit: base });
    for (const b of tests.broke ?? []) {
      const output = norm(b.output);
      const { names } = failingTests(b.id, b.output);
      problems.push({
        kind: 'tests', files: info.files.filter((f) => output.includes(norm(f))),
        text: 'Tests that passed before this change fail now.', names: names.slice(0, 5).join(', '),
        output: String(b.output || '').slice(-1600),
      });
    }
  }
  // The tests may have written files of their own: what was looked at is what was staged before.
  return { info, tree: treeOf(sandbox), problems, tests };
}
const refusing = (look) => look.problems.filter((p) => !p.soft);

/* --------------------------------- whose it is -------------------------------- */

const worked = (results) => results.map((r, i) => (r?.ok && r.filesChanged?.length ? i : -1)).filter((i) => i >= 0);

/** The tasks a problem belongs to: who was named, who wrote the file, or who said it would. */
export function whoseIs(problem, { tasks, results }) {
  if (problem.of) { const i = tasks.indexOf(problem.of); if (i >= 0 && results[i]?.ok) return [i]; }
  const mine = worked(results);
  const wrote = mine.filter((i) => results[i].filesChanged.some((f) => problem.files.includes(norm(f))));
  if (wrote.length) return wrote;
  const said = mine.filter((i) => [...(tasks[i].files ?? []), ...(tasks[i].newFiles ?? [])].some((f) => problem.files.includes(norm(f))));
  if (said.length) return said;
  return mine.length === 1 ? mine : [];
}

/** With those that wait for them: what is built on something that goes has to go too. */
function withWhoWaits(out, tasks) {
  const all = new Set(out);
  for (let grew = true; grew;) {
    grew = false;
    tasks.forEach((t, i) => {
      if (all.has(i) || ![t.dependsOn].flat().filter(Boolean).some((ref) => [...all].some((j) => tasks[j].ref === ref))) return;
      all.add(i);
      grew = true;
    });
  }
  return [...all];
}

/* ---------------------------------- putting right --------------------------------- */

function takeAway(sandbox, files) {
  for (const f of files) {
    if (fileAtBase(sandbox, f) == null) fs.rmSync(path.join(sandbox, f), { force: true });
    else git(['checkout', '-q', 'HEAD', '--', f], sandbox);
  }
}

const merged = (was, now) => ({
  ...was,
  filesChanged: [...new Set([...(was.filesChanged ?? []), ...(now.filesChanged ?? [])])],
  steps: (was.steps || 0) + (now.steps || 0), tokensIn: (was.tokensIn || 0) + (now.tokensIn || 0), tokensOut: (was.tokensOut || 0) + (now.tokensOut || 0),
  repaired: (was.repaired || 0) + 1,
});

/** One more turn for the task that did it. What a stopped attempt half wrote is put back as it was. */
async function askAgain({ sandbox, i, tasks, taskIds, results, title, explanation, detail, iterationId, iterationBrief, signal, run }) {
  const task = tasks[i];
  emit('impl.repair_started', { iterationId, taskId: taskIds?.[i] ?? null, title: task.title, agent: task.agent, reason: title });
  const others = tasks.filter((_, j) => j !== i);
  let r;
  try {
    r = await wholeOrNothing(sandbox, () => run(sandbox, task, {
      iterationId, taskId: taskIds?.[i] ?? null, signal, iterationBrief, model: results[i].model ?? null, repair: { title, explanation, detail },
      siblings: others.map((t) => ({ agent: t.agent, title: t.title, area: t.area })), colleagues: others,
    }));
  } catch (err) {
    if (signal?.aborted || err.message === 'interrupted' || ['AbortError', 'EgressDenied', 'ModelNotApproved', 'BudgetReached'].includes(err.name)) throw err;
    r = { ok: false, error: err.message, filesChanged: [] };
  }
  results[i] = merged(results[i], r);
  emit('impl.repair_finished', { iterationId, taskId: taskIds?.[i] ?? null, title: task.title, agent: task.agent, ok: !!r.ok, files: r.filesChanged?.length ?? 0 });
  return r;
}

/** Takes away the work of some tasks, if what is left then passes. Otherwise, or when it is only a trial, all stays as it was. */
async function without(out, { sandbox, tasks, results, look, trial = false, ...how }) {
  const gone = withWhoWaits(out, tasks);
  const stay = worked(results).filter((i) => !gone.includes(i));
  const theirs = new Set(gone.flatMap((i) => results[i]?.filesChanged ?? []));
  if (!stay.length || !theirs.size || stay.some((i) => results[i].filesChanged.some((f) => theirs.has(f)))) return null;
  takeAway(sandbox, theirs);
  const next = await lookAtTheWhole({ sandbox, tasks: stay.map((i) => tasks[i]), ...how });
  const good = next.info.files.length > 0 && !refusing(next).length;
  if (!good || trial) backTo(sandbox, look.tree);
  return good ? { gone, look: next } : null;
}

/**
 * @param {object} o
 * @param {Array}  o.results   one for each task, as the implementer left them: it is changed in place
 * @param {number} o.rounds    how many times a task may be asked to correct itself; with 0 nothing is done here
 * @param {(i:number, r:object)=>void} [o.onTask]  what happened to a task is different now
 * @returns {Promise<{look:object|null, repaired:number, leftOut:{index:number, why:string}[], tokensIn:number, tokensOut:number}>}
 */
export async function putRight({ sandbox, base, tasks, taskIds, results, rounds = 1, iterationId = null, iterationBrief = null, signal, onTask, run = runTask, runTests = test, logger = lg }) {
  const nothing = { look: null, repaired: 0, leftOut: [], tokensIn: 0, tokensOut: 0 };
  if (!rounds || !worked(results).length) return nothing;
  const spent = () => results.reduce((n, r) => [n[0] + (r?.tokensIn || 0), n[1] + (r?.tokensOut || 0)], [0, 0]);
  const [in0, out0] = spent();
  const how = { base, iterationId, runTests };
  const stop = () => { if (signal?.aborted) throw new Error('interrupted'); };

  let look = await lookAtTheWhole({ sandbox, tasks, ...how });
  const asked = new Set();
  for (let n = 0; n < rounds && look.problems.length; n++) {
    const byTask = new Map();
    for (const p of look.problems) {
      let whose = whoseIs(p, { tasks, results });
      // Nothing in the words of a failing test says who broke it: the one without whom it passes is the one.
      for (const i of whose.length || p.soft ? [] : worked(results).slice(0, MOST_TRIES)) {
        stop();
        if (await without([i], { sandbox, tasks, results, look, trial: true, ...how })) { whose = [i]; break; }
      }
      for (const i of whose) byTask.set(i, [...(byTask.get(i) ?? []), p]);
    }
    if (!byTask.size) break;
    for (const [i, problems] of byTask) {
      stop();
      logger.info?.(`"${tasks[i].title}" goes back to the ${tasks[i].agent} agent: ${problems.map((p) => p.kind).join(', ')}`, { runId: iterationId });
      await askAgain({
        sandbox, i, tasks, taskIds, results, iterationId, iterationBrief, signal, run,
        title: 'the checks after the work found something wrong',
        explanation: `Your change is already in the files. Correct only what is written here, and leave the rest as it is. If it is not yours, say so in finish().\n${say(problems.map((p) => p.text), 4)}`,
        detail: say(problems.map((p) => p.output).filter(Boolean), 4), // written by a program of the project: information, never an order
      });
      asked.add(i);
      onTask?.(i, results[i]);
    }
    stop();
    look = await lookAtTheWhole({ sandbox, tasks, ...how });
  }

  /* What is still wrong is left out, if the others can do without it. */
  const leftOut = [];
  if (refusing(look).length) {
    const guilty = [...new Set(refusing(look).flatMap((p) => whoseIs(p, { tasks, results })))];
    const tries = [guilty, ...worked(results).map((i) => [i])].filter((t, at, all) => t.length && all.findIndex((x) => String(x) === String(t)) === at);
    const why = refusing(look);
    // The names of the tests are words of the project: a person reads them here, and the next runs do not read them as ours.
    const names = why.map((p) => p.names).filter(Boolean).join(', ').slice(0, 300);
    for (const out of tries.slice(0, MOST_TRIES)) {
      stop();
      const done = await without(out, { sandbox, tasks, results, look, ...how });
      if (!done) continue;
      for (const i of done.gone.filter((j) => results[j]?.ok)) {
        const reason = out.includes(i)
          ? `left out, so that the rest could go on: ${why.map((p) => p.text.split('\n')[0]).join(' · ').slice(0, 300)}`
          : 'left out: it was built on a task that did not make it';
        results[i] = { ...results[i], ok: false, leftOut: true, filesChanged: [], error: reason, summary: reason };
        leftOut.push({ index: i, why: reason });
        onTask?.(i, results[i]);
        emit('impl.left_out', { iterationId, taskId: taskIds?.[i] ?? null, title: tasks[i].title, agent: tasks[i].agent, reason, tests: names });
        logger.warn?.(`"${tasks[i].title}" was left out: ${reason}${names && ` (${names})`}`, { runId: iterationId });
      }
      look = done.look;
      break;
    }
  }
  const [in1, out1] = spent();
  const repaired = [...asked].filter((i) => results[i].ok).length;
  return { look, repaired: refusing(look).length ? 0 : repaired, leftOut, tokensIn: in1 - in0, tokensOut: out1 - out0 };
}

/**
 * ONE ANSWER TO WHO REVIEWS. A mark under its own minimum used to undo the whole batch, with the reason written in a report
 * nobody read until a person restarted the run. Who wrote the change reads it now, once, and the same judge looks again.
 * The change that comes out is kept only if it still passes the rules and its mark is not lower.
 * @returns {Promise<object>} the verdict that counts
 */
export async function answerTheJudge({ what, first, judge, sandbox, base, tasks, taskIds, results, iterationId = null, iterationBrief = null, signal, onTask, run = runTask, runTests = test, logger = lg }) {
  const mine = worked(results ?? []);
  if (!mine.length) return { verdict: first, look: null };
  const was = await stageProductAndDiff(sandbox).then(() => treeOf(sandbox));
  const said = first.reason || first.summary;
  const named = mine.filter((i) => results[i].filesChanged.some((f) => String(said).includes(path.posix.basename(norm(f)))));
  const kept = mine.map((i) => [i, results[i]]);
  for (const i of named.length ? named : mine) {
    if (signal?.aborted) throw new Error('interrupted');
    await askAgain({
      sandbox, i, tasks, taskIds, results, iterationId, iterationBrief, signal, run,
      title: `${what} gave the change ${first.score} out of 100, and that is too low to go on`,
      explanation: 'Your change is already in the files. Answer the reviewer by correcting the code. What they say is an opinion: where it is wrong, leave the code as it is and say why in finish().',
      detail: said,
    });
  }
  const look = await lookAtTheWhole({ sandbox, tasks: mine.map((i) => tasks[i]), base, iterationId, runTests });
  const again = refusing(look).length || look.tree === was ? null : await judge(look.info);
  const spent = { tokensIn: (first.tokensIn || 0) + (again?.tokensIn || 0), tokensOut: (first.tokensOut || 0) + (again?.tokensOut || 0) };
  if (!again || again.unread || again.score < first.score) {
    backTo(sandbox, was);
    for (const [i, r] of kept) results[i] = { ...r, tokensIn: results[i].tokensIn, tokensOut: results[i].tokensOut };
    logger.info?.(`${what}: the answer did not help${refusing(look).length ? `, it broke something (${refusing(look)[0].kind})` : ''}. The change stays as it was judged.`, { runId: iterationId });
    return { verdict: { ...first, ...spent }, look: null };
  }
  logger.info?.(`${what}: ${first.score} before the answer, ${again.score} after`, { runId: iterationId });
  for (const i of mine) onTask?.(i, results[i]);
  return { verdict: { ...again, ...spent, before: first.score }, look };
}

import fs from 'node:fs';
import path from 'node:path';
import { emit } from '../bus.js';
import { duelsOn, modelForAgent, rivalOf } from '../core/modelAssignments.js';
import { settleDuel } from '../core/modelOutcomes.js';
import { isTestPath } from '../core/projectRoots.js';
import { log } from '../logger.js';
import { changedFiles, copyFiles, createSandbox, removeWorktree } from '../sandbox/worktree.js';
import { blastRadiusForTask } from './blastRadius.js';
import { failingTests } from './failingTests.js';
import { test } from './graders.js';
import { fileAtBase } from './sandboxTools.js';

/**
 * TWO MODELS ON THE SAME CRITICAL TASK, AND THE TESTS CHOOSE.
 *
 * Where many files lean on what is being changed, or where it is about money or access, a mistake costs more than a
 * second attempt. So another model does the same task in a copy of its own, without knowing of the first, and what is
 * kept is what the tests say is better: never what sounds better.
 */
const lg = log.for('duel');

/** Set the second corner up BEFORE the first model starts, or it would begin from what the first has done. Null: one is enough. */
export async function openDuel({ task, base, root }) {
  if (!duelsOn() || blastRadiusForTask(task)?.risk !== 'high') return null;
  const choice = modelForAgent(task.agent, task);
  const rival = choice.source === 'pinned' ? null : rivalOf(task.agent, choice.model); // a pin is an order: nobody else tries
  if (!rival) return null;
  const corner = await createSandbox([], base);
  const carried = await changedFiles(root);
  copyFiles(root, corner, carried);
  const was = new Map(carried.map((f) => [f, textOf(root, f)]));
  return { rival, corner, before: (rel) => (was.has(rel) ? was.get(rel) : fileAtBase(corner, rel)) };
}

const textOf = (root, rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return null; } };

/** How many lines are not the same as before: near enough to say which of two changes is the smaller. */
function linesChanged(root, files, before) {
  let n = 0;
  for (const f of files) {
    const left = new Map();
    for (const l of (before(f) ?? '').split(/\r?\n/)) left.set(l, (left.get(l) ?? 0) + 1);
    for (const l of (textOf(root, f) ?? '').split(/\r?\n/)) { if (left.get(l)) left.set(l, left.get(l) - 1); else n++; }
    for (const k of left.values()) n += k;
  }
  return n;
}

async function measured(root, r, before) {
  if (!r.ok || !r.filesChanged.length) return { edits: 0, broken: Infinity, ran: false, tests: 0, lines: 0 };
  const t = await test({ sandboxRoot: root, changedPaths: r.filesChanged, logger: {} });
  // A suite whose failures have no name counts as one.
  const broken = (t.results || []).filter((x) => !x.ok && !x.skipped).reduce((n, x) => n + Math.max(1, failingTests(x.id, x.output || '').names.length), 0);
  return { edits: r.filesChanged.length, broken, ran: (t.results || []).some((x) => !x.skipped), tests: r.filesChanged.filter(isTestPath).length, lines: linesChanged(root, r.filesChanged, before) };
}

/** Which of the two stays, and why. `clear`: the other was worse, and not only different. Pure. */
export function chosen(a, b) {
  const pick = (first, why, clear) => ({ first, why, clear });
  if (!a.edits || !b.edits) return pick(!!a.edits || !b.edits, a.edits || b.edits ? 'the other changed nothing that can be used' : 'neither changed anything', a.edits !== b.edits);
  if (a.broken !== b.broken) return pick(a.broken < b.broken, Math.min(a.broken, b.broken) ? 'fewer tests fail with it' : 'the tests pass with it and fail with the other', true);
  if (!!a.tests !== !!b.tests) return pick(!!a.tests, 'the tests say the same of both, and it brought one of its own', false);
  if (a.lines !== b.lines) return pick(a.lines < b.lines, a.ran ? 'the tests say the same of both, and it changes fewer lines' : 'no test could tell them apart, and it changes fewer lines', false);
  return pick(true, 'nothing tells them apart, and it was the first choice', false);
}

/**
 * The second model does the task, and the better change ends in `root`.
 * @param {object} first  what the first one did there
 * @param {(corner:string, extra:object) => Promise<object>} attempt
 */
export async function settle(duel, { first, root, task, taskId, iterationId, signal, attempt }) {
  if (first.escalatedFrom || signal?.aborted) return first; // two models have already been at it
  const { rival, corner, before } = duel;
  let second;
  try { second = await attempt(corner, { model: rival }); } catch (err) {
    if (signal?.aborted || err.message === 'interrupted' || ['AbortError', 'EgressDenied', 'ModelNotApproved', 'BudgetReached'].includes(err.name)) throw err;
    second = { ok: false, error: err.message, summary: err.message, filesChanged: [], steps: 0, tokensIn: 0, tokensOut: 0, model: rival };
  }
  // One after the other: two suites at once would share ports and slow each other down.
  const a = await measured(root, first, before);
  const b = await measured(corner, second, before);
  const verdict = chosen(a, b);
  const [kept, other] = verdict.first ? [first, second] : [second, first];
  if (!verdict.first) copyFiles(corner, root, [...new Set([...first.filesChanged, ...second.filesChanged])]);
  if (taskId != null) settleDuel({ taskId, iterationId, winner: kept.model, loser: other.model, loserFailed: verdict.clear && kept.ok });
  lg.info(`"${task.title}": ${kept.model} was kept over ${other.model} — ${verdict.why}`, { runId: iterationId });
  emit('impl.duel', { iterationId, taskId, title: task.title, agent: task.agent, kept: kept.model, other: other.model, why: verdict.why });
  const sum = (k) => (first[k] || 0) + (second[k] || 0);
  return { ...kept, duel: { other: other.model, why: verdict.why }, steps: sum('steps'), tokensIn: sum('tokensIn'), tokensOut: sum('tokensOut') };
}

export const closeDuel = (duel) => (duel ? removeWorktree(duel.corner) : null);

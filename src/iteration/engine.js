import fs from 'node:fs';
import path from 'node:path';
import { projectsTouched } from '../core/projectRoots.js';
import { iteration as cfg, ollama as ollamaCfg, AGENT_IDENTITY } from '../config.js';
import { emit } from '../bus.js';
import { log, thisRunIs } from '../logger.js';
import {
  applyDiff,
  createSandbox,
  ensureWorkBranch,
  git,
  commitStaged,
  moveBranch,
  removeWorktree,
  stageProductAndDiff,
} from '../sandbox/worktree.js';
import {
  startIteration,
  updateIteration,
  getIteration,
  getPendingDiff,
  countTodayIterations,
  countFeaturesByStatus,
  totalIterations,
  recordFailure,
  startPhase,
  finishPhase,
  startTask,
  finishTask,
  markTaskRunning,
  getKpi,
  markFunctionImproved,
  bumpFunctionFailure,
  setFunctionStatus,
  markFeatureDone,
  bumpFeatureFailure,
  setFeatureStatus,
  autoDeferFailing,
  chargeFailureToTargets,
  releaseClaims,
  notify,
  notifyOnce,
} from '../db_iteration.js';
import { classify, KIND } from '../core/failure.js';
import { announceHealthDrop, forbiddenPaths, getQualityGates, scoreBar } from '../core/governance.js';
import { assertNotAlreadyCommitted } from './idempotency.js';
import { checkBehaviourPreserved, isRefactorIntent } from './behaviourGate.js';
import { changedLineCoverage, coverageVerdict, coverageGateMode, coverageGateFloor, compactCoverage } from './changedLineCoverage.js';
import { remember } from '../memory/memoryDb.js';
import { lessonFor } from '../memory/lessons.js';
import { publishPullRequest } from '../deploy/prPublisher.js';
import { recordHealthSnapshot } from './healthIndex.js';
import { invalidateBlastGraph, blastRadiusForTask } from './blastRadius.js';
import { startBisect } from './bisect.js';
import { releaseRepaired } from './flaky.js';
import { mutationCheck, mutationMode, mutationVeto, sayMutation } from './mutationCheck.js';
import { invalidateKnowledgeIndex } from '../context/knowledgeIndex.js';
import { enqueueReview } from '../core/reviewQueue.js';
import { attestChange } from '../core/attestation.js';
import { modelForAgent } from '../core/modelAssignments.js';
import { ModelNotApproved, isApproved } from '../core/modelCatalogue.js';
import { placeOf } from '../core/modelPlace.js';
import { canStartIteration } from '../core/costMeter.js';
import { whoAsks } from '../core/whoAsks.js';
import { getUser } from '../platform/users.js';
import { checkChangeBudget } from './changeBudget.js';
import { checkIntentPreserved } from './intentGate.js';
import { checkSchemaMigrations } from './schemaGuard.js';
import { checkScope, scopeGateMode } from './scopeGate.js';
import { checkCopied, copiedMode, copiedToDecide } from './copiedCode.js';
import { checkConflictMarkers } from './conflictGate.js';
import { diffContracts, snapshotContract } from './contractDiff.js';
import { newDuplicateMembers } from './staticAnalysis.js';
import { fileAtBase } from './sandboxTools.js';
import { verifyAfterCommit } from '../runtime/schemaAgent.js';
import { catalog } from './cataloger.js';
import { survey } from './surveyor.js';
import { plan, settleDependencies } from './planner.js';
import { implementParallel } from './parallelImplementer.js';
import { answerTheJudge, lacksItsTest, putRight, treeOf } from './repairRound.js';
import { review, security, test } from './graders.js';
import { check as regressionCheck } from './regression.js';
import { attacksCommitted } from '../workbench/attacks.js';
import { onlyAttacks, verifyLocalExecution } from '../workbench/workbench.js';
import { lookCommitted } from '../workbench/looks.js';
import { healBoot } from '../workbench/workbenchAgent.js';

/**
 * The pipeline. `workbench` is the phase that earns its keep: it boots the app in
 * the sandbox and refuses to let an iteration land if the thing no longer starts —
 * the failure mode that every unit test in the world sails straight past.
 */
export const PHASES = [
  'catalog',
  'survey',
  'plan',
  'implement',
  'review',
  'security',
  'regression',
  'test',
  'workbench',
  'finalize',
];

/** Phases that a restart is allowed to resume from (everything before is replay). */
const RESUMABLE_FROM = new Set(['implement', 'review', 'security', 'regression', 'test', 'workbench', 'finalize']);

/**
 * Save the sandbox's work-so-far after every task, mid-`implement`.
 *
 * `implement` is by far the longest phase — measured runs spend anywhere from two minutes to
 * eighty-eight in it — and it is where 66 of the last 73 interruptions landed. Until now the diff
 * was only captured AFTER the phase returned, so every one of those runs recorded
 * `files_changed = 0` and had nothing to replay: an hour of generated code, already written to the
 * worktree on disk, that the restart path could not see and therefore threw away. That, not the
 * agents failing, is why so few iterations reached a commit.
 *
 * Checkpointing per task turns "the server restarted, start over" into "the server restarted,
 * carry on from task 3".
 *
 * Deliberately best-effort and silent about its own failures: with tasks running in parallel this
 * can race another `git add` for the index lock, and a checkpoint that took down the run it exists
 * to protect would be worse than no checkpoint at all. A partial snapshot is fine too — the replay
 * already tolerates a diff that only partly applies, and the authoritative capture after the phase
 * overwrites whatever this wrote.
 */
/** What a restart can replay: all of it or nothing. A patch that is cut somewhere does not apply at all. */
const MAX_REPLAY_CHARS = 16_000_000;
const replayable = (diff) => (diff.length <= MAX_REPLAY_CHARS ? diff : '');

// Exported so a test can drive the real function. Verifying a checkpoint by re-implementing its
// three lines in the test would prove only that the copy works — and the copy is what drifts.
export async function checkpointDiff(iterationId, sandbox, lg) {
  try {
    const d = await stageProductAndDiff(sandbox);
    if (!d.files.length) return;
    updateIteration(iterationId, {
      filesChanged: d.files.length,
      additions: d.additions,
      deletions: d.deletions,
      pendingDiff: replayable(d.diff),
    });
  } catch (err) {
    lg?.debug?.(`checkpoint skipped: ${err.message}`, { runId: iterationId });
  }
}

/**
 * SOGLIE MINIME PER DIMENSIONE — la domanda a cui una media non sa rispondere.
 *
 * La media pesata risponde a "quanto è buono nel complesso". Committare però non è una domanda da
 * media: è "c'è qualcosa che da solo squalifica questa modifica". Sono due domande diverse, e un
 * numero solo non può rispondere a entrambe.
 *
 * La prova sta in questo stesso file: più sotto ci sono SEDICI punti di rollback, e quasi ognuno è
 * stato aggiunto dopo che un difetto preciso era passato attraverso la media. Un file che non
 * compila totalizzava ~80 perché il review pesa 0.2; una suite interamente rossa totalizzava 83
 * perché i test pesano 0.15. Ogni volta la risposta è stata un veto su misura. Ma il difetto non
 * stava in quale peso: sta nel fatto che una media DILUISCE per costruzione, e nessuna scelta di
 * pesi può impedire a un'obiezione forte su una dimensione di essere coperta dai buoni voti sulle
 * altre.
 *
 * Qui la regola diventa generale: una dimensione sotto la propria soglia squalifica, qualunque sia
 * il totale. Il prossimo difetto che oggi richiederebbe il diciassettesimo veto richiede una riga
 * di configurazione.
 *
 * I valori di partenza sono deliberatamente pochi. `review` a 70 è l'unico sorretto da una misura:
 * i punteggi di review dei commit si addensano fra 0-55 e 75-100 con quasi nulla in mezzo, e tutte
 * e quattro le rotture arrivate in produzione avevano review sotto 70. Per le altre dimensioni non
 * esiste una distribuzione da cui ricavare una soglia, e inventarne una bloccherebbe lavoro buono
 * sulla base di un'intuizione: restano spente (0) finché qualcuno non le misura.
 */
/**
 * "Quale task ha rotto questo" — la risposta che esisteva e non arrivava a nessuno.
 *
 * Durante l'implementazione ogni onda viene controllata e i difetti trovati sono attribuiti all'onda
 * che li ha introdotti. Quel lavoro finiva in `implResult.waveDefects`, che `engine.js` non leggeva:
 * l'operatore vedeva "iterazione annullata — scope veto" e doveva risalire da solo, fra quattro
 * onde e dieci task, a chi fosse stato.
 *
 * Qui l'attribuzione viene agganciata al messaggio di fallimento. Il confronto è sul FILE: un
 * difetto comparso nell'onda 2 nel file `x.js` e un veto in finalize sullo stesso file sono la
 * stessa cosa vista due volte, una appena nata e una alla fine.
 *
 * Silenzioso quando non sa: senza corrispondenza non aggiunge nulla. Un'attribuzione sbagliata
 * manda qualcuno a leggere il task innocente, ed è peggio del non averla.
 */
function blameFor(implResult, findings = []) {
  const defects = implResult?.waveDefects;
  if (!Array.isArray(defects) || !defects.length || !findings.length) return '';
  const files = new Set(findings.map((f) => String(f?.file || '').replace(/\\/g, '/')).filter(Boolean));
  const hit = defects.find((d) => files.has(String(d?.file || '').replace(/\\/g, '/')));
  if (!hit) return '';
  const chi = hit.task ? ` by task ${hit.index} "${hit.task}"` : '';
  return ` — brought in at wave ${hit.wave}${chi}`;
}

/**
 * A change refused by a rule. The reason names files and rules, so it is told as it is: `classify` reads a
 * message by its words, and a file called network.js would turn the refusal into a dropped connection.
 */
class Refused extends Error {
  constructor(title, message) {
    super(message);
    this.title = `Implementation error — ${title}`;
  }
}

function verdictOf(err, ctx) {
  if (ctx.aborted) return classify(err, ctx);
  if (err instanceof Refused) return { ...classify(new Error('rolled back'), ctx), title: err.title, explanation: err.message };
  const verdict = classify(err, ctx);
  const judged = ctx.rolledBack || /^no changes produced/.test(err.message);
  // The same danger in every other veto: what comes before the dash says which one it is.
  return judged && verdict.kind !== KIND.IMPLEMENTATION ? classify(new Error(err.message.split(' — ')[0]), ctx) : verdict;
}

/** A task that was cut short and not judged, for example because the model server went away. */
const cutShort = (r) => !!r && !r.ok && !r.steps && classify(r.error).kind === KIND.INTERRUPTION;

/** Every path the staged change touches. A renamed file counts under both names, and no name is quoted. */
const stagedPaths = (sandbox) => git(['diff', '--cached', '--name-only', '--no-renames', '-z'], sandbox).split('\0').filter(Boolean);

/** The same, for the commit that landed. */
const committedPaths = (sha) => git(['diff', '--name-only', '--no-renames', '-z', `${sha}~1`, sha]).split('\0').filter(Boolean);

const nameFiles = (hits) => `${hits.slice(0, 3).map((h) => `${h.file} (${h.rule})`).join(', ')}${hits.length > 3 ? ` and ${hits.length - 3} more` : ''}`;

/** The hard boundary of the operator. The tools of the agents refuse these files; this holds for any other way in. */
function refuseForbidden(sandbox) {
  const hits = forbiddenPaths(stagedPaths(sandbox));
  if (hits.length) throw new Refused('the change touches a protected path', `protected path veto — ${nameFiles(hits)}. The operator does not let agents change these files.`);
}

function wantsItsTest(sandbox) {
  if (lacksItsTest(sandbox, stagedPaths(sandbox))) throw new Refused('the change has no test', 'test required — quality gate requireTests = on, and this change adds or edits no test file.');
}

/** Work replayed from before a path was protected: take that part back, or no later run could undo it. */
async function dropForbidden(sandbox) {
  await stageProductAndDiff(sandbox);
  const hits = forbiddenPaths(stagedPaths(sandbox));
  for (const { file } of hits) {
    git(['reset', '-q', 'HEAD', '--', file], sandbox);
    if (fileAtBase(sandbox, file) == null) fs.rmSync(path.join(sandbox, file), { force: true });
    else git(['checkout', '-q', 'HEAD', '--', file], sandbox);
  }
  return hits;
}

/** Take out of a plan the tasks that name a file nobody but the operator may change. */
export function setAsideProtected(plan) {
  const hitOf = (t) => forbiddenPaths(t.files || [])[0];
  const out = (plan?.tasks || []).filter(hitOf);
  if (!out.length) return plan;
  const gone = new Map(out.map((t) => [t.ref, { title: String(t.title), why: `${hitOf(t).file} is protected by the operator` }]));
  const tasks = settleDependencies(plan.tasks.filter((t) => !out.includes(t)).map((t) => ({ ...t })), gone);
  const byAgent = {};
  for (const t of tasks) byAgent[t.agent] = (byAgent[t.agent] || 0) + 1;
  const refused = out.map((t) => {
    const { file, rule } = hitOf(t);
    return { ...t, pathIssue: `${file} is protected by the operator (${rule})` };
  });
  return { ...plan, tasks, byAgent, rejected: [...(plan.rejected || []), ...refused] };
}

/** The minimum mark of every dimension. Zero: no minimum. */
const floorsOf = (kpi = {}) => ({
  review: kpi['floor.review'] ?? kpi.review_floor ?? 70,
  security: kpi['floor.security'] ?? 0,
  regression: kpi['floor.regression'] ?? 0,
  test: kpi['floor.test'] ?? 0,
  workbench: kpi['floor.workbench'] ?? 0,
});

export function floorBreaches(scores, kpi = {}) {
  const breaches = [];
  for (const [dim, floor] of Object.entries(floorsOf(kpi))) {
    if (!floor) continue; // soglia a zero = spenta
    const v = scores?.[dim];
    // Una dimensione NON MISURATA non è una dimensione bocciata: una fase saltata non deve
    // squalificare una modifica, altrimenti la soglia punirebbe l'assenza di un giudizio invece
    // di un giudizio negativo. È la stessa ragione per cui `aggregate` salta i punteggi nulli.
    if (v == null) continue;
    if (v < floor) breaches.push({ dim, score: v, floor });
  }
  return breaches;
}

const weightsOf = (kpi = {}) => ({
  review: kpi['weight.review'] ?? 0.2,
  security: kpi['weight.security'] ?? 0.2,
  regression: kpi['weight.regression'] ?? 0.3,
  test: kpi['weight.test'] ?? 0.15,
  workbench: kpi['weight.workbench'] ?? 0.15,
});

function aggregate(scores, kpi) {
  const w = weightsOf(kpi);
  // Only weigh the dimensions we actually measured, so a skipped phase doesn't
  // silently drag the score toward zero.
  let sum = 0;
  let total = 0;
  for (const [k, weight] of Object.entries(w)) {
    const v = scores[k];
    if (v == null) continue;
    total += v * weight;
    sum += weight;
  }
  return sum ? Math.round(total / sum) : null;
}

/**
 * Nothing starts once the limit on spending is reached, not even the rest of a run: what that one had done is kept, and
 * goes on when the limit allows it again. Said once, not at every turn of the loop.
 */
export function refuseOverBudget() {
  // The same for a model the company did not approve: every call of the run would be refused, one after the other.
  const { model } = modelForAgent('implementer');
  if (model && !isApproved(placeOf(model).name)) {
    notifyOnce({ kind: 'governance', severity: 'warn', title: 'Iterations stopped: the model is not approved', body: `The company has not approved ${model}. Choose another one, or have it approved.`, link: 'models' });
    throw new ModelNotApproved(`the company has not approved the model ${model}`);
  }
  const budget = canStartIteration();
  if (budget.allowed) return;
  if (budget.person) { // theirs alone: the others go on, and need not know
    notifyOnce({ kind: 'governance', severity: 'warn', title: 'Your run did not start: your limit is reached', body: `${budget.reason}.`, link: 'telemetry', forUser: budget.person });
    throw new Error(`budget stop: ${budget.reason}`);
  }
  notifyOnce({
    kind: 'governance',
    severity: 'warn',
    title: 'Iterations stopped: budget reached',
    body: budget.byCompany ? `${budget.reason}. An administrator can raise it, or wait for the next period.` : `${budget.reason}. Raise or clear the budget in Governance → Cost, or wait for the next period.`,
    link: 'governance',
  });
  throw new Error(`budget stop: ${budget.reason}`);
}

/**
 * Run one iteration in an isolated sandbox cut from the tip of the work branch.
 * On success the accumulated change is committed and the work branch advances;
 * `main` and your working tree are never touched.
 *
 * @param {object} opts
 * @param {string} opts.trigger
 * @param {AbortSignal} opts.signal
 * @param {object} [opts.resume]  restart context: { of, from, diff, failure, plan }
 * @param {number} [opts.only]  the one entry of the backlog this run is for
 */
export async function runIteration({ trigger = 'loop', signal, resume = null, only = null } = {}) {
  const kpi = getKpi();
  if (!resume && countTodayIterations() >= cfg.maxPerDay) {
    throw new Error(`daily iteration cap reached (${cfg.maxPerDay})`);
  }

  refuseOverBudget();

  const base = ensureWorkBranch(cfg.workBranch);
  const iterationId = startIteration(trigger, base, resume?.of ?? null);
  thisRunIs(iterationId);
  // Captured for the idempotency guard: a commit only counts as THIS run's work if it was made
  // after the run began. Read back from the row rather than `Date.now()` so the two agree exactly.
  const startedAt = getIteration(iterationId)?.startedAt ?? Date.now();
  const lg = log.for('iteration');
  const maxParallel = Math.max(1, Math.round(kpi.max_parallel_tasks ?? 2));

  emit('iteration.started', {
    iterationId,
    trigger,
    base: base.slice(0, 8),
    restartOf: resume?.of ?? null,
    resumeFrom: resume?.from ?? null,
  });
  lg.info(
    resume
      ? `#${iterationId} restarting #${resume.of} from the "${resume.from}" phase`
      : `#${iterationId} started on ${cfg.workBranch}@${base.slice(0, 8)} (up to ${maxParallel} task(s) in parallel)`,
    { runId: iterationId },
  );

  let sandbox = null;
  let tokensIn = 0;
  let tokensOut = 0;
  const scores = {};
  let batchPlan = resume?.plan || null;
  // Coverage of the lines THIS change added. Kept because the provenance line reads it after the
  // gate has run; the behaviour gate needs no equivalent, since it writes its record where it runs.
  let coverageResult = null;
  let mutation = null;
  let copied = null;
  // Targets closed because the codebase already satisfied them. Kept at run scope so the failure
  // path can tell them apart from work that genuinely did not land.
  const satisfiedTargets = new Set();
  let taskIds = [];
  let implResult = null;
  let whole = null; // the last look at the whole change, with its tests: see repairRound.js
  let diffInfo = { diff: '', files: [], additions: 0, deletions: 0 };
  let status = 'error';
  let commitSha = null;
  let rolledBack = false;
  let provenanceStr = '';
  let currentPhase = null;

  // A restart skips every phase before the one it resumes at — the work those
  // phases produced is being replayed, not recomputed.
  let skipTo = resume?.from && RESUMABLE_FROM.has(resume.from) ? resume.from : null;
  const shouldRun = (name) => !skipTo || PHASES.indexOf(name) >= PHASES.indexOf(skipTo);
  const backToWork = () => { if (!shouldRun('implement')) skipTo = 'implement'; };

  const phase = async (name, fn) => {
    if (signal?.aborted) throw new Error('interrupted');
    if (!shouldRun(name)) {
      emit('iteration.phase', { iterationId, phase: name, status: 'skipped', summary: 'replayed from the restarted run' });
      return null;
    }
    currentPhase = name;
    const pid = startPhase(iterationId, name);
    emit('iteration.phase', { iterationId, phase: name, status: 'running' });
    try {
      const res = await fn();
      tokensIn += res?.tokensIn || 0;
      tokensOut += res?.tokensOut || 0;
      finishPhase(pid, 'ok', res?.summary, res, res?.score ?? null);
      emit('iteration.phase', { iterationId, phase: name, status: 'ok', summary: res?.summary, score: res?.score ?? null });
      return res;
    } catch (err) {
      finishPhase(pid, 'error', err.message);
      emit('iteration.phase', { iterationId, phase: name, status: 'error', summary: err.message });
      throw err;
    }
  };

  try {
    /* ---------------------------- plan the batch --------------------------- */
    await phase('catalog', () => catalog());

    // Rebuild the backlog from a real analysis of the code, but not every run — a deep
    // survey is expensive and the codebase doesn't change that fast. Every N iterations
    // (default 10) the Surveyor reads the actual repo and refreshes the backlog with
    // grounded items; the other runs just draw from what it found.
    const surveyEvery = Math.max(1, Math.round(kpi.survey_every_runs ?? 10));
    const nRun = totalIterations();
    const backlog = countFeaturesByStatus();
    const dueSurvey = !only && (backlog.pending < 3 || nRun % surveyEvery === 0);
    await phase('survey', async () => {
      if (!dueSurvey) return { summary: `skipped — next survey in ${surveyEvery - (nRun % surveyEvery)} run(s); ${backlog.pending} items queued` };
      return survey({ signal });
    });

    if (shouldRun('plan')) {
      batchPlan = await phase('plan', () => plan({ signal, iterationId, only }));
    }
    if (shouldRun('implement')) batchPlan = setAsideProtected(batchPlan);

    // Tasks the planner produced but that reference paths this repo doesn't have are
    // recorded — visibly, with the reason — rather than silently dropped, so the
    // operator can see exactly what the model got wrong about the codebase. And the
    // backlog item behind a doomed task gets a failure bump, so a fantasy feature the
    // model keeps re-imagining is eventually deferred instead of dropped every run.
    for (const rj of batchPlan?.rejected || []) {
      if (resume?.plan?.rejected?.includes(rj)) continue; // the run this one restarts already charged it
      const tid = startTask(iterationId, rj);
      finishTask(tid, 'failed', rj.pathIssue, [], rj.pathIssue);
      if (rj.featureId) bumpFeatureFailure(rj.featureId, iterationId, rj.pathIssue);
      if (rj.functionId) bumpFunctionFailure(rj.functionId, iterationId);
      emit('impl.task_finished', { iterationId, title: rj.title, ok: false, files: 0, agent: rj.agent, reason: rj.pathIssue });
    }

    if (!batchPlan?.tasks?.length) {
      const why = batchPlan?.rejected?.length
        ? `every planned task aimed at files it cannot work on (e.g. ${batchPlan.rejected[0].pathIssue})`
        : 'the planner returned no tasks';
      throw new Error(`no changes produced — ${why}`);
    }

    taskIds = batchPlan.tasks.map((t) => startTask(iterationId, t));
    for (const t of batchPlan.tasks) {
      if (t.functionId) setFunctionStatus(t.functionId, 'improving');
      if (t.featureId) setFeatureStatus(t.featureId, 'in_progress');
    }
    updateIteration(iterationId, { planTitle: batchPlan.title, planJson: JSON.stringify(batchPlan) });
    emit('iteration.plan', { iterationId, title: batchPlan.title, tasks: batchPlan.tasks.length, byAgent: batchPlan.byAgent });

    /* ------------------------------- sandbox ------------------------------- */
    sandbox = await createSandbox([], base);
    // What other software can use of this project, before anything changes it.
    let surface = null;
    try { surface = snapshotContract(sandbox); } catch (e) { lg.debug?.(`public surface not read: ${e.message}`, { runId: iterationId }); }

    // A restart replays the failed run's edits so the implementer picks up its own
    // work rather than starting from an empty tree.
    if (resume?.diff) {
      const applied = applyDiff(sandbox, resume.diff);
      if (applied.applied) {
        lg.info(`#${iterationId} replayed ${resume.diff.length} bytes of the failed run's changes${applied.partial ? ' (partially — the base had drifted)' : ''}`, { runId: iterationId });
        emit('iteration.replayed', { iterationId, of: resume.of, partial: !!applied.partial });
        const dropped = shouldRun('implement') ? await dropForbidden(sandbox) : [];
        if (dropped.length) lg.warn(`#${iterationId} left out of the replay what the operator protects now: ${nameFiles(dropped)}`, { runId: iterationId });
      } else {
        lg.warn(`#${iterationId} could not replay the previous changes (${applied.reason}) — implementing from scratch`, { runId: iterationId });
      }
      // The checks after the work judge the whole of it. With a part missing they would let half a change land.
      if (!applied.applied || applied.partial) backToWork();
    } else if (skipTo) {
      backToWork();
    }

    /* ----------------------------- implement ------------------------------- */
    if (shouldRun('implement')) {
      const iterationBrief = { title: batchPlan.title, theme: batchPlan.theme, lastFailure: resume?.failure?.kind === 'implementation' ? resume.failure : null };
      const told = (index, result) =>
        finishTask(taskIds[index], result.ok ? 'done' : 'failed', result.summary, result.filesChanged, result.error, result.proof, (result.tokensIn || 0) + (result.tokensOut || 0));
      for (const t of batchPlan.tasks) delete t.notDone;
      implResult = await phase('implement', async () => {
        const work = await implementParallel({
          accumulator: sandbox,
          base,
          tasks: batchPlan.tasks,
          taskIds,
          iterationId,
          // When we're restarting because the change was BROKEN, every task gets the
          // failure in hand so it fixes its own defect instead of re-deriving one.
          iterationBrief,
          maxParallel,
          onTaskStart: ({ index }) => markTaskRunning(taskIds[index]),
          onTaskFinish: ({ index, result }) => told(index, result),
          onWaveFinish: () => checkpointDiff(iterationId, sandbox, lg),
          signal,
        });
        const right = await putRight({
          sandbox, base, tasks: batchPlan.tasks, taskIds, results: work.results, rounds: getQualityGates().repairs, iterationId, iterationBrief, signal, onTask: told, logger: lg,
        });
        whole = right.look;
        const more = [right.repaired && `${right.repaired} corrected after the checks`, right.leftOut.length && `${right.leftOut.length} left out`].filter(Boolean);
        return { ...work, tokensIn: work.tokensIn + right.tokensIn, tokensOut: work.tokensOut + right.tokensOut, repaired: right.repaired, leftOut: right.leftOut, summary: [work.summary, ...more].join(' · ') };
      });
      // A run picked up later does not have these results: the plan says which parts of it are not in the change.
      implResult.results.forEach((r, i) => { if (r && !r.ok) batchPlan.tasks[i].notDone = String(r.error || r.summary || 'not done').slice(0, 300); });
      updateIteration(iterationId, {
        wavesJson: JSON.stringify(implResult.waves),
        planJson: JSON.stringify(batchPlan),
        parallelSavedMs: implResult.savedMs,
      });
    }

    diffInfo = await stageProductAndDiff(sandbox);
    updateIteration(iterationId, {
      filesChanged: diffInfo.files.length,
      additions: diffInfo.additions,
      deletions: diffInfo.deletions,
      diff: diffInfo.diff.slice(0, 200_000),
      // Persist the change as it stands RIGHT NOW: if anything below throws, this is
      // what a restart replays. Saving it here — before the graders can reject it —
      // is what makes a failed run recoverable at all.
      pendingDiff: replayable(diffInfo.diff),
    });

    /*
     * WORK THAT WAS ALREADY DONE IS CLOSED HERE, NOT LEFT IN THE QUEUE.
     *
     * An agent that inspects the codebase and reports the task already satisfied produces no diff,
     * so the run ends `empty` and never reaches the accounting at the bottom — the target stays
     * `pending` and is proposed again on the next run. Measured: the same test file was reissued
     * three separate times, each costing a full agent turn to rediscover it already had 28 tests.
     *
     * Marked improved here, before the empty-run throw, because there is genuinely nothing to
     * commit and waiting for a commit that cannot happen is what created the loop.
     */
    const satisfied = (implResult?.results || [])
      .map((r, i) => ({ r, t: batchPlan.tasks[i] }))
      .filter(({ r }) => r?.alreadySatisfied);
    for (const { r, t } of satisfied) {
      if (t?.functionId) { markFunctionImproved(t.functionId, iterationId); satisfiedTargets.add(`fn:${t.functionId}`); }
      if (t?.featureId) { markFeatureDone(t.featureId, iterationId); satisfiedTargets.add(`ft:${t.featureId}`); }
      lg.info(`"${t?.title || 'task'}" needed no change — ${r.summary}`, { runId: iterationId });
    }

    if (!diffInfo.files.length) {
      if (satisfied.length === (batchPlan.tasks || []).length && satisfied.length > 0) {
        // Every task was already done. That is a correct, complete outcome — reporting it as a
        // failed run would be false, and would put the targets back in the queue via the failure path.
        throw new Error(`nothing to do — ${satisfied.length} task(s) were already satisfied by the existing code`);
      }
      const cut = (implResult?.results || []).filter(cutShort);
      if (cut.length && cut.length === implResult.results.length) throw new Error(cut[0].error);
      throw new Error('no changes produced — the implementer made no edits');
    }

    // Two rules that need no grader, so they come before the graders are paid for.
    refuseForbidden(sandbox);
    wantsItsTest(sandbox);

    /* ------------------------------- grade --------------------------------- */
    // Who wrote it, so that somebody else reads it. A run picked up after the work no longer knows: then it is
    // who would write it today.
    const wrote = (implResult?.results || []).map((r) => r?.model).filter(Boolean);
    const writers = [...new Set(wrote.length ? wrote : batchPlan.tasks.map((t) => modelForAgent(t.agent, t).model))];
    /*
     * A change nobody read does not go on. It used to: a reviewer that did not answer was a 70, the mark
     * that passes. The run stops here with its work saved, and picks up at this same step.
     */
    const judged = (what, res) => {
      if (!res.unread) return res;
      if (res.tooLong) throw new Refused('the diff exceeded the change budget', `${what} was not made — ${res.unread}. Split the work into smaller changes.`);
      throw new Error(`${what} was not made — ${res.unread}`);
    };
    // Whoever reads the change is told what it was meant to do: not the tasks that are not in it.
    const inTheChange = () => batchPlan.tasks.filter((t, i) => (implResult ? implResult.results[i]?.ok : !t.notDone));
    /*
     * The first mark under its minimum goes back to who wrote the change, once in a run, and the same judge looks
     * again. A second one is the word of a judge who has already been answered.
     */
    let mayAnswer = !!implResult && getQualityGates().repairs > 0;
    const withAnswer = async (what, floor, judge) => {
      const first = judged(what, await judge(diffInfo));
      if (!mayAnswer || first.veto || first.parseIssues?.length || first.dead?.length || !(first.score < floor)) return first;
      mayAnswer = false;
      const { verdict, look } = await answerTheJudge({
        what, first, judge, sandbox, base, tasks: batchPlan.tasks, taskIds, results: implResult.results, iterationId, signal, logger: lg,
        onTask: (i, r) => finishTask(taskIds[i], 'done', r.summary, r.filesChanged, r.error, r.proof, (r.tokensIn || 0) + (r.tokensOut || 0)),
      });
      if (look) {
        whole = look;
        diffInfo = look.info;
        updateIteration(iterationId, {
          filesChanged: diffInfo.files.length, additions: diffInfo.additions, deletions: diffInfo.deletions,
          diff: diffInfo.diff.slice(0, 200_000), pendingDiff: replayable(diffInfo.diff),
        });
      }
      return verdict;
    };
    const readIt = (info) => review({ diff: info.diff, sandboxRoot: sandbox, tasks: inTheChange(), writers, floor: floorsOf(kpi).review, iterationId, signal });
    let reviewRes = await phase('review', () => withAnswer('the review', floorsOf(kpi).review, readIt));
    if (reviewRes) scores.review = reviewRes.score;
    // A new module that nothing imports is dead code — the exact "refactor that adds an
    // unused hook" hole. It's a hard veto: we do not commit cruft.

    const secRes = await phase('security', async () => {
      const res = await withAnswer('the security review', floorsOf(kpi).security, (info) => security({ diff: info.diff, writers, floor: floorsOf(kpi).security, signal }));
      if (res.before == null || !reviewRes) return res;
      // The code is not the one the reviewer read any more, so they read it again.
      reviewRes = judged('the review', await readIt(diffInfo));
      scores.review = reviewRes.score;
      return { ...res, tokensIn: res.tokensIn + (reviewRes.tokensIn || 0), tokensOut: res.tokensOut + (reviewRes.tokensOut || 0) };
    });
    if (secRes) scores.security = secRes.score;
    const deadFindings = reviewRes?.dead || [];
    const unusedNewFiles = deadFindings.filter((d) => d.kind === 'unused-file');
    // A change that introduces a secret or strips a security control is a hard veto — an
    // autonomous agent must never weaken security, no matter its overall score.
    const securityVeto = secRes?.veto ? secRes.findings || [] : [];

    const regRes = await phase('regression', () => regressionCheck({ root: sandbox, declared: batchPlan.tasks.flatMap((t) => t.breaks || []) }));
    if (regRes) scores.regression = regRes.score;

    // They ran when the work was finished. The same files give the same answer, so they run again only if something changed.
    const testRes = await phase('test', () => (whole?.tests && whole.tree === treeOf(sandbox)
      ? whole.tests
      : test({ sandboxRoot: sandbox, changedPaths: diffInfo.files, iterationId, baseCommit: base })));

    // Was the suite actually run in isolation? Recorded on the run, because "the tests passed" and
    // "the tests passed in a sandbox that could not touch this machine" are different claims, and
    // only one of them is true on a host with no container runtime.
    if (testRes?.isolation) {
      updateIteration(iterationId, { isolation: JSON.stringify(testRes.isolation) });
      if (!testRes.isolation.isolated) {
        lg.info(`verification was NOT isolated — ${testRes.isolation.reason}`, { runId: iterationId });
      }
    }

    // AUTO-BISECT: the suite fails AND it already failed at the base — an earlier fleet commit broke
    // it, not this change. Kick off a background bisect so the real culprit (and its one-click
    // revert) is waiting on the Reliability page instead of a human having to notice.
    if (testRes?.preExisting) {
      const started = startBisect({ limit: 20 });
      lg.warn(
        `pre-existing regression detected (also fails at base ${String(base).slice(0, 8)}) — ` +
        `${started ? 'auto-bisect started to find the culprit commit' : 'a bisect is already running'}`,
        { runId: iterationId },
      );
    }
    if (testRes) scores.test = testRes.score;

    /* ----------------------------- workbench ------------------------------- */
    // Does the application still actually run? If not, the workbench agent gets two
    // shots at repairing what the iteration broke before we call it a failure.
    const wbRes = await phase('workbench', async () => {
      let wb = await verifyLocalExecution({ sandboxRoot: sandbox, iterationId, signal, baseCommit: base, files: diffInfo.files });
      if (!wb.ok) {
        const healed = await healBoot({
          sandboxRoot: sandbox,
          iterationId,
          diff: diffInfo.diff,
          diffFiles: diffInfo.files,
          baseCommit: base,
          initial: wb,
          signal,
        });
        wb = healed.result;
        if (healed.healed) {
          // The repair changed files — re-stage so the commit and the graders see them.
          diffInfo = await stageProductAndDiff(sandbox);
          updateIteration(iterationId, {
            filesChanged: diffInfo.files.length,
            additions: diffInfo.additions,
            deletions: diffInfo.deletions,
            diff: diffInfo.diff.slice(0, 200_000),
            pendingDiff: replayable(diffInfo.diff),
          });
        }
      }
      return { score: wb.score, summary: wb.summary, ok: wb.ok, checks: wb.checks };
    });
    if (wbRes) scores.workbench = wbRes.score;

    const total = aggregate(scores, kpi);
    updateIteration(iterationId, {
      reviewScore: scores.review ?? null,
      securityScore: scores.security ?? null,
      regressionScore: scores.regression ?? null,
      testScore: scores.test ?? null,
      workbenchScore: scores.workbench ?? null,
      totalScore: total,
      // The weights can be changed later, and the total of this run must still be explained.
      scoreRule: JSON.stringify({ weights: weightsOf(kpi), bar: kpi.rollback_threshold ?? 60, floors: floorsOf(kpi) }),
    });

    /* ------------------------------ finalize ------------------------------- */
    await phase('finalize', async () => {
      const bar = scoreBar(kpi.rollback_threshold ?? 60);
      // Again: repairing the start of the application may have written files since the first look.
      refuseForbidden(sandbox);
      wantsItsTest(sandbox);

      if (regRes?.veto) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(`regression veto — ${regRes.removed.length} public item(s) removed`);
      }
      // CODE THAT DOES NOT PARSE.
      //
      // The review grader returns 0 with the parse errors attached, and 0 was all it did: review
      // weighs 0.2, so a file that does not compile still totalled ~80 against a threshold of 60 and
      // committed. Two runs landed syntactically broken files on the work branch that way.
      //
      // This is not a matter of degree like a style opinion — the file is not valid source. Nothing
      // downstream (tests, boot, a human review) can mean anything about code that cannot be parsed.
      const parseIssues = reviewRes?.parseIssues || [];
      if (parseIssues.length) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(`parse veto — ${parseIssues.length} file(s) do not compile: ${parseIssues.slice(0, 3).join(' | ')}`);
      }

      if (unusedNewFiles.length) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(`dead-code veto — ${unusedNewFiles.map((d) => d.file).join(', ')} imported by nothing`);
      }
      if (securityVeto.length) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(`security veto — ${securityVeto[0].message}`);
      }

      // TESTS THAT THIS CHANGE BROKE.
      //
      // There was no veto here at all — a failing suite only lowered a WEIGHTED AVERAGE, and the
      // arithmetic made that meaningless: test carries 0.15, so a change with every test red and
      // everything else near-perfect scores 83 against a threshold of 60. It commits. Six runs in
      // the last twenty-five committed with `test = 0`.
      //
      // Only suites this change actually broke veto. A suite that was already red is someone else's
      // regression and is reported (and bisected) rather than blamed on whoever touched the repo
      // next — see the attribution in `graders.test`.
      if (testRes?.broke?.length) {
        rolledBack = true;
        status = 'rolled_back';
        const names = testRes.broke.map((b) => `${b.project} (${b.id})`).join(', ');
        throw new Error(`test veto — this change broke ${testRes.broke.length} previously-passing suite(s): ${names}`);
      }
      // REFACTOR SAFETY (Architecture Gap C): a structural/refactor change that adds code but
      // deletes NOTHING has duplicated instead of replacing — the #54 failure. Zero deletions on
      // a refactor is the unambiguous signature (a real refactor always removes the moved code).
      // One definition of "this claims to be a refactor", shared with the behaviour gate. Two copies
      // would let an agent dodge one rule by phrasing its way around the other.
      const refactorIntent = isRefactorIntent(batchPlan);
      if (refactorIntent && diffInfo.deletions === 0 && diffInfo.additions >= 30) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error('refactor veto — a structural change added code but deleted nothing (it duplicated instead of replacing)');
      }
      // CHANGE-SIZE BUDGET (ISL_IMPROVE): a diff past the hard cap is a runaway, not a reviewable
      // improvement — veto it. Refactors get a larger allowance since they legitimately move code.
      const budget = checkChangeBudget({ filesChanged: diffInfo.files.length, additions: diffInfo.additions, refactor: refactorIntent });
      if (budget.level === 'veto') {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(budget.reason);
      }
      if (wbRes && !wbRes.ok) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(`${onlyAttacks(wbRes.checks) ? 'an attack goes through' : 'the app does not boot'} — ${wbRes.summary}${getQualityGates().requireGreenBuild ? ' (quality gate requireGreenBuild = on)' : ''}`);
      }

      // Two methods with one name in a class: the file is valid and the second one silently wins. Looked for
      // in the files as they are now, because a later wave may have repaired what an earlier one broke.
      const twice = diffInfo.files.flatMap((file) => {
        let now;
        try { now = fs.readFileSync(path.join(sandbox, file), 'utf8'); } catch { return []; }
        return newDuplicateMembers(file, fileAtBase(sandbox, file), now).map((d) => ({ file, name: `${d.cls}.${d.name}` }));
      });
      if (twice.length) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Refused(
          'a class member is defined twice',
          `duplicate-member veto — ${twice.slice(0, 3).map((d) => `${d.file} defines ${d.name} twice`).join(', ')}; the second definition silently replaces the first${blameFor(implResult, twice)}`,
        );
      }

      /*
       * DID THE CHANGE DO WHAT THE TASK SAID? (see intentGate.js for the run that motivated this)
       *
       * Run #426's task was "Resolve TODO in routes/search.js regarding userPrefs". The implementer
       * resolved it by deleting the personalisation block the TODO referred to. Every mechanical
       * gate passed — it compiles, exports nothing new, breaks no suite, boots fine — because none
       * of them asks whether this is the change that was requested. The reviewer did object, with a
       * 55, and was outvoted by arithmetic: review weighs 0.2, so the total came to 90 and it
       * committed. A live search feature lost its personalisation in production.
       *
       * Both rules below are deterministic and both are about intent rather than mechanics.
       */
      /*
       * SCOPE: un identificatore usato e legato da nessuna parte.
       *
       * Nessun altro gate lo vede. Il parse gate esegue node --check e t(...) e sintassi valida;
       * i test coprono quella riga solo se una suite la esercita; il boot riesce, perche il throw
       * arriva quando un utente apre il pannello. Il reviewer ha dato 95/100 al cambio che ha
       * rotto la barra di ricerca: leggere lo scope fra componenti sorelle e proprio cio che un
       * modello non fa in modo affidabile e una macchina fa perfettamente.
       *
       * Consultivo di default: su 220 file sani ne segnala 3 a torto, e una veto che blocca
       * lavoro buono viene disattivata portandosi via anche i ritrovamenti veri.
       */
      /*
       * Marcatori di conflitto: veto duro, senza modalità consultiva.
       *
       * Gli altri gate partono consultivi perché sbagliano qualche volta e una veto che blocca
       * lavoro buono viene disattivata. Questo non ha quel problema: sette `<` a inizio riga seguiti
       * da un nome non compaiono in nessun codice valido. E il costo di lasciarlo passare è già
       * misurato — un file di test è rimasto in HEAD con i marcatori dentro per oltre duecento
       * iterazioni, invalido alla prima riga, senza che nessun gate se ne accorgesse.
       */
      const conflicts = checkConflictMarkers(diffInfo.diff);
      if (conflicts.veto) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(`conflict veto — ${conflicts.summary}${blameFor(implResult, conflicts.findings)}`);
      }
      if (scopeGateMode() !== 'off') {
        const scope = checkScope(diffInfo.diff, { root: sandbox });
        if (scope.veto && scopeGateMode() === 'enforce') {
          rolledBack = true;
          status = 'rolled_back';
          throw new Error(`scope veto — ${scope.summary}${blameFor(implResult, scope.findings)}`);
        }
        if (scope.veto) lg.warn(`scope (advisory, does not block): ${scope.summary}`, { runId: iterationId });
        else if (scope.checked) lg.info(`scope: ${scope.summary}`, { runId: iterationId });
      }
      const intent = checkIntentPreserved(batchPlan, diffInfo.diff);
      if (intent.veto) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(`intent veto — ${intent.summary}`);
      }
      /*
       * A SCHEMA FIELD WITH NO MIGRATION. Run #91 added  to the listings service's
       * read-only User mirror and shipped no migration. It parses, it exports nothing, no suite
       * covers it, and the app BOOTS — Prisma only checks a field against the database when a query
       * runs. Weeks later it surfaced as "business users have disappeared": every User read from
       * that service was asking Postgres for a column that has never existed.
       */
      const schemaCheck = checkSchemaMigrations(diffInfo.diff, diffInfo.files);
      if (schemaCheck.veto) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(`schema veto — ${schemaCheck.summary}`);
      }
      /*
       * Le soglie per dimensione, al posto del veto su misura che c'era solo per il review.
       *
       * Stesso effetto di prima per il review (soglia 70, immutata), ma la regola ora vale per
       * tutte le dimensioni ed è configurabile: aggiungere una soglia non richiede piu' di
       * modificare questo file. Il messaggio nomina la dimensione e i due numeri, perché "punteggio
       * sotto soglia" senza dire quale non aiuta nessuno a capire cosa correggere.
       */
      const breaches = floorBreaches(scores, kpi);
      if (breaches.length) {
        rolledBack = true;
        status = 'rolled_back';
        const detail = breaches.map((b) => `${b.dim} ${b.score} < ${b.floor}`).join(', ');
        throw new Error(
          `floor veto — ${detail}. One score under its own minimum refuses the change, however high the total is.`,
        );
      }

      // BEHAVIOUR-PRESERVATION GATE. A refactor that changes what the software does is a bug wearing
      // a refactor's name, and "the tests pass" cannot tell the two apart: it never asks what the
      // tests did BEFORE. Only refactors pay the cost of a second full suite run, because behaviour
      // preservation is their definition and not a feature's goal.
      if (refactorIntent) {
        const behaviour = await checkBehaviourPreserved({
          sandboxRoot: sandbox,
          baseCommit: base,
          projectDirs: projectsTouched(sandbox, diffInfo.files).slice(0, 4),
          logger: lg,
        });
        // Written here, before the veto below can throw. This result used to live only in a local
        // variable and a log line, under a comment claiming it was recorded on the iteration — so
        // the one run it mattered most for, the vetoed one, kept no trace of what the gate saw.
        updateIteration(iterationId, {
          behaviourJson: JSON.stringify({
            checked: behaviour.checked,
            veto: behaviour.veto,
            summary: behaviour.summary,
            reason: behaviour.reason,
            violations: behaviour.violations,
            notes: behaviour.notes,
            projects: behaviour.projects,
          }),
        });
        for (const n of behaviour.notes) lg.info(`behaviour: ${n}`, { runId: iterationId });
        if (behaviour.veto) {
          rolledBack = true;
          status = 'rolled_back';
          throw new Error(`behaviour veto — ${behaviour.reason}`);
        }
        if (!behaviour.checked) {
          // Not a veto, but it must not read as a pass either.
          lg.warn(`${behaviour.summary}`, { runId: iterationId });
        }
      }
      /*
       * COVERAGE OF THE LINES THIS CHANGE ADDED (ISL_IMPROVE §1, P0).
       *
       * The whole-repo percentage cannot see a change: twenty new untested lines inside a module at
       * 92% move it to 91.8%, which is less than the noise. This measures the diff itself.
       *
       * It runs LAST among the gates on purpose. It is the most expensive check in the pipeline — a
       * second, instrumented pass over the suite — so it is only worth paying for on a change that
       * has already survived review, security, regression, dead-code and the tests.
       */
      if (coverageGateMode() !== 'off') {
        coverageResult = await changedLineCoverage({
          sandboxRoot: sandbox,
          diff: diffInfo.diff,
          changedPaths: diffInfo.files,
          logger: lg,
        }).catch((e) => ({ applicable: false, reason: `coverage gate errored: ${e.message}` }));

        const verdict = coverageVerdict(coverageResult, { minPct: coverageGateFloor() });
        coverageResult.verdict = verdict;

        // Persisted BEFORE the veto below, not after: a change rolled back for thin coverage is
        // precisely the run whose coverage record someone will want to read, and a `throw` on the
        // next line would take it with it.
        updateIteration(iterationId, {
          coverageJson: JSON.stringify(compactCoverage(coverageResult, {
            mode: coverageGateMode(), floor: coverageGateFloor(), verdict,
          })),
        });

        if (verdict.pass) {
          lg.info(`coverage of changed lines: ${verdict.reason}`, { runId: iterationId });
        } else if (coverageGateMode() === 'enforce') {
          rolledBack = true;
          status = 'rolled_back';
          throw new Error(`coverage veto — ${verdict.reason}`);
        } else {
          // Advisory: the number is recorded and surfaced, but it does not stop the change. Saying
          // "advisory" out loud matters — a warning an operator reads as a veto is a lie either way.
          lg.warn(`coverage of changed lines is low (advisory, not blocking) — ${verdict.reason}`, { runId: iterationId });
        }
      }

      /* DID SOMEBODY ELSE WRITE IT? (see copiedCode.js) Read where the libraries are installed: in the project, not in the copy. */
      if (copiedMode() !== 'off') {
        copied = { ...await checkCopied(diffInfo.diff, { sandbox }), mode: copiedMode() };
        updateIteration(iterationId, { copiedJson: JSON.stringify(copied) });
        if (copied.serious) lg.warn(copied.serious, { runId: iterationId });
        else if (copied.missed) lg.warn(`it is not known whether code of somebody else was copied: ${copied.missed}`, { runId: iterationId });
        else lg.info(`copied code: ${copied.found.length} piece(s) with a licence that allows it, ${copied.packages} package(s) read`, { runId: iterationId });
        if (copied.serious && copied.mode === 'enforce') {
          throw new Refused('the change copies code of somebody else', `copied-code veto — ${copied.serious}. Write it again without copying, or ask a person who can decide on the licence.`);
        }
      }

      /*
       * WOULD THE TESTS NOTICE A MISTAKE? (see mutationCheck.js) After everything else, because it runs the
       * suite up to three more times; and before the threshold, because its record belongs to this run.
       */
      if (mutationMode() !== 'off' && testRes?.results?.length && !(total != null && total < bar.min)) {
        mutation = await mutationCheck({ root: sandbox, diff: diffInfo.diff, changed: diffInfo.files, results: testRes.results, signal })
          .catch((e) => { if (signal?.aborted) throw e; return { checked: false, reason: e.message, tried: 0, noticed: 0, missed: [] }; });
        updateIteration(iterationId, { mutationJson: JSON.stringify({ ...mutation, mode: mutationMode() }) });
        const where = mutation.missed.map((m) => `${m.file}:${m.line} (${m.from} → ${m.to})`).join(', ');
        lg[mutation.missed.length ? 'warn' : 'info'](`usefulness of the tests: ${sayMutation(mutation)}${where ? `; not noticed: ${where}` : ''}`, { runId: iterationId });
        if (mutationVeto(mutation) && mutationMode() === 'enforce') {
          throw new Refused('the tests do not notice a mistake', `useless-test veto — ${sayMutation(mutation)}: ${where}. A test has to fail when the code it is about is wrong.`);
        }
      }

      if (total != null && total < bar.min) {
        rolledBack = true;
        status = 'rolled_back';
        throw new Error(`score ${total} < threshold ${bar.min}${bar.because} — rolled back`);
      }

      // PROVENANCE (ISL_IMPROVE §1): every commit records exactly what produced it — the
      // model, the specialists that worked, and the gates it passed — so any change is
      // explainable and auditable after the fact.
      const byAgent = Object.entries(batchPlan.byAgent || {}).map(([a, n]) => `${a}×${n}`).join(' ');
      const provenance =
        `Provenance: model ${writers.join(', ') || ollamaCfg.model}${reviewRes?.model ? ` · reviewed by ${reviewRes.model}` : ''} · agents ${byAgent || '—'} · ` +
        `gates passed [review ${scores.review ?? '—'} · security ${scores.security ?? '—'}${secRes?.findings?.length ? ` (${secRes.findings.length} scan finding(s))` : ''} · ` +
        `regression ${scores.regression ?? '—'} · tests ${testRes?.summary || scores.test} · dead-code ${deadFindings.length ? deadFindings.length : 'clean'}` +
        // Coverage of the change's OWN lines. `n/a` states plainly that it could not be measured;
        // omitting it would let a reader assume the gate ran and was satisfied.
        ` · changed-line coverage ${coverageResult?.applicable ? `${coverageResult.pct}% of ${coverageResult.executable}${coverageGateMode() === 'advisory' ? ' (advisory)' : ''}` : 'n/a'}` +
        ` · planted mistakes noticed ${mutation?.checked ? `${mutation.noticed}/${mutation.tried}` : 'n/a'}]`;
      const msg =
        `[ai-iter#${iterationId}] ${batchPlan.title}\n\n` +
        `Score ${total}/100 (review ${scores.review ?? '—'} · sec ${scores.security ?? '—'} · ` +
        `reg ${scores.regression ?? '—'} · test ${scores.test ?? '—'} · workbench ${scores.workbench ?? '—'})\n` +
        `${diffInfo.files.length} file(s) changed across ${inTheChange().length} task(s).\n\n` +
        `${provenance}\n\n` +
        `Generated autonomously by ISL. Co-Authored-By: ${AGENT_IDENTITY.name} <${AGENT_IDENTITY.email}>`;
      // IDEMPOTENCY (ISL_IMPROVE "durable queue", the at-least-once half). A replayed run must
      // never produce a second commit. `assertNotAlreadyCommitted` refuses if this iteration's work
      // is already on the branch — see idempotency.js for why the check is time-scoped.
      assertNotAlreadyCommitted(iterationId, startedAt);

      commitSha = await commitStaged(sandbox, msg);
      moveBranch(cfg.workBranch, commitSha, base);
      status = 'committed';
      provenanceStr = provenance;

      // Persist the landing IMMEDIATELY, before any bookkeeping.
      //
      // This used to be written ~100 lines later, after the health snapshot, the review-queue
      // enqueue, the PR publisher and the whole memory-learning block. A process death anywhere in
      // that window left a row still saying `running` for a change that HAD landed — so the reaper
      // would call it interrupted, and the salvage path would replay its diff and commit the same
      // work twice. Two synchronous statements right after the git write shrink that window to
      // approximately nothing, and the guards in the reaper and the salvage query close what is left.
      updateIteration(iterationId, { status: 'committed', commitSha, branch: cfg.workBranch, resumable: 0 });
      attestChange(iterationId, { commitSha, diff: diffInfo.diff, models: writers.length ? writers : [ollamaCfg.model], reviewer: reviewRes?.model ?? null, agents: batchPlan.byAgent, scores, total });
      lookCommitted(iterationId, commitSha); // the next run starts from these pictures
      attacksCommitted(iterationId, commitSha);
      return { summary: `Committed ${commitSha.slice(0, 8)} to ${cfg.workBranch} (score ${total})` };
    });

    /* --------------------------- backlog bookkeeping ----------------------- */
    const landed = status === 'committed';

    // Codebase health snapshot on every commit → the trend line shows whether ISL is
    // actually improving the codebase over time (honest, deterministic metric).
    if (landed && commitSha) {
      try { recordHealthSnapshot({ commitSha }); announceHealthDrop(); } catch { /* best-effort */ }

      /*
       * SCHEMA INTEGRITY AFTER THE COMMIT.
       *
       * Prisma validates a model field against the real table only when a query runs, so a schema
       * that no longer matches the database passes every gate: it parses, it exports nothing, no
       * suite covers it, and the service boots. Run #91 landed `trustScore` on a model with no
       * migration behind it, and the damage appeared weeks later as "business users have
       * disappeared" — every `User` read from that service asking for a column that never existed.
       *
       * Deliberately AFTER the commit and non-blocking. The pre-commit `schemaGuard` is what stops
       * a bad diff; this answers a different question — is the deployed state consistent RIGHT NOW,
       * whatever put it that way — and it needs a live database, which is not something a run may
       * depend on. A drift is reported, never silently repaired: a tool that "fixes" this by
       * editing a schema or altering a table could destroy exactly what it exists to protect.
       */
      try {
        const integrity = await verifyAfterCommit({ iterationId, commitSha });
        if (integrity.checked && !integrity.ok) {
          notify({
            kind: 'regression',
            severity: 'critical',
            title: 'Schema drift after this commit',
            body: `${integrity.summary}. Queries selecting those columns fail at runtime, however healthy the service looks.`,
            link: 'runtime',
          });
        }
      } catch { /* a diagnostic must never fail the run it observes */ }

      // HUMAN REVIEW QUEUE: classify the landed change by its blast radius + the acting agent's
      // trust. Low-risk work by a trusted agent is auto-approved; risky or probationary work is
      // held as PENDING for a human. Advisory (the change already landed) so the loop never stalls.
      try {
        const blast = blastRadiusForTask({ files: diffInfo.files }); // uses the pre-commit graph
        const dominantAgent = Object.entries(batchPlan.byAgent || {}).sort((a, b) => b[1] - a[1])[0]?.[0]
          || batchPlan.tasks[0]?.agent || 'implementer';
        const area = batchPlan.tasks.find((t) => t.area)?.area || null;
        let contract = null;
        try { if (surface) contract = diffContracts(surface, snapshotContract(sandbox)); } catch (e) { lg.warn(`the public surface could not be compared: ${e.message}`, { runId: iterationId }); }
        enqueueReview({
          iterationId, agent: dominantAgent, area, title: batchPlan.title, commitSha, blast,
          filesChanged: diffInfo.files.length, additions: diffInfo.additions, deletions: diffInfo.deletions,
          files: committedPaths(commitSha), contract, plannedBreaking: regRes?.declared ?? [], copied: copiedToDecide(copied),
          authoredBy: getUser(whoAsks())?.email, // the person who started this run: the loop is nobody's
        });
      } catch (e) { lg.warn?.(`review-queue enqueue failed: ${e.message}`, { runId: iterationId }); }

      try {
        const back = releaseRepaired(diffInfo.files);
        if (back.length) lg.info(`judged again after this change to their file: ${back.join('; ').slice(0, 300)}`, { runId: iterationId });
      } catch (e) { lg.warn(`unstable tests could not be released: ${e.message}`, { runId: iterationId }); }

      invalidateBlastGraph(); // the import graph changed — next blast-radius query rebuilds it
      invalidateKnowledgeIndex(); // files changed — next knowledge query rebuilds the index
    }

    // PULL-REQUEST PUBLISHER (ISL_IMPROVE §4): a landed change becomes a reviewable PR
    // (opened on GitHub when configured, else a draft file) — fire-and-forget, never blocks.
    if (landed && commitSha) {
      publishPullRequest({
        iterationId, commitSha, title: batchPlan.title, total: getIteration(iterationId).scores.total,
        scores, provenance: provenanceStr, filesChanged: diffInfo.files.length, plan: batchPlan,
      }).catch(() => {});
    }
    let improvements = 0;
    let featuresDone = 0;
    batchPlan.tasks.forEach((t, i) => {
      const r = implResult?.results?.[i];
      const taskLanded = (r ? r.ok : !t.notDone) && landed;
      if (taskLanded && t.functionId) {
        markFunctionImproved(t.functionId, iterationId);
        improvements++;
      } else if (taskLanded && t.featureId) {
        markFeatureDone(t.featureId, iterationId);
        featuresDone++;
      } else if (cutShort(r)) {
        releaseClaims([t]);
      } else {
        const reason = rolledBack ? 'iteration rolled back' : r?.summary || 'no change produced';
        if (t.functionId) bumpFunctionFailure(t.functionId, iterationId);
        if (t.featureId) bumpFeatureFailure(t.featureId, iterationId, reason);
      }
    });
    const deferred = autoDeferFailing();
    if (deferred.functions || deferred.features) {
      lg.info(`auto-deferred ${deferred.functions} function(s) + ${deferred.features} feature(s) after repeated failures`, { runId: iterationId });
    }

    /* --------------------------- shared memory: learn ---------------------- */
    // Memory is not just an error log — it is the fleet's accumulated know-how. Record
    // what WORKED (per specialist, as a reusable pattern) and turn any dead-code finding
    // into a durable pitfall, so the next run reuses wins and stops repeating mistakes.
    try {
      if (landed) {
        batchPlan.tasks.forEach((t, i) => {
          const r = implResult?.results?.[i];
          if (!r?.ok || !r.filesChanged?.length) return;
          remember({
            scope: `agent:${t.agent}`,
            kind: 'pattern',
            title: `Shipped: ${String(t.title).slice(0, 110)}`,
            content: `Landed in ${r.filesChanged.slice(0, 4).join(', ')}${t.area ? ` (${t.area})` : ''}. Approach that passed review+tests.`,
            source: 'engine:committed',
          });
        });
        if (batchPlan.theme) {
          remember({ scope: 'global', kind: 'insight', title: `Theme that landed: ${String(batchPlan.theme).slice(0, 110)}`, content: `Iteration #${iterationId} committed (score ${total}).`, source: 'engine:committed' });
        }
      }
      if (deadFindings.length) {
        // One durable, universal lesson (deduped) — every agent sees this on its next run.
        remember(lessonFor({ kind: KIND.IMPLEMENTATION, code: 'dead-code' }));
      }

    } catch (memErr) {
      lg.warn?.(`memory learning skipped: ${memErr.message}`, { runId: iterationId });
    }

    updateIteration(iterationId, {
      status,
      commitSha,
      branch: cfg.workBranch,
      rolledBack,
      improvements,
      featuresDone,
      tokensIn,
      tokensOut,
      resumable: 0,
      finishedAt: Date.now(),
    });

    const totalScore = getIteration(iterationId).scores.total;
    emit('iteration.finished', {
      iterationId, status, total: totalScore, rolledBack, commitSha, improvements, featuresDone,
      // Feed the Risk manager: security/safety findings and dead-code from this run.
      securityFindings: secRes?.findings || [],
      deadCode: deadFindings.length,
    });
    notify({
      kind: 'iteration',
      severity: 'info',
      title: `Iteration #${iterationId} committed (score ${totalScore})`,
      body: batchPlan.title,
      link: `iteration:${iterationId}`,
    });
    lg.info(
      `#${iterationId} ${status} · score ${totalScore} · +${improvements} impr/+${featuresDone} feat` +
        (implResult ? ` · saved ~${Math.round(implResult.savedMs / 1000)}s via parallelism` : ''),
      { runId: iterationId },
    );
    return { iterationId, status, total: totalScore, commitSha, rolledBack };
  } catch (err) {
    /* ------------------------------ triage --------------------------------- */
    // The whole point: say WHY it failed — was the run merely stopped, or is the
    // change genuinely broken? — and leave behind everything a restart needs.
    if (err instanceof Refused) rolledBack = true;
    const verdict = verdictOf(err, {
      phase: currentPhase,
      filesChanged: diffInfo.files.length,
      aborted: !!signal?.aborted,
      reason: signal?.reason,
      rolledBack,
    });

    status =
      verdict.kind === KIND.INTERRUPTION
        ? 'interrupted'
        : rolledBack
          ? 'rolled_back'
          : diffInfo.files.length === 0
            ? 'empty'
            : 'error';

    /* ------------------- charge the failure to what it targeted ------------- */
    /*
     * A VETOED RUN MUST COUNT AGAINST ITS TARGETS, OR IT WILL BE ATTEMPTED FOREVER.
     *
     * The accounting — `bumpFunctionFailure` per task, then `autoDeferFailing()` at three strikes —
     * already existed, correct and complete, at the END of the success path. A veto throws straight
     * past it, so the one outcome that should raise a counter was the one that never did.
     *
     * Measured: `services/listings/src/hardening.js` failed the parse gate on **nine consecutive
     * runs**, and every function in it still read `failures = 0`. Across 1639 functions exactly one
     * had ever reached the deferral threshold. The queue could not learn that a target was hopeless,
     * so it kept spending whole runs rediscovering it.
     *
     * ONLY IMPLEMENTATION FAILURES COUNT. This is not a detail — it is most of the data.
     *
     * Measured over 120 runs: of 148 failed tasks, **120 were `fetch failed`** — the model server
     * dropping mid-generation, split evenly between two agents. Those classify as INTERRUPTION (the
     * run was stopped, not judged), and charging them would mean three network blips permanently
     * retire a piece of work that nothing is wrong with — the queue would quietly shrink every time
     * Ollama restarted.
     *
     * A target earns a strike when the change itself was refused — a veto, a broken file, a
     * duplicating refactor. That is evidence about the work. Everything else is weather.
     *
     * The accounting itself lives in `chargeFailureToTargets` so it can be tested. This block is
     * inside a catch inside a 900-line function; the identical logic sat here, correct and never
     * executed, for months precisely because nothing could reach it.
     */
    if (verdict.kind === KIND.IMPLEMENTATION) {
      try {
        const { deferred } = chargeFailureToTargets(
          (batchPlan?.tasks || []).filter((_, i) => !cutShort(implResult?.results?.[i])),
          iterationId,
          String(err.message || '').slice(0, 240),
          satisfiedTargets,
        );
        if (deferred.functions || deferred.features) {
          lg.warn(
            `stopped retrying ${deferred.functions} function(s) + ${deferred.features} feature(s) — `
            + 'three runs each and none of them landed',
            { runId: iterationId },
          );
        }
      } catch (e) {
        // Accounting must never be the reason a failed run fails differently.
        lg.debug?.(`could not record the failure against the backlog: ${e.message}`, { runId: iterationId });
      }
    }

    /* ------------------------ learn from the FAILURE ----------------------- */
    // The success path already writes lessons; the failure path did not, because a veto `throw`s
    // straight past it. So the most frequent genuine failure — a "refactor" that added code and
    // deleted none — fired 7 times in 60 runs and taught the fleet nothing each time. A gate that
    // only refuses is a gate nobody learns from.
    //
    // Interruptions are excluded on purpose: the run was stopped, not judged, and there is nothing
    // to learn from someone restarting the server.
    if (verdict.kind === KIND.IMPLEMENTATION) {
      try {
        // The Reliability manager writes the same lesson when it hears of the run. One source for both, or
        // the last writer would decide under which name its effect is counted.
        // Also scoped per acting agent, because these are habits rather than one-off slips.
        const agents = new Set((batchPlan?.tasks || []).map((t) => t.agent).filter(Boolean));
        for (const agentId of [null, ...agents]) {
          const lesson = lessonFor(verdict, { agentId });
          if (lesson) remember(lesson);
        }
      } catch (memErr) {
        lg.warn?.(`failure learning skipped: ${memErr.message}`, { runId: iterationId });
      }
    }

    // Keep the plan so a restart doesn't have to re-derive it, and the diff so it
    // can replay the work.
    updateIteration(iterationId, {
      status,
      error: err.message,
      rolledBack,
      tokensIn,
      tokensOut,
      ...(batchPlan ? { planJson: JSON.stringify(batchPlan) } : {}),
      // An empty run has no diff to score — null the scores so it can't average in as a 100.
      ...(status === 'empty'
        ? { totalScore: null, reviewScore: null, securityScore: null, regressionScore: null, testScore: null, workbenchScore: null }
        : {}),
      finishedAt: Date.now(),
    });
    recordFailure(iterationId, verdict, diffInfo.diff ? replayable(diffInfo.diff) : null);

    // Release the backlog items this run had claimed.
    releaseClaims(batchPlan?.tasks);

    emit('iteration.finished', {
      iterationId,
      status,
      error: err.message,
      failure: verdict,
      resumable: verdict.resumable,
    });
    notify({
      kind: verdict.kind === KIND.INTERRUPTION ? 'system' : 'rollback',
      severity: verdict.kind === KIND.INTERRUPTION ? 'warn' : 'error',
      title: `Iteration #${iterationId} — ${verdict.title}`,
      body: verdict.explanation,
      link: `iteration:${iterationId}`,
    });
    // Being stopped is not an error: it must not count among the errors of the fleet.
    lg[verdict.kind === KIND.INTERRUPTION ? 'warn' : 'error'](`#${iterationId} ${status} — ${verdict.title}: ${verdict.explanation}`, { runId: iterationId });

    return { iterationId, status, error: err.message, failure: verdict, resumable: verdict.resumable };
  } finally {
    if (sandbox) await removeWorktree(sandbox);
  }
}

/**
 * Restart a failed iteration from the changes it had already produced.
 *
 * This is not "run it again". The failed run's plan and its diff are both carried
 * forward: the diff is replayed into the fresh sandbox so the implementer is looking
 * at its own work, and where it resumes depends on WHY it died —
 *
 *   interrupted   → the work is innocent. Continue from the phase that was cut short.
 *   implementation→ the work is broken. Go back to `implement`, with the failure quoted,
 *                   so the defect gets fixed rather than rediscovered.
 */
export async function restartIteration(id, { trigger = 'restart', signal } = {}) {
  const prev = getIteration(id, { withDiff: true });
  if (!prev) throw new Error(`iteration #${id} not found`);
  if (!prev.failure) throw new Error(`iteration #${id} did not fail — there is nothing to restart`);

  refuseOverBudget(); // before it counts as a restart

  const diff = getPendingDiff(id);
  const from = prev.failure.resumeFrom || 'implement';

  updateIteration(id, { restarts: (prev.restarts || 0) + 1 });
  log.for('iteration').info(`restarting #${id} (${prev.failure.kind}) from the "${from}" phase`);

  return runIteration({
    trigger,
    signal,
    resume: {
      of: id,
      from,
      diff,
      plan: prev.plan,
      failure: prev.failure,
    },
  });
}

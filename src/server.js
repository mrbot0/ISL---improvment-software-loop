import './keep/onlyInTurn.js'; // before anything opens a database
import { enforceAccess, eventFor, heldBack, overrideOf, rejectForeignOrigin, rejectOtherProject, requireFreshPassword, requireSession, sameOrigin } from './platform/accessPolicy.js';
import { can } from './platform/rbac.js';
import { throughTheVault } from './platform/vaultGate.js';
import { reportToKeeper } from './platform/machines.js';
import { closeWithTheNewKey, startVault } from './platform/keptSecrets.js';
import { listBefore, listLimit, periodAsked } from './platform/limits.js';
import { securityHeaders, trustedProxies } from './platform/securityHeaders.js';
import { isLetIn, onlyOurNetworks, throughAStranger } from './platform/network.js';
import { startHousekeeping } from './platform/housekeeping.js';
import { startForwarding } from './connect/forwarding.js';
import { builtFiles, smallAnswers } from './platform/compression.js';
import { timeRequests } from './platform/slowRequests.js';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer } from 'ws';

import { ACTIVE_PROJECT_ID, AGENTS_ROOT, REPO_ROOT, TEAM_OF, autonomy, iteration as iterationCfg, server as serverCfg } from './config.js';
import { calibration } from './core/calibration.js';
import { chosenLanguage, readersLanguage, setWritingLanguage, WRITING_LANGUAGES } from './core/language.js';
import { listConversations, readConversation, reapConversations } from './core/transcript.js';
import { bus, emit } from './bus.js';
import { boot, keepEvent, lastSeq, missedSince } from './platform/recentEvents.js';
import { markNotices, noticesFor, readNotices } from './platform/notices.js';
import {
  computeMetrics,
  countPlansByCriticality,
  getAgent,
  listPlans,
  getAllManagerBriefs,
  getProposal,
  agentCards,
  listAgents,
  eventsOfRun,
  listEvents,
  listLogs,
  listManagerMessages,
  listProposals,
  listRuns,
  listPrompts,
  reapStaleRuns,
  restorePrompt,
  trimLogs,
  trimEvents,
  updateAgent,
  db,
} from './db.js';
import {
  countFeaturesByStatus,
  countFunctionsByStatus,
  addFeature,
  deleteFeature,
  getIteration,
  getKpi,
  listFeatures,
  updateFeatures,
  listIterations,
  listPhases,
  listRestartable,
  listProblemRuns,
  countProblemRuns,
  dismissRun,
  dismissAllProblemRuns,
  listAgainRuns,
  listTasks,
  reapStaleIterations,
  resetBacklog,
  backlogClaims,
  releaseStuckClaims,
  setKpi,
  topFunctions,
} from './db_iteration.js';
import { fileDiff, listTree, readFile, status as fileStatus, writeFile } from './files.js';
import { ownPass } from './agents/instructions.js';
import { looksOfRun, pagesToLookAt, picture, setPagesToLookAt, whyNotLook } from './workbench/looks.js';
import { beginTrial, closeTrial, trialOf, wireTrials } from './agents/trials.js';
import { taskPieces } from './iteration/implementer.js';
import { createAgent, removeAgent } from './agents/custom.js';
import { skillsInFront } from './agents/skills.js';
import { movable, planUpgrade, repairFromError } from './agents/requests.js';
import { roleOf } from './agents/roles.js';
import { loopAgents } from './agents/specialists.js';
import { reviewPieces } from './iteration/specialistReview.js';
import { advicePieces } from './iteration/planAdvice.js';
import { researchPieces } from './research/look.js';
import { orchestrator } from './orchestrator.js';
import { controller } from './core/controller.js';
import { estimateRun } from './core/runEstimate.js';
import { startImprovementWindows } from './core/improvementWindows.js';
import { applyModelConfig, detectModels } from './core/models.js';
import { startDigestSending } from './connect/digestSender.js';
import { wireTrackers } from './connect/trackers.js';
import { wirePush } from './connect/push.js';
import { wireWebhooks } from './connect/webhooks.js';
import { survey } from './iteration/surveyor.js';
import { baselineStatus, deployStatus, promoteToMain } from './iteration/promote.js';
import { checkBakeWindows } from './deploy/dora.js';
import { isolationStatus, setIsolationRequired, setVerificationImage } from './sandbox/container.js';
import { keepHistory } from './platform/changeHistory.js';
import { followPresence } from './platform/presence.js';
import { runtimeController } from './runtime/controller.js';
import { checkSchemaIntegrity, findSchemaFiles, parsePrismaModels } from './runtime/schemaAgent.js';
import { restartService, rebuildService, serviceLogs, startService, stopService } from './runtime/compose.js';
import { setManagerEnabled, startManagers, stopManagers } from './managers/index.js';
import { log } from './logger.js';
import { requireRight } from './platform/authMiddleware.js';
import { SHUTDOWN_EXIT_CODE } from './core/shutdownCode.js';
import { approveProposal, applyProposal, rejectProposal } from './apply.js';
import { verifyProposal } from './sandbox/verifier.js';
import { handleChatTurn } from './chat.js';
import { backTo, deleteThread, listThreads, messagesOf, openThread, renameThread } from './chatThreads.js';
import { health } from './ollama.js';
import { currentBranch, headCommit, isDirty, repoState } from './sandbox/worktree.js';
import { seedAdmin, reapSessions } from './platform/users.js';
import { bootActiveProject, getActiveProject } from './platform/activeProject.js';
import { mountPlatformRoutes } from './platform/routes.js';
import { mountFeatureRoutes } from './platform/featureRoutes.js';
import { holdByHand, mountManagerRoutes } from './platform/routes/managerRoutes.js';
import { attachUser, userFromCookieHeader } from './platform/authMiddleware.js';
import { lookAsRole, seenAs } from './platform/lookAs.js';
import { companyLook } from './platform/look.js';
import { asPerson } from './core/whoAsks.js';
import { doPart } from './iteration/campaignPart.js';
import { startCampaigns } from './platform/campaigns.js';
import { closePreviews } from './workbench/previews.js';
import { fromTheMainServer, refuseNoTeam, reportToMain, socketToTheirTeam, startTeams, stopTeams, teamsWorking, toTheirTeam } from './platform/teams.js';
import { audit, getUserPrefs, restoredAtStart, setUserPrefs, PREF_KEYS } from './platform/platformDb.js';
import { getCodeStats } from './context/codeScan.js';
import { gone, keepForUndo } from './platform/undo.js';
import { askBeforeRelease } from './deploy/changeRequests.js';
import { wireRequests } from './deploy/requestKeeper.js';
import { seedBestPractices } from './bestpractices/bestPracticesDb.js';

const app = express();
app.enable('case sensitive routing'); // before the first middleware: the router is built then
app.disable('x-powered-by');
app.set('trust proxy', TEAM_OF ? 'loopback' : trustedProxies());
app.use((req, res, next) => (fromTheMainServer(req.headers) ? next() : res.status(403).end()));
if (!TEAM_OF) app.use(onlyOurNetworks(trustedProxies())); // the server of a team is reached only through this one, which asked already
app.use(toTheirTeam); // before anything reads the request
app.use(securityHeaders);
app.use(timeRequests);
app.use(smallAnswers);
// No CORS header on purpose: the dashboard is served from here, and nobody else needs to read us.
app.use(rejectForeignOrigin);
app.use(express.json({ limit: '4mb', type: ['application/json', 'application/scim+json'] }));
app.use(attachUser);
app.use(lookAsRole);
app.use((req, _res, next) => asPerson(req.user?.id, next)); // what this request sets off is on their account: see whoAsks.js

// Everything under /api requires a session, except the auth handshake and the health probe; then the
// caller's role must allow the operation. The platform routes are mounted right after.
app.use(requireSession);
app.use(enforceAccess);
app.use(requireFreshPassword);
app.use(rejectOtherProject);
app.use(refuseNoTeam);
app.use(throughTheVault);
app.use(keepHistory);

// Managers are created at boot (below); this holder lets the project-switch route
// re-prime them without a forward reference.
let managersRef = null;
const reanalyzeManagers = () => managersRef?.all.forEach((m) => m.analyze?.());
mountPlatformRoutes(app, { controller, reanalyzeManagers, restart: () => restart('a backup is being put back') });
mountFeatureRoutes(app, { reanalyzeManagers });

/**
 * `repo` is read on every /api/state and /api/health, and each field is a synchronous
 * `git` spawn. On the socket-driven refetch path that is three process spawns several
 * times a second — pure event-loop tax for data that changes only when you commit.
 * So the page gets the last answer at once and git is asked again on the side, except after ISL itself has moved
 * something: then the next question waits for the new answer.
 */
let repoCache = { root: null, at: 0, value: null, asking: null };
const repoInfo = () => {
  if (repoCache.root !== REPO_ROOT || !repoCache.value) {
    repoCache = { root: REPO_ROOT, at: Date.now(), value: { branch: currentBranch(), head: headCommit().slice(0, 8), dirty: isDirty() }, asking: null };
  } else if (Date.now() - repoCache.at > 3000 && !repoCache.asking) {
    const mine = repoCache;
    mine.asking = repoState(REPO_ROOT).then((value) => { mine.value = value; mine.at = Date.now(); }).finally(() => { mine.asking = null; });
  }
  return repoCache.value;
};
bus.on('event', (e) => { if (/^(deploy|review|project)\.|^iteration\.(finished|promoted)$/.test(e.type)) repoCache.value = null; });

const ok = (res, data) => res.json(data);
const wrap = (fn) => (req, res) => {
  // new Promise so a synchronous throw inside fn is caught too, not just rejections.
  new Promise((resolve) => resolve(fn(req, res))).catch((err) => {
    res.status(err.status ?? 400).json({ error: err.message });
  });
};

/* --------------------------------- state ---------------------------------- */

// Whether this is the machine to send people to: one that waits for its turn says no (`keep/waiting.js`).
app.get('/api/ready', (_req, res) => ok(res, { ok: true }));
app.get('/api/health', wrap(async (req, res) => {
  // Anyone may ask whether ISL is alive. Where the code is and what the loop is doing is for people
  // who signed in, and who may see the project that is open.
  if (!req.user) return ok(res, { ok: true });
  const ollama = await health();
  if (!can(ACTIVE_PROJECT_ID, req.user, 'project.read')) return ok(res, { ok: true, ollama });
  ok(res, {
    ok: true,
    ollama,
    repo: { root: REPO_ROOT, ...repoInfo() },
    // Which code are the agents actually improving? Never leave this implicit again.
    baseline: baselineStatus(),
    control: controller.state(),
    // Whether verification actually runs in a sandbox that cannot touch this machine. Surfaced on
    // health rather than buried in a run record, because an operator deciding how far to trust the
    // fleet needs to know this BEFORE the run, not after it.
    isolation: isolationStatus(),
  });
}));

/* Where the tests of the project run: which image, and whether running outside a container is allowed. */
app.put('/api/isolation', wrap((req, res) => {
  const { image, required } = req.body ?? {};
  if (image !== undefined) setVerificationImage(image);
  if (required !== undefined) setIsolationRequired(required === true);
  const status = isolationStatus();
  audit('isolation.changed', { actor: req.user.email, target: status.image || 'automatic image', detail: { required: status.required } });
  emit('config.changed', { what: 'isolation' });
  ok(res, status);
}));

app.get('/api/state', wrap(async (req, res) => {
  ok(res, {
    project: ACTIVE_PROJECT_ID,
    control: controller.state(),
    agents: agentCards(),
    proposals: listProposals({ limit: 40 }),
    runs: listRuns(20),
    // events and logs stream live over the WebSocket and the client accumulates them,
    // so /api/state only needs a modest seed for a cold load — not the whole tail on
    // every refetch. This is the single biggest slice of a payload that was fetched
    // several times a second during an iteration.
    events: listEvents(60).map((e) => eventFor(req.user, e)).filter(Boolean),
    metrics: computeMetrics(),
    managers: { briefs: getAllManagerBriefs(), messages: listManagerMessages(30) },
    plans: { list: listPlans(20), byCriticality: countPlansByCriticality() },
    // A log line can quote the code that failed to parse.
    logs: can(ACTIVE_PROJECT_ID, req.user, 'code.read') ? listLogs({ limit: 60 }) : [],
    iteration: {
      controller: controller.state(),
      recent: listIterations(15),
      restartable: listRestartable(10),
      backlog: { functions: countFunctionsByStatus(), features: countFeaturesByStatus() },
      kpi: getKpi(),
    },
    notifications: noticesFor(req.user, 60),
    deploy: deployStatus(),
    baseline: baselineStatus(),
    repo: repoInfo(),
    codeStats: (() => {
      try {
        return getCodeStats();
      } catch {
        return null;
      }
    })(),
  });
}));

/* ----------------------------- control plane ------------------------------ */
// The single loop, and the only addresses that drive it.

app.get('/api/control', wrap((_req, res) => ok(res, controller.state())));
app.post('/api/control/start', wrap((_req, res) => ok(res, controller.start())));
app.post('/api/control/stop', wrap((_req, res) => ok(res, controller.stop())));
app.post('/api/control/cancel', wrap((_req, res) => ok(res, controller.cancel())));
/** The runs waiting to start again are forgotten. The one that is running goes on. */
app.post('/api/control/waiting/clear', wrap((_req, res) => ok(res, controller.forgetWaiting())));
app.post('/api/control/restart-loop', wrap((_req, res) => ok(res, controller.restartLoop())));

/**
 * ARRESTO COMPLETO — ferma il loop, chiude il server e impedisce al supervisore di riavviarlo.
 *
 * Riservato agli amministratori: non è una pausa, è lo spegnimento del prodotto, e da qui in poi
 * l'unico modo per riaccenderlo è un terminale sulla macchina che lo ospita.
 *
 * L'ordine dei passi è la parte che conta:
 *
 * 1. `stop()` con persistenza — scrive `loopDesired = false`. Va fatto PRIMA di uscire, altrimenti
 *    al prossimo avvio il loop si riarma da solo e l'operatore che aveva chiesto di fermare tutto
 *    ritrova le iterazioni in corso. È lo stesso motivo per cui il riavvio del supervisore
 *    riprendeva le run: l'intento è persistito apposta.
 * 2. `cancel()` — interrompe l'iterazione in volo al prossimo confine di fase. Il lavoro già
 *    prodotto resta nel checkpoint, quindi non si perde nulla.
 * 3. la risposta HTTP, INTERA, prima di qualsiasi uscita: se il processo muore mentre la risposta
 *    è a metà, la dashboard vede una connessione caduta e non sa se l'arresto è avvenuto.
 * 4. l'uscita, dopo un istante, con il codice concordato con il supervisore.
 */
app.post('/api/control/shutdown', requireRight('platform.settings'), wrap((_req, res) => {
  const teams = stopTeams(true);
  const wasLooping = controller.looping;
  controller.stop();
  stopManagers();
  const cancelled = controller.cancel();
  log.warn('control', 'full stop requested — the supervisor will not start the server again');
  ok(res, {
    stopping: true,
    loopWasRunning: !!wasLooping,
    cancelledIteration: cancelled?.cancelled ?? false,
    exitCode: SHUTDOWN_EXIT_CODE,
    note: 'The loop stays off at the next start too. To turn ISL on again: node supervisor.mjs',
  });
  // Un attimo perche' la risposta lasci il socket e il log venga scritto, poi si chiude.
  setTimeout(() => teams.finally(() => process.exit(SHUTDOWN_EXIT_CODE)), 250);
}));

// What a run would take, from how the ones before it went.
app.get('/api/control/estimate', wrap((req, res) => {
  const n = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.min(20, Math.max(0, Number(v))));
  ok(res, estimateRun({ improvements: n(req.query.improvements), features: n(req.query.features) }));
}));

app.post('/api/control/run', wrap((_req, res) => {
  if (controller.state().running) return ok(res, { busy: true });
  controller.runOnce('manual'); // fire-and-forget; the socket streams the phases
  ok(res, { started: true });
}));

/**
 * Restart a failed run from the changes it already produced. The engine decides
 * where to resume based on WHY it failed — an interruption continues from where it
 * stopped, an implementation error goes back to the implementer with the defect.
 */
app.post('/api/control/restart/:id', wrap((req, res) => {
  if (controller.state().running) return ok(res, { busy: true });
  const id = Number(req.params.id);
  const prev = getIteration(id);
  if (!prev) return res.status(404).json({ error: `iteration #${id} not found` });
  if (!prev.failure) return res.status(400).json({ error: `iteration #${id} did not fail — nothing to restart` });
  controller.restart(id);
  ok(res, { restarting: id, from: prev.failure.resumeFrom, because: prev.failure.title });
}));

app.get('/api/control/restartable', wrap((_req, res) => ok(res, listRestartable(20))));

/* --------------------------- runs board (failed) --------------------------- */
// Every run that ended in error / interrupted / empty / rolled_back and hasn't been
// cleared — the operator's board for triaging and restarting failed work.
app.get('/api/runs/problems', wrap((req, res) => {
  const status = ['error', 'interrupted', 'empty', 'rolled_back'].includes(req.query.status) ? req.query.status : null;
  ok(res, { runs: listProblemRuns({ status, limit: 80 }), count: countProblemRuns(), busy: controller.state().running });
}));

// Restart many at once (all restartable problem runs, or a supplied list of ids).
app.post('/api/runs/restart-all', wrap((req, res) => {
  const ids = Array.isArray(req.body?.ids) && req.body.ids.length
    ? req.body.ids.map(Number).filter(Boolean)
    : listProblemRuns({ limit: 80 }).filter((r) => r.failure).map((r) => r.id);
  ok(res, controller.restartMany(ids));
}));

// Clear a run (or all) from the board — stays in history, just hidden here.
app.post('/api/runs/:id/dismiss', wrap((req, res) => {
  const id = Number(req.params.id);
  const dismissed = dismissRun(id);
  ok(res, { dismissed, undo: dismissed ? keepForUndo(req.user, () => listAgainRuns([id])) : null });
}));
app.post('/api/runs/dismiss-all', wrap((req, res) => {
  const ids = dismissAllProblemRuns();
  ok(res, { dismissed: ids.length, undo: ids.length ? keepForUndo(req.user, () => listAgainRuns(ids)) : null });
}));

app.post('/api/control/config', wrap((req, res) => {
  const { intervalSeconds, parallelism, improvements, features, maxPending, applyMode } = req.body || {};
  if (applyMode !== undefined) orchestrator.setApplyMode(applyMode); // the only one that can be refused goes first
  if (maxPending !== undefined) orchestrator.setMaxPending(maxPending);
  holdByHand({ parallelism, improvements, features });
  if (intervalSeconds !== undefined) controller.setInterval(intervalSeconds);
  if (parallelism !== undefined) controller.setParallelism(parallelism);
  if (improvements !== undefined || features !== undefined) controller.setBatch({ improvements, features });
  ok(res, controller.state());
}));

/* -------------------------- backlog analysis ------------------------------ */

/**
 * Wipe the pending backlog and (optionally) rebuild it from a fresh survey of the
 * real code. This is the escape hatch when the backlog is full of fantasies from an
 * older, wrong model of the repo.
 */
app.post('/api/backlog/reset', wrap(async (req, res) => {
  const { source, resurvey = true, release = true } = req.body || {};
  /*
   * Release BEFORE deleting. `resetBacklog` only removes `pending` rows, so on a database where
   * most of the backlog is stuck in `in_progress` this endpoint deleted a handful of items, ran a
   * survey, and reported success while the planner's actual choices stayed just as starved — a
   * reset button that did almost nothing, which is worse than not having one.
   */
  const claims = release ? releaseStuckClaims({ force: !!(req.body || {}).force }) : { released: 0, refused: null };
  if (claims.refused) return res.status(409).json({ error: `Cannot reset while ${claims.refused}. Stop the loop first.` });
  const removed = resetBacklog({ source: source || null });
  let surveyed = null;
  if (resurvey) surveyed = await survey({}).catch((e) => ({ error: e.message }));
  emit('config.changed', { note: `backlog reset — ${claims.released} released, ${removed} removed` });
  return ok(res, { removed, released: claims.released, surveyed });
}));

/**
 * What state is the backlog actually in? Answers the question an operator asks after a run of bad
 * iterations — "is it proposing nonsense, or has it run out of things to propose?" — with the two
 * numbers that distinguish them: what is claimed but abandoned, and what is still selectable.
 */
app.get('/api/backlog/claims', wrap((_req, res) => {
  const claims = backlogClaims();
  ok(res, {
    ...claims,
    selectable: { features: countFeaturesByStatus().pending, functions: countFunctionsByStatus().pending },
  });
}));

/**
 * Hand abandoned claims back to the pool. This is the non-destructive repair: nothing is deleted,
 * work that an interrupted run had reserved simply becomes pickable again.
 */
app.post('/api/backlog/reclaim', wrap((req, res) => {
  const r = releaseStuckClaims({ force: !!(req.body || {}).force });
  if (r.refused) return res.status(409).json({ error: `Cannot release claims while ${r.refused}. Stop the loop first.` });
  emit('config.changed', { note: `backlog: ${r.released} abandoned claim(s) released` });
  return ok(res, r);
}));

/** Run a codebase survey now (grounded backlog refresh), without touching what's there. */
app.post('/api/backlog/survey', wrap(async (_req, res) => ok(res, await survey({}))));

// The events of one run, to watch it again step by step. The old ones are thrown away: then there are none.
app.get('/api/iterations/:id/events', wrap((req, res) => {
  const it = getIteration(Number(req.params.id));
  if (!it) throw Object.assign(new Error('Not found'), { status: 404 });
  ok(res, eventsOfRun(it).map((e) => eventFor(req.user, e)).filter(Boolean));
}));
app.get('/api/events', wrap((req, res) => ok(res, listEvents(listLimit(req.query.limit, 200), listBefore(req.query.before)).map((e) => eventFor(req.user, e)).filter(Boolean))));
// What an agent was told, asked, read and decided, word for word. It quotes the code: only who may read that sees it.
app.get('/api/conversations', wrap((req, res) => {
  const [runId, iterationId] = [req.query.run, req.query.iteration].map((v) => (v === undefined ? null : Number(v)));
  if (runId === null && iterationId === null) return res.status(400).json({ error: 'Say which run' });
  ok(res, { conversations: listConversations({ runId, iterationId }) });
}));
app.get('/api/conversations/:id', wrap((req, res) => {
  const c = readConversation(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'That conversation is not kept any more' });
  ok(res, c);
}));
/* The language the agents write in, for what a person reads. */
const languages = () => ({ chosen: chosenLanguage(), readers: readersLanguage(), languages: WRITING_LANGUAGES });
app.get('/api/writing-language', wrap((_req, res) => ok(res, languages())));
app.post('/api/writing-language', wrap((req, res) => {
  setWritingLanguage(req.body?.language ?? null);
  emit('config.changed', { what: 'writing-language' });
  ok(res, languages());
}));
app.get('/api/runs', wrap((req, res) => ok(res, listRuns(listLimit(req.query.limit, 50), listBefore(req.query.before)))));
app.get('/api/plans', wrap((req, res) => ok(res, { list: listPlans(listLimit(req.query.limit, 50), listBefore(req.query.before)), byCriticality: countPlansByCriticality() })));

/* ------------------------------- metrics ---------------------------------- */

app.get('/api/metrics', wrap((_req, res) => ok(res, computeMetrics())));

/* ------------------------------- managers --------------------------------- */

mountManagerRoutes(app, { wrap, managers: () => managersRef, setManagerEnabled, refresh: reanalyzeManagers });

/* ------------------------- iteration engine ------------------------------- */

app.get('/api/iterations', wrap((req, res) => ok(res, listIterations(listLimit(req.query.limit, 40, 1000), listBefore(req.query.before), periodAsked(req.query)))));

/** A run as an auditor sees it: what was done, by whom and how it went. The change itself, and the lines that were quoted from it, are code. */
const withoutCode = ({ diff, pendingDiff, ...run }) => ({
  ...run, codeHidden: true, looks: [],
  phases: run.phases.map((p) => ({ ...p, result: null })),
  tasks: run.tasks.map((t) => ({ ...t, steps: [], proof: t.proof && { status: t.proof.status } })),
});
app.get('/api/iterations/:id', wrap((req, res) => {
  const it = getIteration(Number(req.params.id), { withDiff: true });
  if (!it) throw Object.assign(new Error('Not found'), { status: 404 });
  const run = { ...it, codeHidden: false, phases: listPhases(it.id), tasks: listTasks(it.id), looks: looksOfRun(it.id) };
  ok(res, can(ACTIVE_PROJECT_ID, req.user, 'code.read') ? run : withoutCode(run));
}));

/* How the pages look, before a change and after it. */
app.get('/api/looks', wrap((_req, res) => ok(res, { pages: pagesToLookAt(), why: whyNotLook(REPO_ROOT) })));
app.get('/api/looks/:id/picture', wrap((req, res) => {
  const png = picture(req.params.id);
  if (!png) throw Object.assign(new Error('Not found'), { status: 404 });
  res.set('cache-control', 'private, no-cache').type('png').send(png); // asked again every time: another project has other pictures under the same numbers
}));
app.post('/api/looks/pages', wrap((req, res) => {
  const pages = setPagesToLookAt(req.body?.pages || []);
  emit('config.changed', { what: 'looks' });
  ok(res, { pages });
}));

/* -------------------------- runtime / docker ------------------------------ */

app.get('/api/runtime', wrap(async (_req, res) => ok(res, await runtimeController.observe())));
app.post('/api/runtime/target', wrap((req, res) => ok(res, runtimeController.setTarget(req.body?.target))));
app.post('/api/runtime/up', wrap(async (_req, res) => { runtimeController.up(); ok(res, { started: true }); }));
app.post('/api/runtime/down', wrap(async (_req, res) => ok(res, await runtimeController.down())));
app.post('/api/runtime/restart', wrap(async (_req, res) => { runtimeController.restart(); ok(res, { restarting: true }); }));
app.post('/api/runtime/heal', wrap(async (_req, res) => { runtimeController.heal('manual trigger'); ok(res, { healing: true }); }));
app.post('/api/runtime/autoheal', wrap((req, res) => ok(res, runtimeController.setAutoHeal(!!req.body?.on))));

// Which docker-compose file to run — chosen from those found in the project, or
// picked by browsing the folders.
/* ------------------------- runtime: the Prisma schema ---------------------- */

/**
 * The schemas as they are on disk, parsed. READ-ONLY, and it stays that way: nothing under
 * /api/runtime may write a `.prisma` file or issue DDL. The database is the one thing in this
 * system with no undo, and a control plane that can edit the schema it displays is one bad agent
 * away from an unrecoverable mistake.
 */
app.get('/api/runtime/schema', wrap((_req, res) => {
  const files = findSchemaFiles().map((abs) => {
    const src = fs.readFileSync(abs, 'utf8');
    return {
      path: path.relative(REPO_ROOT, abs).replace(/\\/g, '/'),
      bytes: src.length,
      models: parsePrismaModels(src),
      source: src.length <= 120_000 ? src : `${src.slice(0, 120_000)}\n… (truncated)`,
    };
  });
  ok(res, { files, models: files.reduce((n, f) => n + f.models.length, 0) });
}));

/** Run the integrity agent on demand — the same check that runs after every commit. */
app.get('/api/runtime/schema/integrity', wrap(async (_req, res) => ok(res, await checkSchemaIntegrity())));

/* --------------------- runtime: one container at a time -------------------- */

/**
 * `stop` halts a container and leaves it, its volumes and its network alone; `start` brings the
 * same instance back. Neither can reach the `-v` flag that would delete the database volume —
 * `compose.js` refuses any command carrying it rather than relying on callers to remember.
 */
const SERVICE_ACTIONS = { stop: stopService, start: startService, restart: restartService, rebuild: rebuildService };

app.post('/api/runtime/service/:name/:action', wrap(async (req, res) => {
  const fn = SERVICE_ACTIONS[req.params.action];
  if (!fn) return res.status(400).json({ error: `unknown action "${req.params.action}"` });
  const target = runtimeController.status().target;
  const r = await fn(target, req.params.name);
  emit('runtime.service', { service: req.params.name, action: req.params.action, ok: r.ok });
  return ok(res, { ok: r.ok, output: r.output?.slice(-4000) || '', exitCode: r.exitCode });
}));

app.get('/api/runtime/service/:name/logs', wrap(async (req, res) => {
  const target = runtimeController.status().target;
  const r = await serviceLogs(target, req.params.name, Math.min(1000, Number(req.query.lines) || 200));
  ok(res, { ok: r.ok, output: r.output || '' });
}));

app.get('/api/runtime/compose-files', wrap((_req, res) => ok(res, runtimeController.listComposeFiles())));
app.post('/api/runtime/compose', wrap((req, res) => {
  const file = req.body?.file;
  if (!file || typeof file !== 'string') throw new Error('file is required');
  ok(res, runtimeController.setComposeFile(file));
}));
app.get('/api/runtime/browse', wrap((req, res) => ok(res, runtimeController.browse(req.query.dir || ''))));

/* ------------------------- file explorer / editor ------------------------- */

app.get('/api/files/tree', wrap((req, res) => ok(res, listTree(req.query.path || '', req.query.ref || 'main'))));
app.get('/api/files/read', wrap((req, res) => {
  if (!req.query.path) throw new Error('path is required');
  ok(res, readFile(req.query.path, req.query.ref || 'main'));
}));
app.post('/api/files/write', wrap((req, res) => {
  const { path: p, content } = req.body ?? {};
  if (!p) throw new Error('path is required');
  ok(res, writeFile(p, content ?? ''));
}));
app.get('/api/files/status', wrap((_req, res) => ok(res, fileStatus())));
app.get('/api/files/diff', wrap((req, res) => {
  if (!req.query.path) throw new Error('path is required');
  ok(res, fileDiff(req.query.path));
}));

/* --------------------------- deploy / promote ----------------------------- */

app.get('/api/deploy', wrap((_req, res) => ok(res, deployStatus())));
// `stash: true` sets the operator's overlapping edits aside for the fast-forward and restores them
// afterwards — the manual "commit or stash first" chore, done by the product. Opt-in: it touches the
// working tree, so it happens only when asked for explicitly.
app.post('/api/deploy/promote', wrap(async (req, res) => {
  await askBeforeRelease();
  ok(res, promoteToMain(req.body?.upTo || null, { stash: !!req.body?.stash, ...overrideOf(req) }));
}));

/* -------------------------------- backlog --------------------------------- */

app.get('/api/backlog', wrap((_req, res) =>
  ok(res, {
    functions: { counts: countFunctionsByStatus(), top: topFunctions(30) },
    features: { counts: countFeaturesByStatus(), pending: listFeatures({ status: 'pending', limit: 60 }), all: ['pending', 'in_progress', 'split', 'deferred', 'done'].flatMap((status) => listFeatures({ status, limit: status === 'pending' ? 120 : 60 })) },
  }),
));

// Operator-authored backlog items + triage.
app.post('/api/backlog/features', wrap((req, res) => {
  const { title, description, area, priority } = req.body ?? {};
  if (!title?.trim()) throw new Error('title is required');
  const id = addFeature({ title: title.trim(), description, area, priority, source: 'operator' });
  emit('config.changed', { note: 'feature added to backlog' });
  ok(res, { id });
}));
/** An error somebody pasted: the agent that looks for causes starts from it. */
app.post('/api/backlog/from-error', wrap((req, res) => {
  const made = repairFromError(req.body ?? {});
  emit('config.changed', { note: 'an error was added to the backlog' });
  ok(res, made);
}));
app.get('/api/backlog/libraries', wrap((_req, res) => ok(res, { libraries: movable() })));
app.post('/api/backlog/upgrade', wrap(async (req, res) => {
  const made = await planUpgrade(req.body ?? {});
  emit('config.changed', { note: 'a move to a new version was added to the backlog' });
  ok(res, made);
}));
app.patch('/api/backlog/features/:id', wrap((req, res) => {
  const { status, priority, area } = req.body ?? {};
  updateFeatures([req.params.id], { status, priority, area });
  emit('config.changed', { note: 'feature updated' });
  ok(res, { ok: true });
}));
app.patch('/api/backlog/features', wrap((req, res) => {
  const { ids, status, priority, area } = req.body ?? {};
  if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw new Error('choose from 1 to 500 entries');
  const { changed, putBack } = updateFeatures(ids, { status, priority, area });
  emit('config.changed', { note: 'features updated' });
  ok(res, { changed, undo: changed ? keepForUndo(req.user, putBack) : null });
}));
app.delete('/api/backlog/features/:id', wrap((req, res) => ok(res, gone(req, deleteFeature(Number(req.params.id))))));

/* --------------------------------- report --------------------------------- */

// A self-contained JSON snapshot the operator can download / archive.
app.get('/api/report', wrap((_req, res) => {
  ok(res, {
    generatedAt: Date.now(),
    repo: { branch: currentBranch(), head: headCommit() },
    metrics: computeMetrics(),
    iterations: listIterations(50),
    backlog: { functions: countFunctionsByStatus(), features: countFeaturesByStatus() },
    deploy: deployStatus(),
    managers: getAllManagerBriefs(),
  });
}));

/* ---------------------------------- KPI ----------------------------------- */

app.get('/api/kpi', wrap((_req, res) => ok(res, getKpi())));
app.post('/api/kpi', wrap((req, res) => ok(res, setKpi(req.body ?? {}))));

/* ----------------------------- notifications ------------------------------ */

app.post('/api/notifications/read', wrap((req, res) => ok(res, { marked: readNotices(req.user) })));
app.post('/api/notifications/mark', wrap((req, res) => ok(res, { marked: markNotices(req.user, req.body?.ids, req.body?.mark ?? null) })));

/* ---------------------------- user preferences ---------------------------- */

// Scoped to the authenticated user by the SESSION, never by a body parameter — a user id in the
// request would let anyone read or overwrite someone else's preferences.
app.get('/api/preferences', wrap((req, res) => ok(res, { prefs: getUserPrefs(req.user?.id), keys: PREF_KEYS })));
app.put('/api/preferences', wrap((req, res) => ok(res, { prefs: setUserPrefs(req.user?.id, req.body || {}) })));

/* --------------------------------- logs ----------------------------------- */

app.get('/api/logs', wrap((req, res) =>
  ok(res, listLogs({
    level: req.query.level,
    source: req.query.source,
    run: Number(req.query.run) || undefined,
    text: req.query.text ? String(req.query.text).slice(0, 200) : undefined,
    sinceId: Number(req.query.since) || 0,
    before: listBefore(req.query.before),
    limit: listLimit(req.query.limit, 300),
  })),
));

/* --------------------------------- agents --------------------------------- */

app.get('/api/agents', wrap((_req, res) => ok(res, agentCards())));
app.get('/api/calibration', wrap((_req, res) => ok(res, calibration())));
app.get('/api/agents/:id/prompts', wrap((req, res) => ok(res, { versions: listPrompts(req.params.id), trial: trialOf(req.params.id) })));
/** Everything it is told before it starts, in the two ways it works: on its own, and on a task of the cycle. */
app.get('/api/agents/:id/instructions', wrap((req, res) => {
  const agent = getAgent(req.params.id);
  if (!agent) throw Object.assign(new Error('Unknown agent'), { status: 404 });
  ok(res, { alone: ownPass(agent), task: loopAgents().includes(agent.id) ? taskPieces(agent.id) : null, review: roleOf(agent) === 'reviews' ? reviewPieces(agent.id) : null, advice: roleOf(agent) === 'advises' ? advicePieces(agent.id) : null,
    research: roleOf(agent) === 'researches' ? researchPieces(agent.systemPrompt, skillsInFront(agent.id)) : null });
}));
app.post('/api/agents/:id/prompts/:version/restore', wrap((req, res) => {
  const agent = restorePrompt(req.params.id, Number(req.params.version));
  emit('config.changed', { what: 'agents', agentId: agent.id });
  ok(res, agent);
}));

/** New instructions on half of the passes, and the end of it: by itself when both were judged enough, or by a person. */
app.post('/api/agents/:id/prompts/trial', wrap((req, res) => {
  const trial = beginTrial(req.params.id, { systemPrompt: req.body?.systemPrompt, by: req.user?.email || 'operator' });
  emit('config.changed', { what: 'agents', agentId: req.params.id, note: 'new instructions are being tried' });
  ok(res, trial);
}));
app.post('/api/agents/:id/prompts/trial/end', wrap((req, res) => {
  const agent = closeTrial(req.params.id, req.body?.keep);
  emit('config.changed', { what: 'agents', agentId: agent.id });
  ok(res, agent);
}));

app.post('/api/agents', wrap((req, res) => {
  // What a person can say of an agent. The rest belongs to the ones that are read from a plugin.
  const { name, description, instructions, theme, owner, include, exclude } = req.body ?? {};
  const agent = createAgent({ name, description, instructions, theme, owner, include, exclude });
  emit('config.changed', { what: 'agents', agentId: agent.id, note: 'agent added' });
  ok(res, agent);
}));
app.delete('/api/agents/:id', wrap((req, res) => {
  const answer = gone(req, removeAgent(req.params.id));
  emit('config.changed', { what: 'agents', agentId: req.params.id, note: 'agent removed' });
  ok(res, answer);
}));

app.patch('/api/agents/:id', wrap((req, res) => {
  if (!getAgent(req.params.id)) throw Object.assign(new Error('Unknown agent'), { status: 404 });
  const agent = updateAgent(req.params.id, req.body ?? {});
  emit('config.changed', { agentId: agent.id, note: 'agent updated' });
  ok(res, agent);
}));

app.post('/api/agents/:id/run', wrap((req, res) => {
  const { instruction } = req.body ?? {};
  ok(res, orchestrator.enqueue(req.params.id, { trigger: 'manual', instruction: instruction || null }));
}));

/* -------------------------------- proposals -------------------------------- */

app.get('/api/proposals', wrap((req, res) => {
  const status = req.query.status ? String(req.query.status).split(',') : undefined;
  ok(res, listProposals({ status, agentId: req.query.agentId, limit: listLimit(req.query.limit, 100), before: listBefore(req.query.before) }));
}));

app.get('/api/proposals/:id', wrap((req, res) => {
  const p = getProposal(Number(req.params.id), { withFiles: true });
  if (!p) throw Object.assign(new Error('Not found'), { status: 404 });
  ok(res, p);
}));

app.post('/api/proposals/:id/approve', wrap(async (req, res) => {
  const { note, autoApply = true } = req.body ?? {};
  ok(res, await approveProposal(Number(req.params.id), { note, autoApply }));
}));

app.post('/api/proposals/:id/reject', wrap((req, res) => {
  ok(res, rejectProposal(Number(req.params.id), req.body?.reason ?? ''));
}));

app.post('/api/proposals/:id/apply', wrap(async (req, res) => {
  ok(res, await applyProposal(Number(req.params.id), { mode: req.body?.mode }));
}));

app.post('/api/proposals/:id/reverify', wrap(async (req, res) => {
  ok(res, await verifyProposal(Number(req.params.id)));
}));

/* ---------------------------------- chat ----------------------------------- */

app.get('/api/chat/threads', wrap((req, res) => ok(res, listThreads(req.user, { q: req.query.q }))));
app.get('/api/chat/threads/:id', wrap((req, res) => ok(res, messagesOf(req.user, req.params.id))));
app.patch('/api/chat/threads/:id', wrap((req, res) => ok(res, renameThread(req.user, req.params.id, req.body?.title))));
app.delete('/api/chat/threads/:id', wrap((req, res) => ok(res, gone(req, deleteThread(req.user, req.params.id)))));

/** Streams the assistant reply as NDJSON so the UI can render tokens as they land. */
app.post('/api/chat', wrap(async (req, res) => {
  const text = String(req.body?.message ?? '').trim();
  const images = Array.isArray(req.body?.images) ? req.body.images.slice(0, 4) : [];
  if (!text && !images.length) throw new Error('message is required');
  // Before the answer starts, so that somebody else's conversation is refused with an error and not with a stream.
  const thread = openThread(req.user, req.body?.thread, text || '(image)');
  if (req.body?.instead) backTo(thread, req.body.instead);

  res.writeHead(200, {
    'content-type': 'application/x-ndjson; charset=utf-8',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  const send = (obj) => res.write(JSON.stringify(obj) + '\n');
  const ac = new AbortController();
  // Abort the model call ONLY if the client actually disconnects before we have
  // finished responding. Listening on `req` 'close' was firing as soon as the
  // request body was consumed, which aborted the turn immediately (empty reply).
  res.on('close', () => {
    if (!res.writableEnded) ac.abort();
  });

  try {
    const result = await handleChatTurn(text, {
      thread,
      view: req.body?.view,
      onStart: (m) => send({ type: 'start', ...m }),
      user: req.user,
      images,
      signal: ac.signal,
      onToken: (t) => send({ type: 'token', text: t }),
      onTool: (t) => send({ type: 'tool', name: t.name, args: t.args }),
    });
    send({ type: 'done', ...result });
  } catch (err) {
    if (!ac.signal.aborted) send({ type: 'error', error: err.message });
  }
  res.end();
}));

/* ------------------------- static dashboard (prod) -------------------------- */

const dashboardDist = process.env.ISL_DASHBOARD_DIST || path.join(AGENTS_ROOT, 'dashboard', 'dist'); // the tests serve the pages as they are now
if (fs.existsSync(dashboardDist)) {
  // Installed as an app, it is called as the company calls it.
  app.get('/manifest.webmanifest', (_req, res, next) => {
    const { name } = companyLook();
    if (!name) return next();
    try { return res.type('application/manifest+json').send({ ...JSON.parse(fs.readFileSync(path.join(dashboardDist, 'manifest.webmanifest'), 'utf8')), name, short_name: name.slice(0, 12).trim() }); } catch { return next(); }
  });
  app.use(builtFiles(dashboardDist));
  app.use(express.static(dashboardDist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dashboardDist, 'index.html')));
}

/**
 * What Express answers by itself is a page with the stack in it: a body that is not JSON or a `%zz` in the
 * address showed the folders of this machine, also to somebody who had not signed in.
 */
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) log.error('server', err.stack || err.message);
  res.status(status).json({ error: status === 413 ? 'That is too large to send.' : status === 500 ? 'Something went wrong inside ISL. The log says what.' : 'The request could not be read.' });
});

/* --------------------------------- server ---------------------------------- */

const httpServer = http.createServer(app);
// Node closes a quiet connection after five seconds. When git kept this process busy meanwhile, it closes it on the
// request that has just arrived, and whoever pressed a button is told that ISL does not answer.
httpServer.keepAliveTimeout = 75_000;
httpServer.headersTimeout = 80_000;
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 }); // a page only says which thing it has open
/** What Express would say of a request that is not one of its own, by the same rule about proxies: where it comes from, and if it came over https. */
const asExpress = (req) => Object.create(express.request, { app: { value: app }, headers: { value: req.headers }, socket: { value: req.socket }, connection: { value: req.socket } });
httpServer.on('upgrade', (req, socket, head) => {
  if (!/^\/ws(\?|$)/.test(req.url) || !fromTheMainServer(req.headers) || !(TEAM_OF || isLetIn(asExpress(req).ip, { through: throughAStranger(req, trustedProxies()) }))) { socket.destroy(); return; }
  req.overHttps = asExpress(req).secure;
  if (!socketToTheirTeam(req, socket, head, { secure: req.overHttps })) wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

/** Who is behind a socket. A session that still has something to do first is told nothing. */
const liveUser = (ws) => { const user = userFromCookieHeader(ws.cookie, { secure: ws.overHttps }); return heldBack(user) ? null : seenAs(user, ws.asRole); };

wss.on('connection', (ws, req) => {
  // Gate the live socket behind the same session cookie the REST API uses.
  ws.cookie = req.headers?.cookie;
  ws.overHttps = req.overHttps;
  ws.asRole = new URL(req.url, 'http://isl').searchParams.get('as'); // looked at as another role, it hears what that role would
  // An error in here would leave the socket open, and the heartbeat below writes to every open one.
  try { ws.user = sameOrigin(req.headers) ? liveUser(ws) : null; } catch { ws.user = null; }
  if (!ws.user) {
    try {
      ws.close(4401, 'Not authenticated');
    } catch {
      /* already closing */
    }
    return;
  }
  // Keepalive uses a missed-pong COUNTER, not a boolean. A single missed round
  // during a heavy iteration (Ollama pinning the CPU delays the event loop) used
  // to terminate a perfectly-alive client after ~60s and flap "connection lost".
  // Now a client is only dropped after several missed rounds (~2 min).
  ws.missed = 0;
  ws.on('pong', () => {
    ws.missed = 0;
  });
  // A page that comes back says up to where it had read, and gets the rest before anything new.
  const asked = new URL(req.url, 'http://isl').searchParams;
  const missed = asked.has('after') ? missedSince(asked.get('boot'), asked.get('after')) : null;
  ws.send(JSON.stringify({ type: 'hello', ts: Date.now(), state: can(ACTIVE_PROJECT_ID, ws.user, 'project.read') ? controller.state() : null, boot, seq: lastSeq() - (missed?.length ?? 0), missed: missed?.length ?? null }));
  missed?.forEach((event) => tell(ws, event));
  followPresence(ws, () => wss.clients);
});

const tell = (ws, event) => {
  const said = ws.user && ws.readyState === ws.OPEN && eventFor(ws.user, event);
  if (said) ws.send(JSON.stringify({ ...said, seq: event.seq }));
};
bus.on('event', (raw) => {
  const event = keepEvent(raw);
  for (const ws of wss.clients) tell(ws, event);
});

// Protocol-level keepalive. A browser WebSocket has no idle timeout of its own, so a
// connection that was silently severed (a laptop that slept, an iteration that pinned
// the event loop long enough for the OS to give up on the socket) would otherwise sit
// there looking alive on the server while the dashboard shows "connection lost". Ping
// every 30s; a client that misses two rounds is reaped so its slot is freed and the
// client's own reconnect loop takes over cleanly.
setInterval(() => {
  for (const ws of wss.clients) {
    ws.missed = (ws.missed ?? 0) + 1;
    if (ws.missed > 4) {
      // ~2 min of genuine silence — reap so the client's own reconnect takes over.
      ws.terminate();
      continue;
    }
    try {
      ws.ping();
    } catch {
      /* the socket is already going away */
    }
  }
}, 30_000).unref();

// State heartbeat: the dashboard's live pills must not drift out of sync. Kept small
// and cheap so it can go out even between the event loop's busier moments.
setInterval(() => {
  if (!wss.clients.size) return;
  // The session is asked for again: it can have ended (signed out, suspended, password changed), or the role
  // can be another one, while the socket stayed open.
  for (const ws of wss.clients) {
    if (!ws.user) continue;
    try { ws.user = liveUser(ws); } catch { continue; /* the database is busy: ask at the next round */ }
    if (!ws.user) ws.close(4401, 'Not authenticated');
  }
  let payload;
  try {
    payload = JSON.stringify({ type: 'state', ts: Date.now(), state: controller.state() });
  } catch {
    return; // never let a serialisation hiccup take the heartbeat down
  }
  for (const ws of wss.clients) if (ws.readyState === ws.OPEN && can(ACTIVE_PROJECT_ID, ws.user, 'project.read')) ws.send(payload);
}, 5000).unref();

// Platform boot MUST run first: it opens the active project's SQLite database
// (nothing below can touch the DB until a project is active) and seeds the
// bootstrap admin. seedAgents() now happens inside project activation.
if (!TEAM_OF) closeWithTheNewKey({ putBack: restoredAtStart?.ok ? restoredAtStart.ids : [] }); // before anybody looks for a secret
const firstSignIn = TEAM_OF ? null : seedAdmin();
seedBestPractices();
const activated = bootActiveProject();
const { seeded, repaired } = activated.seed;
await startVault();
const reaped = reapStaleRuns();
reapConversations();
const reapedIters = reapStaleIterations();
const managers = startManagers();
managersRef = managers;
reapSessions();

// Keep the logs + events tables bounded and expire dead sessions.
setInterval(() => { trimLogs(5000); trimEvents(20000); }, 10 * 60_000).unref();
setInterval(() => reapSessions(), 30 * 60_000).unref();

// A copy of the databases every day, and what is too old goes away.
if (!TEAM_OF) startHousekeeping({ busy: () => controller.state().running || teamsWorking().length > 0 });
startForwarding();
if (restoredAtStart) {
  const { ok, backup, by, ids, error } = restoredAtStart;
  audit(ok ? 'backup.restored' : 'backup.restore_failed', { actor: by, target: backup, detail: { ids, error } });
  if (ok) log.info('server', `the backup ${backup} was put back`);
  else log.error('server', `the backup ${backup} was not put back, and nothing was changed: ${error}`);
}

// POST-DEPLOY GUARDRAIL. Each promotion opens a bake window; this is what actually looks at it.
// One minute is short relative to the default 30-minute window, so a breach is caught while the
// change is still fresh in the operator's mind — and each pass is three cheap local reads.
setInterval(async () => {
  try {
    const r = await checkBakeWindows();
    if (r.breached) log.warn('dora', `${r.breached} deployment(s) breached their bake window`);
  } catch (err) {
    log.warn('dora', `bake-window check failed: ${err.message}`);
  }
}, 60_000).unref();

// Scheduled improvement windows: fire heavier passes during operator-defined quiet hours.
startImprovementWindows();

// Apply the operator's saved model choice (Settings → Models) to config's live bindings, and probe
// what is actually installed in the background so the picker is populated on first open.
applyModelConfig();
detectModels().catch(() => {});

// Who is told when something happens, and the summary that is sent at a chosen hour.
wireWebhooks();
wirePush();
wireTrackers();
wireTrials();
startDigestSending();

// MEMORY WATCHDOG. A long autonomous run slowly accretes heap (LLM buffers, diffs, the
// sqlite WAL). An actual OOM crash cannot be caught by the handlers above — the process just
// dies, which is the "ISL is down after a few hours" symptom. So we watch RSS and, before we
// get near the V8 heap ceiling, exit CLEANLY (code 0) — the supervisor restarts us in seconds
// and the loop auto-resumes (its desired state is persisted). A planned blink, not a crash.
const MEM_LIMIT_MB = Number(process.env.ISL_MEM_LIMIT_MB) || 1400;

/** Leave cleanly: the supervisor starts ISL again, and the loop goes on if it was going. */
function restart(why) {
  log.info('server', `starting again: ${why}`);
  controller.stop({ persist: false }); // don't record the blink as an operator stop
  stopManagers();
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { /* best-effort */ }
  const closed = new Promise((r) => { httpServer.close(r); setTimeout(r, 4000).unref(); });
  Promise.all([closed, stopTeams(), previewsGone()]).finally(() => process.exit(0));
}
setInterval(() => {
  const rssMB = Math.round(process.memoryUsage().rss / 1048576);
  if (rssMB >= MEM_LIMIT_MB) {
    console.error(`[memory-watchdog] RSS ${rssMB}MB ≥ ${MEM_LIMIT_MB}MB — restarting cleanly to reclaim memory`);
    try { log.warn('server', `memory watchdog: RSS ${rssMB}MB ≥ ${MEM_LIMIT_MB}MB — clean restart`); } catch { /* ignore */ }
    restart('memory');
  } else if (rssMB >= MEM_LIMIT_MB * 0.8) {
    // Approaching the limit — nudge GC if the process was started with --expose-gc.
    try { global.gc?.(); } catch { /* ignore */ }
  }
}, 60_000).unref();

// A restart can race the previous process still releasing the port (Windows TIME_WAIT). Rather
// than let a generic uncaughtException leave us up-but-not-listening, retry the bind a few times,
// then exit so the supervisor relaunches once the port is truly free.
let bindAttempts = 0;
httpServer.on('error', (err) => {
  if (err?.code === 'EADDRINUSE' && bindAttempts < 10) {
    bindAttempts++;
    console.error(`[server] port ${serverCfg.port} busy (attempt ${bindAttempts}/10) — retrying in 1s`);
    setTimeout(() => { try { httpServer.close(); } catch { /* not open */ } httpServer.listen(serverCfg.port, serverCfg.host); }, 1000);
    return;
  }
  console.error(`[server] listen failed: ${err?.message} — exiting for the supervisor to restart`);
  process.exit(1);
});

/** The copies that are running for somebody to open. Not longer than this: the programs are stopped in any case. */
function previewsGone() { return new Promise((r) => { closePreviews().then(r, r); setTimeout(r, 5000).unref(); }); }

const whereToListen = TEAM_OF ? [0, '127.0.0.1'] : [serverCfg.port, serverCfg.host];
httpServer.listen(...whereToListen, () => {
  if (TEAM_OF) return atWork();
  console.log(`\n  ISL — Improvement Software Loop`);
  console.log(`  ├─ project    ${getActiveProject()?.project?.name ?? '—'} (${REPO_ROOT})`);
  console.log(`  ├─ api        http://localhost:${serverCfg.port}/api/health`);
  console.log(`  ├─ dashboard  http://localhost:${serverCfg.port}/  (after dashboard:build)`);
  console.log(`  ├─ websocket  ws://localhost:${serverCfg.port}/ws`);
  console.log(`  ├─ repo       ${REPO_ROOT}`);
  console.log(`  ├─ agents     ${listAgents().length} registered${seeded.length ? ` (seeded: ${seeded.join(', ')})` : ''}`);
  console.log(`  ├─ managers   ${managers.names.join(', ')}`);
  const bl = baselineStatus();
  console.log(`  ├─ baseline   ${bl.baseBranch} (${bl.trackedFiles} tracked files)${bl.aligned ? '' : '  ⚠ NOT the checked-out branch!'}`);
  if (bl.warning) console.log(`  ├─ ⚠ WARNING  ${bl.warning}`);
  if (firstSignIn) {
    console.log('  ├─ first sign in  choose "I have an invitation code" and use');
    console.log(`  │               ${firstSignIn.email}   ${firstSignIn.inviteCode}`);
    console.log(`  │               (also written in ${firstSignIn.file}, until somebody uses it)`);
  }
  if (restoredAtStart) console.log(`  ├─ ${restoredAtStart.ok ? 'restored   ' : '⚠ NOT restored '} ${restoredAtStart.backup}${restoredAtStart.error ? `: ${restoredAtStart.error}` : ''}`);
  if (repaired?.length) console.log(`  ├─ repaired   scope of ${repaired.join(', ')} — it pointed at directories this branch does not have`);
  const c = controller.state();
  console.log(`  ├─ pipeline   work branch ${c.workBranch} · ${c.parallel.maxTasks} task(s) in parallel · ${c.batch.improvements} impr + ${c.batch.features} feat per run`);
  if (reaped || reapedIters) console.log(`  ├─ recovered  ${reaped} run(s), ${reapedIters} iteration(s) marked interrupted`);
  if (c.restartable.length) console.log(`  ├─ restartable ${c.restartable.length} failed run(s) can be resumed from their changes`);
  console.log(`  └─ apply mode ${orchestrator.state().applyMode}\n`);
  log.info('server', `control plane up on :${serverCfg.port}`, { data: { agents: listAgents().length } });
  startTeams();
  return atWork();
});

function atWork() {
  // Only where somebody puts the server back on: elsewhere leaving would mean being off.
  if (process.env.ISL_SUPERVISED) controller.onStuck = restart;
  controller.takeUpWaiting();

  // The loop AUTO-RESUMES if it was armed before this restart: an autonomous plane
  // that stops the moment its host restarts isn't autonomous. `desiredRunning` is the
  // persisted intent — true = keep it running, false = the operator explicitly stopped
  // it (respect that), null = fresh install (fall back to the autostart config).
  // A team that came only for a campaign does that and nothing else.
  const desired = process.env.ISL_TEAM_QUIET ? false : controller.desiredRunning;
  if (desired === true || (desired === null && (autonomy.autostartLoop || iterationCfg.autostart))) {
    controller.start();
    if (desired === true) console.log(`  ├─ loop        auto-resumed${TEAM_OF ? ` for ${getActiveProject().project.name}` : ''} (it was running before the restart)`);
  }
  reportToMain({ port: httpServer.address().port, working: () => controller.state().running, leave: (forGood) => { if (forGood) { controller.stop(); controller.cancel(); } shutdown(); }, answer: doPart });
  reportToKeeper(shutdown);
  startCampaigns();
  if (!process.env.ISL_TEAM_QUIET) wireRequests();
}

const shutdown = () => {
  // A shutdown is not the operator stopping the loop — don't persist it as "off", so
  // the loop re-arms on the next boot.
  controller.stop({ persist: false });
  stopManagers();
  const closed = new Promise((r) => { httpServer.close(r); setTimeout(r, 3000).unref(); });
  Promise.all([closed, stopTeams(), previewsGone()]).finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// An autonomous control plane must survive a single bad run. Log and keep serving
// rather than let one unhandled error take the whole fleet down.
process.on('unhandledRejection', (reason) => {
  const msg = reason?.message || String(reason);
  console.error('[unhandledRejection]', msg);
  try {
    log.error('server', `unhandled rejection: ${msg}`);
  } catch {
    /* ignore */
  }
});
process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err?.stack || err?.message || err);
  try {
    log.error('server', `uncaught exception: ${err?.message || err}`);
  } catch {
    /* ignore */
  }
});

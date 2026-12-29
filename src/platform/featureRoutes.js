import { overrideOf } from './accessPolicy.js';
import { emit } from '../bus.js';
import path from 'node:path';
import { benchBoard, startBench, stopBench } from '../bench/bench.js';
import { assignmentsSnapshot, chooseModels, pinModel, setAutoAssign, setDuels } from '../core/modelAssignments.js';
import { compareModels } from '../core/modelComparison.js';
import { getRoutingConfig, resetRoutingConfig, setRoutingConfig } from '../core/modelRouting.js';
import { log } from '../logger.js';
import { mountCodeIntelRoutes } from './routes/codeIntelRoutes.js';
import { mountOpenRoutes } from './routes/openRoutes.js';
import { mountEvidenceRoutes } from './routes/evidenceRoutes.js';
import { mountPluginRoutes } from './routes/pluginRoutes.js';
import { mountTrackerRoutes } from './routes/trackerRoutes.js';
import { mountRequestRoutes } from './routes/requestRoutes.js';
import { mountTrialRoutes } from './routes/trialRoutes.js';
import { mountResearchRoutes } from './routes/researchRoutes.js';
import { mountHandbookRoutes } from './routes/handbookRoutes.js';
import { mountSkillRoutes } from './routes/skillRoutes.js';
import { announceRuleChanges, mountGovernanceRoutes } from './routes/governanceRoutes.js';
import {
  onboardingStatus,
  buildContext,
  answerContextQuestion,
  verifyDocumentation,
} from '../context/contextManager.js';
import { ingestDocuments } from '../context/ingest.js';
import { refreshCodeStats } from '../context/codeScan.js';
import { listDocuments, getDocument, listFindings, resolveFinding } from '../context/contextDb.js';
import { rightsFor } from '../reliability/signalRights.js';
import { allowed } from './routes/managerRoutes.js';
import { reliabilityReport, distillImprovements, setSignalStatus, applySignal, undoSignal } from '../reliability/reliabilityManager.js';
import { researchProposals } from '../iteration/researcher.js';
import { landedCommits, describeCommits, commitDetail } from '../summary.js';
import { listPractices, practicesByLanguage, addPractice, deletePractice } from '../bestpractices/bestPracticesDb.js';
import { startComplianceCheck, complianceReport } from '../bestpractices/complianceManager.js';
import { resolveComplianceFinding } from '../bestpractices/complianceDb.js';
import { deployReport, defineReleaseStrategy, checkTerraformDrift } from '../deploy/deployManager.js';
import { resolveTerraformFinding } from '../deploy/deployDb.js';
import { listMemory, memoryStats, remember, pinMemory, deleteMemory, editMemory } from '../memory/memoryDb.js';
import { gone, undo } from './undo.js';
import { searchRecords } from './search.js';
import { lessonImpact } from '../memory/lessonImpact.js';
import { situationSnapshot, areaMap } from '../context/contextAgent.js';
import { networkSnapshot } from '../core/decisionNetwork.js';
import { allowLookup, getLastDependencyScan, lookupAllowed, startDependencyScan, isDependencyScanRunning } from '../deploy/depScan.js';
import { startRemediation, getLastRemediation, isRemediationRunning } from '../deploy/cveRemediate.js';
import { fleetCommits, startBisect, getLastBisect, isBisectRunning, revertCommit } from '../iteration/bisect.js';
import { getChangeBudget, setChangeBudget } from '../iteration/changeBudget.js';
import { listFlakyEvents, listFlakyTests, flakyStats, getFlakyRetries, setFlakyRetries, quarantineOn, setQuarantine, releaseFlakyTest, startFlakyScan, getLastFlakyScan, isFlakyScanRunning } from '../iteration/flaky.js';
import { MODES as MUTATION_MODES, mutationMode, setMutationMode } from '../iteration/mutationCheck.js';
import { ownCoverageMode, setCoverageGateMode, ownCoverageFloor, setCoverageGateFloor, DEFAULT_MIN_PCT } from '../iteration/changedLineCoverage.js';
import { scopeGateMode, setScopeGateMode } from '../iteration/scopeGate.js';
import { COPIED_MODES, copiedMode, setCopiedMode } from '../iteration/copiedCode.js';
import { analyseTree, applyCleanup } from '../workbench/treeCleaner.js';
import { pullModel, cancelPull, pullStatus, adoptModel, pullAndAdopt, currentAssignment, topLocalModels } from '../core/modelPull.js';
import { diagnose, repair, lastDiagnosis } from '../repair/repair.js';
import { deployStatus, promoteToMain } from '../iteration/promote.js';
import { verifyAtCommit } from '../iteration/promoteRisk.js';
import { planPromotion, applyPlan, dropPromotionBranch } from '../iteration/promoteAgent.js';
import { unlandedWork, recoveryDiff, parkAndRecut, listParked } from '../iteration/parkWork.js';
import { ROLE_KEYS } from '../config.js';
import { crossProjectPlan, applyCrossProjectTransfer } from '../core/crossProject.js';
import { scheduleStatus, setSchedule, runWindowNow } from '../core/improvementWindows.js';
import { queryIndex, knowledgeStats, startEmbeddingBuild, similarChanges } from '../context/knowledgeIndex.js';
import { buildDigest } from '../iteration/digest.js';
import { goalAnswer, setGoal } from '../iteration/goal.js';
import { generateChangelog } from '../iteration/changelog.js';
import { listReviewQueue, decideReview, reviewStats } from '../core/reviewQueue.js';
import { can, roleFor } from './rbac.js';
import { audit } from './platformDb.js';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { trustLedger } from '../core/trust.js';
import { dutyFor, giveReview, setReviewDuty } from './reviewDuty.js';
import { companyRules } from '../core/companyRules.js';
import { autonomyMode, getHealthGuard, setHealthGuard } from '../core/autonomy.js';
import { askBeforeRelease, askForChange, lookAtRequests } from '../deploy/changeRequests.js';
import { autoPromoteStatus, runAutoPromote, isAutoPromoteEnabled, setAutoPromoteEnabled } from '../deploy/autoPromote.js';
import {
  doraMetrics, listDeployments, checkBakeWindows, resolveBreach,
  getBakeWindowMinutes, setBakeWindowMinutes, autoRevertMode, setAutoRevert, takeReleaseBack,
} from '../deploy/dora.js';
import { getScope, setScope, resetScope, scopeBrief, focusShare, THEMES, THEME_KEYS, themeForAgent } from '../core/scope.js';
import { detectModels, detectedWithContext, getDetected, getModelConfig, setModelConfig, resetModelConfig, effectiveModels, testModel } from '../core/models.js';
import { getSetting, db } from '../db.js';

const wrap = (fn) => (req, res) => {
  new Promise((resolve) => resolve(fn(req, res))).catch((err) => {
    res.status(err.status ?? 400).json({ error: err.message });
  });
};

// Long LLM tasks run in the background; the dashboard learns they finished from
// the WebSocket events they emit. A per-key guard prevents overlapping runs.
const inflight = {};
function background(key, fn, label) {
  if (inflight[key]) return { started: false, busy: true };
  inflight[key] = true;
  Promise.resolve()
    .then(fn)
    .catch((e) => log.error('feature', `${label} failed: ${e.message}`))
    .finally(() => {
      inflight[key] = false;
    });
  return { started: true };
}

/** What a request may give as the id of a commit. Git would take `--force` as an option and check something else. */
const COMMIT_ID = /^[0-9a-f]{4,64}$/i;

/** A project folder named in a request: relative and inside the repository, or null. */
const projectDirFrom = (value) => {
  const dir = String(value || '.').replace(/\\/g, '/');
  return path.isAbsolute(dir) || dir.split('/').includes('..') ? null : dir;
};

export function mountFeatureRoutes(app, { reanalyzeManagers } = {}) {
  // Code-intelligence endpoints live in their own module (health, structure, coverage, impact,
  // blast radius, refactor preview, a11y audit, dedup, toolchain capability).
  mountCodeIntelRoutes(app, { wrap });
  // Enterprise governance: quality gates, protected paths, secret scan, licences, webhooks.
  app.use(announceRuleChanges);
  mountGovernanceRoutes(app, { wrap });
  // What other programs read: measures, the description of the API, settings and components as files.
  mountOpenRoutes(app, { wrap });
  mountEvidenceRoutes(app, { wrap });
  mountPluginRoutes(app, { wrap });
  mountTrackerRoutes(app, { wrap });
  mountRequestRoutes(app, { wrap });
  mountTrialRoutes(app, { wrap });
  mountResearchRoutes(app, { wrap });
  mountSkillRoutes(app, { wrap });
  mountHandbookRoutes(app, { wrap });

  const refresh = () => reanalyzeManagers?.();

  /* ------------------------------ context ------------------------------- */

  app.get('/api/context', wrap((_req, res) => res.json(onboardingStatus())));

  app.post(
    '/api/context/build',
    wrap((req, res) => {
      const force = !!req.body?.force;
      res.json(background('context', async () => {
        await buildContext({ force });
        refresh();
      }, 'context build'));
    }),
  );

  app.post(
    '/api/context/ingest',
    wrap((_req, res) => {
      res.json(background('ingest', async () => {
        await ingestDocuments({ force: false });
        refresh();
      }, 'doc ingest'));
    }),
  );

  app.post(
    '/api/context/verify',
    wrap((_req, res) => {
      res.json(background('verify', async () => {
        await verifyDocumentation({});
        refresh();
      }, 'doc verify'));
    }),
  );

  app.post(
    '/api/context/questions/:id',
    wrap((req, res) => {
      const r = answerContextQuestion(Number(req.params.id), String(req.body?.answer ?? ''));
      refresh();
      res.json(r);
    }),
  );

  app.post(
    '/api/context/scan',
    wrap((_req, res) => {
      res.json(background('scan', async () => {
        refreshCodeStats();
        refresh();
      }, 'code scan'));
    }),
  );

  app.get('/api/context/documents', wrap((_req, res) => res.json(listDocuments())));
  app.get(
    '/api/context/documents/:id',
    wrap((req, res) => {
      const doc = getDocument(Number(req.params.id), { withText: true });
      if (!doc) return res.status(404).json({ error: 'Document not found' });
      res.json(doc);
    }),
  );
  app.get('/api/context/findings', wrap((_req, res) => res.json(listFindings({ onlyOpen: false, limit: 200 }))));

  // The Context Agent: live situational awareness fed to every other agent.
  app.get('/api/context/situation', wrap((_req, res) => res.json({ snapshot: situationSnapshot(), areas: areaMap() })));

  // The Decision Network: the learned (agent × area) competence graph driving routing.
  app.get('/api/decisions', wrap((_req, res) => res.json(networkSnapshot())));

  // Known vulnerabilities in the target app's dependencies (npm audit, and osv.dev for everything else).
  // Slow + needs network, so the result is cached and refreshed by a background trigger.
  app.get('/api/dependencies', wrap((_req, res) => {
    res.json({ scan: getLastDependencyScan(), running: isDependencyScanRunning(), lookup: lookupAllowed() });
  }));
  // Sending the names of the packages to osv.dev is a decision about what leaves the machine.
  app.post('/api/dependencies/lookup', wrap((req, res) => res.json({ lookup: allowLookup(req.body?.on === true, req.user?.email || req.user?.id || 'system') })));
  app.post('/api/dependencies/scan', wrap((_req, res) => {
    const started = startDependencyScan();
    res.json({ started, running: true });
  }));

  // CVE auto-remediation: compute the semver-SAFE upgrades (lockfile-only, isolated worktree,
  // never --force, never touches the real checkout) and report which CVEs they close.
  app.get('/api/dependencies/remediate', wrap((_req, res) => {
    res.json({ result: getLastRemediation(), running: isRemediationRunning() });
  }));
  app.post('/api/dependencies/remediate', wrap((req, res) => {
    const projectDir = req.body?.projectDir ? String(req.body.projectDir) : null;
    res.json({ started: startRemediation(projectDir ? { projectDir } : {}), running: true });
  }));


  // Regression bisect & auto-revert: find the fleet commit that introduced a break and undo it.
  app.get('/api/regression/commits', wrap((_req, res) => res.json({ commits: fleetCommits({ limit: 25 }) })));
  app.get('/api/regression/bisect', wrap((_req, res) => res.json({ result: getLastBisect(), running: isBisectRunning() })));
  app.post('/api/regression/bisect', wrap((req, res) => {
    // The suite the project declares, and nothing else: a command taken from the request would let
    // anybody who may press "find the culprit" run any program on this machine.
    const projectDir = projectDirFrom(req.body?.projectDir);
    if (!projectDir) return res.status(400).json({ error: 'projectDir must be inside the repository' });
    const verify = { projectDir };
    const limit = req.body?.limit;
    const started = startBisect({ verify, limit: Math.min(30, Math.max(4, Number(limit) || 25)) });
    res.json({ started, running: true });
  }));
  app.post('/api/regression/revert', wrap(async (req, res) => {
    const sha = String(req.body?.sha || '').trim();
    if (!sha) return res.status(400).json({ error: 'sha required' });
    if (!COMMIT_ID.test(sha)) return res.status(400).json({ error: `unknown commit ${sha}` });
    const r = await revertCommit({ sha });
    if (!r.ok) return res.status(409).json({ ...r, error: r.error || r.reason });
    res.json(r);
  }));

  // Auto-changelog: theme-grouped release notes from the landed commits.
  app.get('/api/changelog', wrap((_req, res) => res.json(generateChangelog({ limit: 150 }))));

  // Digest: a plain-language "what improved" summary over a time window (default 24h).
  app.get('/api/digest', wrap((req, res) => {
    const hours = Math.min(24 * 90, Math.max(1, Number(req.query?.hours) || 24));
    const from = Number(req.query?.since);
    const since = Number.isFinite(from) && from > 0 ? Math.max(from, Date.now() - 90 * 86_400_000) : undefined;
    res.json(buildDigest({ hours: since ? Math.max(1, Math.round((Date.now() - since) / 3_600_000)) : hours, since }));
  }));

  // Knowledge index: BM25 retrieval over code symbols + shared memory — grounded search for the
  // agents and Alfred (the symbol-graph + lexical half of RAG; no embedding model required).
  // The exact words, in everything that was written down. The log quotes code: only who may read code finds it.
  app.get('/api/search', wrap((req, res) => res.json({ results: searchRecords(req.query?.q, { log: can(ACTIVE_PROJECT_ID, req.user, 'code.read') }) })));
  app.get('/api/knowledge', wrap(async (req, res) => {
    const q = String(req.query?.q || '').trim();
    if (!q) return res.json({ query: '', results: [], stats: await knowledgeStats() });
    const r = await queryIndex(q, { k: 10 });
    res.json({ ...r, stats: await knowledgeStats() });
  }));
  app.post('/api/knowledge/embed', wrap(async (_req, res) => {
    const started = startEmbeddingBuild();
    res.json({ started, stats: await knowledgeStats() });
  }));
  app.get('/api/similar-changes', wrap(async (req, res) => {
    const q = String(req.query?.q || '').trim();
    res.json(q ? await similarChanges(q, { k: 6, attempts: true }) : { query: '', changes: [] });
  }));

  // Scheduled improvement windows: heavier passes (CVE scan, seeds, health, transfer) in quiet hours.
  app.get('/api/schedule', wrap((_req, res) => res.json(scheduleStatus())));
  app.post('/api/schedule', wrap((req, res) => { setSchedule(req.body || {}); emit('config.changed', { what: 'schedule' }); res.json(scheduleStatus()); }));
  app.post('/api/schedule/run-now', wrap((_req, res) => res.json(runWindowNow())));

  // Cross-project learning transfer: promote proven patterns from one project to stack-compatible
  // others, so every project benefits from what any project learned.
  app.get('/api/cross-project', wrap((_req, res) => res.json(crossProjectPlan())));
  app.post('/api/cross-project/apply', wrap((req, res) => {
    const { from, to, max } = req.body || {};
    res.json(applyCrossProjectTransfer({ from, to, max: Math.min(20, Math.max(1, Number(max) || 10)) }));
  }));

  // Flaky-test detection & quarantine: a failing suite that passes on retry is a flake, not a
  // regression — it must not reject good changes. Surface the flakes + tune the retry guard.
  app.get('/api/flaky', wrap((_req, res) => res.json({ events: listFlakyEvents(), stats: flakyStats(), tests: listFlakyTests(), quarantine: quarantineOn(), retries: getFlakyRetries(), scan: getLastFlakyScan(), running: isFlakyScanRunning() })));
  app.post('/api/flaky/retries', wrap((req, res) => res.json({ retries: setFlakyRetries(req.body?.retries) })));
  app.post('/api/flaky/quarantine', wrap((req, res) => res.json({ quarantine: setQuarantine(req.body?.on !== false) })));
  app.post('/api/flaky/release', wrap((req, res) => (releaseFlakyTest(req.body?.id) ? res.json({ released: true }) : res.status(404).json({ error: 'Test not found' }))));
  /* ── Models: obtain one, then hand it to the agents ───────────────────────── */
  app.get('/api/models/pulls', wrap((_req, res) => res.json({
    ...pullStatus(),
    assignment: currentAssignment(),
    roles: ROLE_KEYS,
    // The strongest models already installed, so the page opens on what is usable rather than on an
    // empty text field. Cached detection — this must not probe Ollama on every poll.
    top: topLocalModels(getDetected(), 5),
  })));
  app.post('/api/models/pull', wrap((req, res) => {
    const { model, adopt, roles, chat } = req.body || {};
    if (!model) return res.status(400).json({ error: 'model is required' });
    // The adopting form resolves only when the download AND the test are done, which can be many
    // minutes; the plain form returns immediately and the UI follows `model.pull` on the socket.
    if (adopt) {
      return pullAndAdopt(model, { roles, alsoChat: !!chat }).then((r) => res.json(r), (e) => res.status(500).json({ error: e.message }));
    }
    res.json(pullModel(model));
  }));
  app.post('/api/models/pull/cancel', wrap((req, res) => res.json(cancelPull(req.body?.model))));
  app.post('/api/models/adopt', wrap(async (req, res) => {
    const { model, roles, chat, verify } = req.body || {};
    if (!model) return res.status(400).json({ error: 'model is required' });
    res.json(await adoptModel(model, { roles, alsoChat: !!chat, verify: verify !== false }));
  }));

  /* ── Repair: is the app working, and can it be made to work ───────────────── */
  // Both run in a detached worktree and neither writes to the operator's checkout — a repair
  // produces a diff to review, applied through the same path as any other change.
  app.get('/api/repair', wrap((_req, res) => res.json({ last: lastDiagnosis() })));
  app.post('/api/repair/diagnose', wrap(async (_req, res) => res.json(await diagnose())));
  app.post('/api/repair/run', wrap(async (req, res) => {
    const commit = String(req.body?.commit || 'HEAD');
    if (commit !== 'HEAD' && !COMMIT_ID.test(commit)) return res.status(400).json({ error: `unknown commit ${commit}` });
    res.json(await repair({ commit }));
  }));

  /*
   * Auto-fix a commit that is blocking a promotion.
   *
   * Only meaningful for a risk the repair loop can actually address — a commit that does not boot.
   * A merge conflict against the operator's own uncommitted edits is NOT one of those, and offering
   * to "fix" it would mean deciding on their behalf which version of their work to discard.
   */
  /*
   * Verify the commit you are about to promote TO.
   *
   * The authoritative gate. A fast-forward installs one state — the tip of the range — so running
   * the real suite and the boot check there answers the question, whatever any individual commit's
   * history says. It clears commits the historical record flags, which is the common case and the
   * whole reason promotion had become unusable.
   */
  /*
   * THE PROMOTE AGENT: plan → approve → apply.
   *
   * A fast-forward can only land a contiguous prefix, so one bad commit walls off everything after
   * it — measured on a real branch: 49 commits ahead, the OLDEST carrying a security finding,
   * therefore nothing promotable at all. Cherry-picking the chosen commits onto a fresh branch off
   * the base lifts that, at the cost of having to reason about dependencies, which is what the plan
   * does. Planning touches nothing; applying is a separate, explicit call.
   */
  app.post('/api/deploy/plan', wrap(async (req, res) => {
    const status = deployStatus();
    const assessed = status.risk?.commits || [];
    const alsoExclude = new Set((req.body?.exclude || []).map(String));

    const plan = await planPromotion({
      commits: assessed,
      isBroken: (c) => {
        if (alsoExclude.has(c.sha)) return 'you excluded it';
        const blocking = c.risks.filter((r) => r.blocks);
        return blocking.length ? blocking.map((r) => r.label).join('; ') : null;
      },
    });
    res.json(plan);
  }));

  app.post('/api/deploy/apply-plan', wrap(async (req, res) => {
    const shas = (req.body?.shas || []).map(String).filter(Boolean);
    if (!shas.length) return res.status(400).json({ error: 'no commits approved' });
    const built = await applyPlan(shas);
    if (!built.ok) return res.json(built);
    await askBeforeRelease();

    // The main checkout still only ever fast-forwards — onto a branch containing exactly what was
    // approved. `stash` handles the operator's overlapping edits the same way as a normal promote.
    try {
      // `from` names the assembled branch: the approved commits live there, cut from the base, not
      // on the work branch. The fast-forward itself is unchanged.
      const promoted = promoteToMain(built.tip, { stash: !!req.body?.stash, from: built.branch, ...overrideOf(req) });
      res.json({ ...promoted, plan: { applied: built.applied, shas: built.shas } });
    } catch (err) {
      res.json({ ok: false, error: err.message });
    } finally {
      // Refused or not. What it holds are copies of commits that are still on the work branch, and the next
      // attempt assembles them again: every refusal used to leave one more branch behind.
      dropPromotionBranch(built.branch);
    }
  }));

  /*
   * Park the work branch and re-cut it from the base.
   *
   * NOT "delete the broken commits": 102 iteration records and 58 deployment rows reference those
   * SHAs, and dropping them orphans the link between a commit and the run that produced it. Parking
   * keeps every commit reachable under a dated name while the counter at the top of the page goes
   * back to meaning something.
   */
  app.get('/api/deploy/unlanded', wrap((req, res) => res.json({ ...unlandedWork(req.query?.branch || null), parked: listParked() })));
  // `?branch=` targets a parked branch — after a re-cut that is the only place the unlanded work is.
  app.get('/api/deploy/recovery-patch', wrap((req, res) => res.json(recoveryDiff({ branch: req.query?.branch || null }))));
  app.post('/api/deploy/park', wrap((req, res) => res.json(parkAndRecut({ force: !!req.body?.force, dryRun: !!req.body?.dryRun }))));

  app.post('/api/deploy/verify', wrap(async (req, res) => {
    const sha = String(req.body?.sha || '').trim();
    if (!sha) return res.status(400).json({ error: 'sha is required' });
    if (!COMMIT_ID.test(sha)) return res.status(400).json({ error: `unknown commit ${sha}` });
    res.json(await verifyAtCommit(sha));
  }));

  // The register where the company approves what goes out: ask there, and look there without waiting for the next time.
  app.post('/api/deploy/change-request', wrap(async (req, res) => {
    const upTo = req.body?.upTo ? String(req.body.upTo) : null;
    if (upTo && !COMMIT_ID.test(upTo)) return res.status(400).json({ error: `unknown commit ${upTo}` });
    const made = await askForChange({ upTo, by: req.user?.email || 'operator' });
    audit('deploy.change_asked', { actor: req.user?.email || 'operator', target: made.number });
    res.json(made);
  }));
  app.post('/api/deploy/change-request/look', wrap(async (_req, res) => res.json(await lookAtRequests())));

  /*
   * Repair a commit that does not BOOT.
   *
   * Narrower than it first was, deliberately. It was routed at any "fixable" risk including a red
   * test suite, and `repair()` only ever checks whether the app comes up — so on a commit whose
   * tests had failed it answered "every check already passes — there is nothing to repair", which
   * is a true statement about a question nobody asked. A tool that answers confidently off-target
   * is worse than one that declines.
   */
  app.post('/api/deploy/autofix', wrap(async (req, res) => {
    const sha = String(req.body?.sha || '').trim();
    if (!sha) return res.status(400).json({ error: 'sha is required' });
    const status = deployStatus();
    const commit = status.risk?.commits?.find((c) => c.sha === sha);
    if (!commit) return res.status(404).json({ error: `${sha} is not among the commits ahead` });

    const codes = new Set(commit.risks.map((r) => r.code));
    if (!codes.has('app-broken')) {
      return res.json({
        ok: false,
        notFixable: true,
        reason: codes.has('broke-tests')
          ? 'a failing test suite is not something the boot repair can address — verify the tip instead: a later commit may already have fixed it, and that is the state that actually lands'
          : codes.has('conflict')
            ? 'this overlaps your own uncommitted edits — promote with "set my edits aside", which stashes just those files and restores them afterwards'
            : `nothing here is repairable by booting the app (${[...codes].join(', ') || 'no recorded risk'})`,
      });
    }
    res.json({ ...(await repair({ commit: sha })), sha, risks: commit.risks });
  }));

  // Coverage of the lines a change ADDS — the gate the repo-wide percentage cannot express. Ships
  // advisory: the number is recorded on every run so the choice to enforce is made against this
  // repo's real distribution, not a guess. See changedLineCoverage.js.
  app.get('/api/coverage-gate', wrap((_req, res) => res.json({
    mode: ownCoverageMode(),
    minPct: ownCoverageFloor(),
    company: companyRules().coverage,
    modes: ['off', 'advisory', 'enforce'],
    defaultMinPct: DEFAULT_MIN_PCT,
  })));
  app.post('/api/coverage-gate', wrap((req, res) => {
    const mode = req.body?.mode == null ? ownCoverageMode() : setCoverageGateMode(req.body.mode);
    const minPct = req.body?.minPct == null ? ownCoverageFloor() : setCoverageGateFloor(req.body.minPct);
    res.json({ mode, minPct });
  }));

  // Whether the tests notice a mistake put in the code on purpose. See mutationCheck.js.
  app.get('/api/mutation-check', wrap((_req, res) => res.json({ mode: mutationMode(), modes: MUTATION_MODES })));
  app.post('/api/mutation-check', wrap((req, res) => {
    if (!MUTATION_MODES.includes(req.body?.mode)) return res.status(400).json({ error: 'mode must be off, advisory or enforce' });
    res.json({ mode: setMutationMode(req.body.mode) });
  }));

  // Whether a change brings in code that somebody else wrote. See copiedCode.js.
  app.get('/api/copied-code', wrap((_req, res) => res.json({ mode: copiedMode(), modes: COPIED_MODES })));
  app.post('/api/copied-code', wrap((req, res) => res.json({ mode: setCopiedMode(req.body?.mode) })));

  /*
   * Identificatori usati e legati da nessuna parte, sui soli file toccati dalla modifica.
   *
   * Stessa forma della rotta di coverage e per lo stesso motivo: parte consultivo, e la decisione di
   * portarlo a `enforce` si prende guardando quante volte ha parlato su diff veri, non a intuito.
   * Su 220 file sani di questo progetto ne segnala 3 a torto — troppo pochi per essere rumore,
   * troppi per bloccare una run. Vedi scopeGate.js.
   */
  app.get('/api/scope-gate', wrap((_req, res) => res.json({
    mode: scopeGateMode(),
    modes: ['off', 'advisory', 'enforce'],
  })));
  app.post('/api/scope-gate', wrap((req, res) => {
    const mode = req.body?.mode == null ? scopeGateMode() : setScopeGateMode(req.body.mode);
    res.json({ mode });
  }));

  /*
   * L'albero di lavoro sporco, spiegato invece che solo segnalato.
   *
   * GET classifica e non tocca niente; POST agisce solo sui percorsi scelti, rifiuta tutto ciò che
   * contiene lavoro vero e lascia sempre una via di recupero. Vedi treeCleaner.js.
   */
  app.get('/api/tree/clean', wrap((_req, res) => res.json(analyseTree())));
  app.post('/api/tree/clean', wrap((req, res) => {
    const paths = Array.isArray(req.body?.paths) ? req.body.paths : [];
    if (!paths.length) return res.status(400).json({ error: 'say which paths to clean up' });
    res.json(applyCleanup(paths, { dryRun: !!req.body?.dryRun }));
  }));

  app.post('/api/flaky/scan', wrap((req, res) => {
    const { runs } = req.body || {};
    const projectDir = projectDirFrom(req.body?.projectDir);
    if (!projectDir) return res.status(400).json({ error: 'projectDir must be inside the repository' });
    const started = startFlakyScan({ projectDir, runs: Math.min(8, Math.max(2, Number(runs) || 4)) });
    res.json({ started, running: true });
  }));

  // Change-size budget: caps how much one iteration may change (soft → review, hard → veto).
  app.get('/api/change-budget', wrap((_req, res) => res.json(getChangeBudget())));
  app.post('/api/change-budget', wrap((req, res) => res.json(setChangeBudget(req.body || {}))));

  // Human review queue + per-agent trust: risky/low-trust changes wait for a human, the rest
  // auto-land. Advisory on the commit (the loop never stalls); the queue governs human blessing.
  app.get('/api/review-queue', wrap((req, res) => {
    const status = req.query?.status ? String(req.query.status) : null;
    const { items, ...duty } = dutyFor(listReviewQueue({ status }), req.user);
    res.json({ items, duty, stats: reviewStats(), trust: trustLedger(), autonomy: autonomyMode() });
  }));
  // Who is expected to decide on a change, and by when.
  app.post('/api/review-queue/duty', wrap((req, res) => {
    const next = setReviewDuty(req.body || {}, req.user.email);
    emit('config.changed', { what: 'rules' });
    res.json(next);
  }));
  app.post('/api/review-queue/:id/assign', wrap((req, res) => res.json(giveReview(Number(req.params.id), req.body || {}, req.user))));
  // Trust-gated auto-promotion: which earned commits could fast-forward to the base branch.
  // GET is a pure dry-run; the promote itself is off by default and operator-gated.
  app.get('/api/auto-promote', wrap((_req, res) => res.json({ ...autoPromoteStatus(), enabled: isAutoPromoteEnabled() })));
  app.post('/api/auto-promote/enabled', wrap((req, res) => res.json({ enabled: setAutoPromoteEnabled(req.body?.enabled) })));
  app.post('/api/auto-promote/run', wrap(async (req, res) => { await askBeforeRelease(); res.json(runAutoPromote({ force: !!req.body?.force })); }));

  // DORA + the post-deploy guardrail. The metrics are split ISL vs human and reported whichever way
  // they come out; `autoRevert` is standing authorisation to EXECUTE a revert rather than propose
  // one, so it is a deliberate, separately-named choice.
  // `recent`, not `deployments` — the metrics object already has a `deployments` COUNT, and
  // spreading a list over it would silently turn a number into an array for every reader.
  app.get('/api/dora', wrap((req, res) => res.json({
    ...doraMetrics({ days: Math.min(365, Math.max(1, Number(req.query?.days) || 30)) }),
    recent: listDeployments(25),
  })));
  app.post('/api/dora/check', wrap(async (_req, res) => res.json(await checkBakeWindows({ again: true }))));
  app.post('/api/dora/bake-window', wrap((req, res) => { setBakeWindowMinutes(req.body?.minutes); res.json({ minutes: getBakeWindowMinutes() }); }));
  app.post('/api/dora/auto-revert', wrap((req, res) => {
    const { mode } = req.body || {};
    if (!['off', 'branch', 'release'].includes(mode)) return res.status(400).json({ error: "mode must be 'off', 'branch' or 'release'" });
    // It lets ISL move the main branch by itself, so it takes the right to do that.
    if (mode === 'release' && !can(ACTIVE_PROJECT_ID, req.user, 'deploy.promote')) return res.status(403).json({ error: 'Undoing a whole release needs the right to release.' });
    setAutoRevert(mode);
    audit('deploy.take_back_changed', { actor: req.user?.email || 'operator', detail: { mode } });
    return res.json({ mode: autoRevertMode() });
  }));
  app.post('/api/dora/:id/undo', wrap(async (req, res) => res.json(await takeReleaseBack(req.params.id, { by: req.user?.email || 'operator' }))));
  app.post('/api/dora/:id/resolve', wrap((req, res) => res.json(resolveBreach(Number(req.params.id), { revertedSha: req.body?.sha || null }))));

  // Health-gated autonomy: the drop threshold below a recent health peak that suspends auto-land.
  app.get('/api/autonomy', wrap((_req, res) => res.json({ ...autonomyMode(), guardDrop: getHealthGuard() })));
  app.post('/api/autonomy', wrap((req, res) => { setHealthGuard(req.body?.guardDrop); res.json({ ...autonomyMode(), guardDrop: getHealthGuard() }); }));
  app.post('/api/review-queue/:id/decide', wrap((req, res) => {
    const verdict = req.body?.verdict === 'approve' ? 'approve' : 'reject';
    // The decision must be attributable to a person. `'operator'` as a fallback would have made
    // every anonymous approval indistinguishable — and segregation of duties needs an identity to
    // compare against, so an unidentified approver is refused rather than defaulted.
    const by = req.user?.email || req.user?.id;
    if (!by) return res.status(401).json({ error: 'an approval must be attributable to an identified user' });
    if (!can(ACTIVE_PROJECT_ID, req.user, 'review.decide')) {
      audit('review.denied_no_capability', { actor: by, target: String(req.params.id), detail: { role: roleFor(ACTIVE_PROJECT_ID, req.user) } });
      return res.status(403).json({ error: 'your role in this project cannot decide reviews', role: roleFor(ACTIVE_PROJECT_ID, req.user) });
    }
    try {
      const item = decideReview(Number(req.params.id), verdict, by, { note: req.body?.note, from: req.key?.scope === 'editor' ? 'editor' : null });
      if (!item) return res.status(404).json({ error: 'not found or already decided' });
      emit('review.decided', { reviewId: item.id, status: item.status });
      res.json(item);
    } catch (err) {
      // 409, not 403: the identity IS permitted to approve changes — just not this one.
      if (err.name === 'SodViolation') return res.status(409).json({ error: err.reason, control: 'segregation-of-duties' });
      throw err;
    }
  }));

  // MODELS & LLM — detect what's actually available and let the operator pick per role, live.
  app.get('/api/models', wrap((_req, res) => {
    res.json({ detected: detectedWithContext(), config: getModelConfig(), effective: effectiveModels() });
  }));
  app.post('/api/models/detect', wrap(async (_req, res) => {
    res.json({ detected: await detectModels(), config: getModelConfig(), effective: effectiveModels() });
  }));
  app.post('/api/models/config', wrap((req, res) => {
    const config = setModelConfig(req.body || {});
    audit('models.config_changed', { actor: req.user?.email, detail: req.body || {} });
    emit('config.changed', { what: 'models' });
    res.json({ config, effective: effectiveModels() });
  }));
  app.post('/api/models/reset', wrap((req, res) => {
    const config = resetModelConfig();
    audit('models.config_reset', { actor: req.user?.email });
    emit('config.changed', { what: 'models' });
    res.json({ config, effective: effectiveModels() });
  }));
  app.get('/api/models/compare', wrap((req, res) => {
    const days = Math.min(365, Math.max(1, Math.floor(Number(req.query?.days)) || 30));
    res.json(compareModels({ days }));
  }));
  // The same exercises for every model, with a mark.
  app.get('/api/models/bench', wrap((_req, res) => res.json(benchBoard())));
  app.post('/api/models/bench', wrap((req, res) => {
    const started = startBench({ models: req.body?.models, by: req.user?.email });
    audit('models.bench', { actor: req.user?.email, detail: { models: started.models } });
    res.json(started);
  }));
  app.post('/api/models/bench/stop', wrap((req, res) => {
    const r = stopBench();
    if (r.stopped) audit('models.bench_stopped', { actor: req.user?.email, detail: { models: r.models } });
    res.json(r);
  }));
  // WHO CHOSE WHICH MODEL FOR WHICH AGENT, and the operator's override.
  app.get('/api/models/assignments', wrap((_req, res) => res.json(assignmentsSnapshot())));
  app.post('/api/models/assignments/auto', wrap((req, res) => {
    const snapshot = setAutoAssign(!!req.body?.enabled);
    audit('models.auto_assign', { actor: req.user?.email, detail: { enabled: snapshot.auto } });
    res.json(snapshot);
  }));
  app.post('/api/models/assignments/duels', wrap((req, res) => {
    const snapshot = setDuels(!!req.body?.enabled);
    audit('models.duels', { actor: req.user?.email, detail: { enabled: snapshot.duels } });
    res.json(snapshot);
  }));
  // For some agents together: every model, only these, or always this one.
  app.post('/api/models/assignments', wrap((req, res) => {
    const { agents, way, models } = req.body || {};
    const snapshot = chooseModels({ agents, way, models, by: req.user?.email });
    audit('models.chosen', { actor: req.user?.email, target: [agents].flat().slice(0, 5).join(', '), detail: { agents, way, models } });
    res.json(snapshot);
  }));
  app.post('/api/models/assignments/:agent', wrap((req, res) => {
    const model = String(req.body?.model || '').trim() || null;
    const snapshot = pinModel(req.params.agent, model, { by: req.user?.email });
    audit(model ? 'models.pinned' : 'models.unpinned', { actor: req.user?.email, target: req.params.agent, detail: { model } });
    res.json(snapshot);
  }));
  app.get('/api/models/routing', wrap((_req, res) => res.json({ config: getRoutingConfig() })));
  app.post('/api/models/routing', wrap((req, res) => {
    const config = req.body?.reset ? resetRoutingConfig() : setRoutingConfig(req.body || {});
    audit('models.routing_changed', { actor: req.user?.email, detail: config });
    emit('config.changed', { what: 'model-routing' });
    res.json({ config });
  }));
  app.post('/api/models/test', wrap(async (req, res) => {
    const id = String(req.body?.model || '').trim();
    if (!id) return res.status(400).json({ error: 'model required' });
    res.json(await testModel(id, { embedding: !!req.body?.embedding }));
  }));

  // IMPROVEMENT SCOPE — the human's steering wheel: the focus mix, caps, directives, exclusions and
  // research topics that the planner, every agent, the managers and the online research must follow.
  app.get('/api/scope', wrap((_req, res) => {
    const scope = getScope();
    const share = focusShare(scope);
    // What the fleet has ACTUALLY been doing lately, so the operator can see drift vs. their intent.
    let actual = null;
    try {
      const rows = db.prepare(
        `SELECT t.agent AS agent, COUNT(*) n FROM tasks t
         JOIN iterations i ON i.id = t.iteration_id
         WHERE i.status IN ('committed','promoted') GROUP BY t.agent`,
      ).all();
      const byTheme = {};
      let total = 0;
      for (const r of rows) { const th = themeForAgent(r.agent); byTheme[th] = (byTheme[th] || 0) + r.n; total += r.n; }
      if (total) actual = Object.fromEntries(THEME_KEYS.map((k) => [k, Math.round(((byTheme[k] || 0) / total) * 100)]));
    } catch { /* history not ready */ }
    res.json({
      scope,
      chosen: getSetting('improvementScope', null) !== null, // somebody set it, as opposed to the defaults
      share: Object.fromEntries(THEME_KEYS.map((k) => [k, Math.round(share[k] * 100)])),
      actual,
      themes: THEMES,
      brief: scopeBrief(scope),
    });
  }));
  const scopeAnswer = (res, scope) => { emit('config.changed', { what: 'scope' }); res.json({ scope, brief: scopeBrief() }); };
  app.post('/api/scope', wrap((req, res) => scopeAnswer(res, setScope(req.body || {}))));
  app.post('/api/scope/reset', wrap((_req, res) => scopeAnswer(res, resetScope())));

  // Goal-setting: the operator's current objective the fleet plans toward.
  app.get('/api/goal', wrap((_req, res) => res.json(goalAnswer())));
  app.post('/api/goal', wrap((req, res) => res.json(setGoal(req.body || {}))));
  app.post('/api/context/findings/:id/resolve', wrap((req, res) => {
    resolveFinding(Number(req.params.id));
    refresh();
    res.json({ ok: true });
  }));

  /* ------------------------------ summary ------------------------------- */
  // What actually landed: the committed iterations, selectable, with an on-demand
  // plain-English summary of a chosen subset.
  app.get('/api/summary/commits', wrap((_req, res) => res.json(landedCommits())));
  app.get('/api/summary/commits/:id', wrap((req, res) => {
    const d = commitDetail(req.params.id);
    if (!d) return res.status(404).json({ error: 'Commit not found' });
    res.json(d);
  }));
  app.post('/api/summary/describe', wrap(async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (!ids.length) return res.status(400).json({ error: 'Select at least one commit' });
    res.json(await describeCommits(ids));
  }));

  /* -------------------------- best practices ---------------------------- */
  app.get('/api/bestpractices', wrap((req, res) => {
    res.json({
      byLanguage: practicesByLanguage(),
      list: listPractices({ language: req.query.language || null, category: req.query.category || null }),
    });
  }));
  app.post('/api/bestpractices', wrap((req, res) => {
    const { language, category, title, rule, severity, rationale } = req.body ?? {};
    if (!language || !title || !rule) throw new Error('language, title and rule are required');
    res.json({ id: addPractice({ language, category: category || 'maintainability', title, rule, severity, rationale }) });
  }));
  app.delete('/api/bestpractices/:id', wrap((req, res) => res.json(gone(req, deletePractice(Number(req.params.id))))));

  /* ---------------------------- compliance ------------------------------ */
  app.get('/api/compliance', wrap((_req, res) => res.json(complianceReport())));
  app.post('/api/compliance/check', wrap((req, res) => {
    const languages = Array.isArray(req.body?.languages) ? req.body.languages : null;
    const job = startComplianceCheck({ languages });
    job?.then(refresh);
    res.json(job ? { started: true } : { started: false, busy: true });
  }));
  app.post('/api/compliance/findings/:id/resolve', wrap((req, res) => {
    resolveComplianceFinding(Number(req.params.id));
    refresh();
    res.json({ ok: true });
  }));

  /* ------------------------------- deploy ------------------------------- */
  app.get('/api/deploy/cloud', wrap((_req, res) => res.json(deployReport())));
  app.post('/api/deploy/strategy', wrap((req, res) => {
    const cloud = ['gcp', 'aws', 'generic'].includes(req.body?.cloud) ? req.body.cloud : 'gcp';
    res.json(background(`strategy-${cloud}`, async () => {
      await defineReleaseStrategy({ cloud });
      refresh();
    }, `${cloud} release strategy`));
  }));
  app.post('/api/deploy/terraform-check', wrap((_req, res) => {
    res.json(background('tf-check', async () => {
      await checkTerraformDrift({});
      refresh();
    }, 'terraform drift check'));
  }));
  app.post('/api/deploy/terraform-findings/:id/resolve', wrap((req, res) => {
    resolveTerraformFinding(Number(req.params.id));
    refresh();
    res.json({ ok: true });
  }));

  /* ------------------------- shared memory ------------------------------ */
  // `impact` answers the question a memory page could never answer before: is any of this WORKING?
  // A lesson that has not reduced its failure is the one an operator needs to see — it usually means
  // the diagnosis is wrong, not that the fleet is ignoring instruction.
  app.get('/api/memory', wrap((req, res) => res.json({
    stats: memoryStats(),
    list: listMemory({ scope: req.query.scope || null, limit: 400 }),
    impact: lessonImpact(),
  })));
  app.post('/api/memory', wrap((req, res) => {
    const { scope, kind, title, content } = req.body ?? {};
    if (!title?.trim()) throw new Error('title is required');
    const id = remember({ scope: scope || 'global', kind: kind || 'lesson', title, content, source: 'operator' });
    refresh();
    emit('config.changed', { what: 'memory' });
    res.json({ id });
  }));
  app.post('/api/memory/:id/pin', wrap((req, res) => {
    pinMemory(Number(req.params.id), req.body?.pinned !== false);
    emit('config.changed', { what: 'memory' });
    res.json({ ok: true });
  }));
  app.delete('/api/memory/:id', wrap((req, res) => {
    const answer = gone(req, deleteMemory(Number(req.params.id)));
    emit('config.changed', { what: 'memory' });
    res.json(answer);
  }));
  app.patch('/api/memory/:id', wrap((req, res) => {
    editMemory(Number(req.params.id), req.body ?? {});
    emit('config.changed', { what: 'memory' });
    res.json({ ok: true });
  }));
  // Whatever the deletions above and in `server.js` took away, for the person who asked for them.
  app.post('/api/undo/:token', wrap((req, res) => {
    undo(req.user, req.params.token);
    refresh();
    emit('config.changed', { what: 'undo' });
    res.json({ ok: true });
  }));

  /* ------------------------------ research ------------------------------ */
  // On-demand: search the web for the best features for this project's stack and
  // land concrete ideas in the backlog.
  app.post(
    '/api/research',
    wrap((_req, res) => {
      res.json(background('research', async () => {
        await researchProposals({ count: 8 });
        refresh();
      }, 'feature research'));
    }),
  );

  /* ---------------------------- reliability ----------------------------- */

  app.get('/api/reliability', wrap((_req, res) => res.json(reliabilityReport())));

  app.post(
    '/api/reliability/distill',
    wrap((_req, res) => {
      res.json(background('distill', async () => {
        await distillImprovements({});
        refresh();
      }, 'reliability distill'));
    }),
  );

  app.post(
    '/api/reliability/signals/:id/:action',
    wrap(async (req, res) => {
      const action = req.params.action;
      const id = Number(req.params.id);
      if ((action === 'apply' || action === 'undo') && !allowed(req.user, rightsFor(id, { undo: action === 'undo' }))) {
        return res.status(403).json({ error: 'your role in this project does not allow what this correction changes' });
      }
      if (action === 'apply') {
        // Actually apply the fix (update the agent / run params / manager), not just mark it.
        const r = await applySignal(id, { by: req.user?.email });
        refresh();
        return res.json({ ok: true, applied: r.applied ?? null });
      }
      if (action === 'undo') {
        await undoSignal(id, { by: req.user?.email });
        refresh();
        return res.json({ ok: true });
      }
      if (action === 'dismiss') {
        setSignalStatus(id, 'dismissed');
        refresh();
        return res.json({ ok: true });
      }
      return res.status(400).json({ error: 'Unknown action' });
    }),
  );
}

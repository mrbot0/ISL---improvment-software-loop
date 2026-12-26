/**
 * What each endpoint answers, for the tests of the dashboard. Data only, so that
 * `test/dashboardContract.test.js` can load it too: it starts a real server and fails if a shape here
 * has a field the server does not send. Before that check existed, about thirty of these fields were
 * invented, and tests were green over panels that were blank in the product.
 */
const now = Date.now();

/** Per-endpoint shapes, keyed by the `api.*` method name. */
export const API_SHAPES = {
  // Every kind of entry, so each branch of the list renders.
  inbox: {
    items: [
      { id: 'release:3', kind: 'release', level: 'urgent', key: 'Release {to} went wrong', vars: { to: 'abc1234' }, title: 'Release abc1234 went wrong', detail: 'errors doubled', at: now, to: 'deploy' },
      { id: 'question:7', kind: 'question', level: 'soon', title: 'Which browsers must be supported?', detail: null, at: now, to: 'context' },
      { id: 'anomaly:slow', kind: 'anomaly', level: 'whenever', title: 'the model is slow', detail: 'seen 4 times', at: now, to: 'reliability' },
    ],
    counts: { urgent: 1, soon: 1, whenever: 1 }, unavailable: [],
  },
  messages: [],
  iterations: [
    { id: 4, status: 'rolled_back', planTitle: 'Improve y', startedAt: now, finishedAt: now, scores: { total: 51 }, filesChanged: 1 },
    { id: 3, status: 'committed', planTitle: 'Improve x', startedAt: now, finishedAt: now, scores: { total: 84 }, filesChanged: 2 },
  ],
  modelPulls: { roles: ['plan', 'implement', 'review'], active: [], recent: [], assignment: { default: '', chat: '', embed: '', roles: { implement: 'qwen3.6' } }, top: { total: 1, rule: 'largest first', models: [{ id: 'qwen3.6', rank: 1, paramsB: 8, sizeGB: 5, why: 'installed' }] } },
  adminSystem: { version: '2.0.0', node: 'v24.0.0', uptimeSec: 93784, memoryMB: 180, activeSessions: 1, users: 2, projects: 1 },
  toolchain: { detected: [{ dir: '.', test: { id: 'node-test', cmd: 'node --test' }, build: null, lint: { id: 'eslint' } }], supported: {}, counts: {} },
  modelAssignments: {
    auto: true, configured: 'qwen3.6', detectedAt: now,
    models: [{ id: 'qwen3.6', usable: true }, { id: 'big:480b-cloud', remote: true, usable: false }],
    agents: [
      { agent: 'implementer', manager: 'Quality', model: 'qwen3.6', source: 'phase', reason: 'the configured model', pinned: null, pinUnavailable: false, assigned: null, record: [{ model: 'qwen3.6', decided: 5, landed: 4, trials: 5 }] },
      { agent: 'security', manager: 'Risk', model: 'qwen3.6', source: 'phase', reason: 'the configured model', pinned: 'gone:7b', pinUnavailable: true, assigned: null, record: [] },
    ],
    history: [{ id: 1, ts: now, agent: 'security', decided_by: 'operator', model: 'gone:7b', previous: null, kind: 'pinned', reason: 'pinned by the operator' }],
  },
  backlog: {
    functions: { counts: { pending: 2 }, top: [
      { id: 1, path: 'src/a.js', name: 'doThing', loc: 120, complexity: 9, weight: 40, status: 'pending' },
      { id: 2, path: 'src/b.js', name: 'other', loc: 80, complexity: 4, weight: 20, status: 'improved' },
    ] },
    features: {
      counts: { pending: 1 },
      pending: [{ id: 1, title: 'Add coupons', area: 'backend', priority: 60, status: 'pending' }],
      all: [{ id: 1, title: 'Add coupons', area: 'backend', priority: 60, status: 'pending', description: 'x' }],
    },
  },
  // Mirrors deploy/cloudDetect.js — `files` is a LIST of paths, not a count.
  cloudReport: {
    detection: {
      clouds: ['gcp'],
      terraform: { present: true, providers: ['google'], resourceCount: 12, resourceTypes: ['google_cloud_run_service'], files: ['main.tf', 'variables.tf'] },
      gcp: { active: true, signals: ['cloudbuild.yaml'], resources: 12 },
      aws: { active: false, signals: [], resources: 0 },
    },
    terraformFindings: [{ id: 1, severity: 'high', message: 'drift in run service', resolved: 0 }],
    plans: { gcp: { strategy: 'rolling' } },
  },
  scope: {
    scope: { focus: { ux: 20, backend: 30 }, exclude: [], caps: { tests: 25 }, enforce: true },
    themes: { ux: { label: 'UX' }, backend: { label: 'Backend' } },
    share: { ux: 40, backend: 60 },
  },
  problemRuns: {
    busy: false, count: 1,
    runs: [{
      id: 12, status: 'rolled_back', filesChanged: 3, restarts: 0, startedAt: now, tasks: [],
      failure: { kind: 'implementation', code: 'behaviour', title: 'Implementation error', explanation: 'e', remedy: 'r', resumeFrom: 'implement' },
    }],
  },
  // Mirrors services/inventory.js field for field.
  services: {
    services: [{
      name: 'api', language: 'node', state: 'implemented', files: 4, entry: 'src/index.js',
      hasTests: true, hasDockerfile: false, hasDeps: true, dependsOn: [], findings: [], bySeverity: {}, health: 80,
    }],
    totals: { services: 1, findings: 0, critical: 0, high: 0 },
    health: 80, scannedAt: now,
  },
  runtime: {
    target: 'main', state: 'running', services: [], autoHeal: false, docker: { installed: true, running: true, bin: 'docker' }, healAttempts: 0, lastError: null,
    logs: [{ ts: now - 2000, line: 'server listening on 3000', level: 'info' }, { ts: now, line: 'ready', level: 'info' }],
    composeFiles: [{ rel: 'docker-compose.yml' }], composeFile: 'docker-compose.yml',
  },
  compliance: { lastRun: { score: 74, at: now }, findings: [{ id: 1, severity: 'high', rule: 'no-eval', file: 'a.js', message: 'avoid eval' }], byLanguage: [{ language: 'javascript', violations: 3, severe: 1 }] },
  bestPractices: { list: [{ id: 1, language: 'javascript', category: 'security', title: 'No eval', rule: 'Never eval', severity: 'high', rationale: 'injection' }], byLanguage: [{ language: 'javascript', count: 1 }] },
  summaryCommits: {
    commits: [{ id: 'abc1234', sha: 'abc1234', title: '[ai-iter#3] Improve x', at: now, filesChanged: 2, additions: 40, deletions: 10, improvements: 1, features: 0, score: 84 }],
    totals: { commits: 1, files: 2, additions: 40, deletions: 10, improvements: 1, features: 0, avgScore: 84 },
  },
  filesStatus: { branch: 'main', workBranch: 'agents/auto-improve', workAhead: 2, modified: [{ code: 'M', path: 'src/a.js' }] },
  changelog: { markdown: '# Notes\n- a change' },
  health: { ok: true, ollama: { ok: true, model: 'qwen3.6' }, repo: { root: '/r', branch: 'main', head: 'abc1234', dirty: false }, baseline: { baseBranch: 'main', trackedFiles: 10, aligned: true }, control: {}, isolation: { isolated: false, detail: 'no runtime' } },
  models: {
    detected: { detectedAt: now, providers: { ollama: { ok: true, host: 'http://127.0.0.1:11434' }, openaiCompat: null }, activeProvider: 'ollama', models: [{ id: 'qwen3.6', provider: 'ollama' }], chatModels: [{ id: 'qwen3.6', provider: 'ollama' }], embedModels: [] },
    config: { default: '', chat: '', embed: '', roles: { implement: '', review: '', security: '', plan: '', research: '' } },
    effective: {
      default: { model: 'qwen3.6', from: 'default' }, chat: { model: 'qwen3.6', from: 'default' }, embed: { model: 'nomic-embed-text', from: 'default' },
      roles: { implement: { model: 'qwen3.6', from: 'default' }, review: { model: 'qwen3.6', from: 'default' }, security: { model: 'qwen3.6', from: 'default' }, plan: { model: 'qwen3.6', from: 'default' }, research: { model: 'qwen3.6', from: 'default' } },
      provider: 'ollama',
    },
  },
  crossProject: { projects: [{ id: 'default', name: 'Shop', stack: ['node'], patterns: 2 }], pairs: [] },
  dependencies: { running: false, scan: { projects: [{ dir: '.', vulnerabilities: { critical: 0, high: 1, moderate: 2, low: 0, info: 0, total: 3 }, advisories: [] }], totals: { critical: 0, high: 1, moderate: 2, low: 0, info: 0, total: 3 }, scannedAt: now } },

  // Mirrors core/decisionNetwork.js `networkSnapshot()`.
  decisions: {
    agents: [{ agent: 'implementer', attempts: 8, landed: 6, failed: 2, landRate: 0.75 }],
    areas: ['backend', 'frontend'],
    cells: [{ agent: 'implementer', area: 'backend', attempts: 5, landed: 4, failed: 1, landRate: 0.8 }],
    strong: [{ agent: 'implementer', area: 'backend', attempts: 5, landed: 4, failed: 1, landRate: 0.8 }],
    weak: [],
  },

  // Mirrors context/contextManager.js `onboardingStatus()` — `documents` is an OBJECT of stats, and
  // the view keeps its own `docs` list, so both have to be right or the page throws on `.map`.
  context: {
    profile: { summary: 'A rental marketplace', stack: ['node'], domains: ['booking'], updatedAt: now },
    questions: [{ id: 1, question: 'What is the deploy target?', answer: null, auto: 0, status: 'open' }],
    documents: { total: 3, byType: { readme: 1, doc: 2 }, stale: 0, failed: 0, chars: 1024 },
    codeStats: {
    total: 100,
    byLanguage: [{ name: 'javascript', files: 40, lines: 5000, pct: 100 }],
    files: 40, lines: 5000,
  },
    pending: 1,
    findings: [{ id: 1, severity: 'medium', title: 'No README', detail: 'add one', status: 'open' }],
  },
  // Returns a bare array — see `mockApi`. Mirrors contextDb.rowToDoc(): the identity is `id`, the
  // path is `relPath` and the size the view prints is `chars`. Under {path, bytes, kind} the row
  // keyed itself off an absent `id` and printed `NaNk`.
  contextDocuments: [{ id: 1, relPath: 'README.md', type: 'markdown', title: 'Readme', size: 500, chars: 500, stale: false, error: null, indexedAt: now }],
  contextSituation: { snapshot: { activeIteration: null, runningTasks: [], recentlyLanded: [], backlog: { functions: 2, features: 1 }, contextFindings: 1, contextReady: true }, areas: [] },

  // Mirrors iteration/digest.js `buildDigest()`.
  digest: {
    generatedAt: now,
    window: { hours: 24, since: now - 86400000 },
    counts: { total: 5, committed: 3, blocked: 1, empty: 0, interrupted: 1, errored: 0 },
    landRate: 0.6,
    totals: { files: 9, additions: 200, deletions: 80 },
    avgScore: 82,
    highlights: [{ id: 3, title: 'Improve x', score: 84, filesChanged: 2 }],
    health: { score: 72, delta: 1 },
    dependencies: { advisories: 0, outdated: 2, totals: { critical: 0, high: 1, moderate: 2, low: 0, total: 3 } },
    gate: { vetoes: 1, findings: 2 },
    headline: 'Three changes landed today.',
  },

  // Mirrors iteration/healthIndex.js `healthReport()`.
  // The Health view calls api.healthIndex() — the full report — not the server-status /api/health
  // the top bar reads. Two different endpoints, two different shapes.
  healthIndex: {
    score: 72,
    components: { structure: 70, complexity: 65, testRatio: 80, sizeSpread: 75 },
    facts: { sourceFiles: 40, testFiles: 15, totalLines: 5000, godFiles: 2, avgComplexity: 12, biggest: [{ file: 'src/a.js', lines: 800 }] },
    trend: [{ ts: now - 86400000, score: 71 }, { ts: now, score: 72 }],
    delta: 1,
  },

  // Mirrors deploy/dora.js `doraMetrics()` — both sides are always present, even when null inside.
  dora: {
    windowDays: 30, deployments: 2, watching: 0, unobserved: 1, caveat: 'Too thin to conclude from.',
    isl: { deployments: 1, commits: 2, deploymentsPerWeek: 0.2, leadTimeMedianHours: 3, observedDeployments: 1, failedDeployments: 0, changeFailureRate: 0, mttrMedianHours: null, unresolvedFailures: 0 },
    human: { deployments: 1, commits: 1, deploymentsPerWeek: 0.2, leadTimeMedianHours: 5, observedDeployments: 1, failedDeployments: 0, changeFailureRate: 0, mttrMedianHours: null, unresolvedFailures: 0 },
    comparison: { changeFailureRateDelta: 0, islIsSafer: true },
    bakeWindowMinutes: 30, autoRevert: false,
    recent: [{ id: 1, ts: now, to: 'abc1234', branch: 'main', commits: 2, islCommits: 1, humanCommits: 1, agents: ['implementer'], bakeStatus: 'clean', bakeUntil: now, breachReason: null, revertedSha: null, resolvedAt: null, evidence: { sources: ['errors'] } }],
  },
  autoPromote: { enabled: false, ahead: 2, promotable: 1, upTo: 'abc1234', upToShort: 'abc1234', blockedBy: null, autonomy: { mode: 'normal', health: 72 }, commits: [{ sha: 'abc1234', shortSha: 'abc1234', title: '[ai-iter#3] Improve x', ok: true, reason: 'approved' }] },

  coverage: { scanned: 40, totalCritical: 8, coveredCritical: 5, criticalCoverage: 62, gaps: [{ file: 'src/a.js', pct: 30, critical: true, lines: 200 }] },
  measuredCoverage: { running: false, stale: false, last: { measuredAt: now, commit: 'abc1234', suiteGreen: true, totals: { linePct: 62 } } },
  impact: { scanned: 40, top: [{ file: 'src/a.js', score: 72, action: 'add tests', dependents: 12, tested: false, routes: 2, sensitive: false, lines: 200, reasons: ['12 importers', 'no tests'] }] },
  refactorPlan: { steps: [], recipe: null },
  bisectResult: { running: false, result: null },
  regressionCommits: { commits: [{ sha: 'abc1234', title: 'a change', at: now }] },
  reliability: {
    errors24h: 3,
    // Mirrors reliabilityDb.errorClusters() — `agents` is a LIST split from GROUP_CONCAT, and
    // the timestamps are lastTs/firstTs, not lastAt.
    clusters: [{ signature: 'typeerror #', category: 'error', count: 3, lastTs: now, firstTs: now - 3600000, agents: ['implementer'], sample: 'TypeError: x is undefined' }],
    // Mirrors reliabilityDb.errorsByAgent(), which names the column `agent` — NOT `agentId`, the
    // field the unrelated metrics.byAgent uses. Under `agentId` the pill keyed and labelled itself
    // off an absent field.
    byAgent: [{ agent: 'implementer', count: 2, lastTs: now }],
    anomalies: [],
    recentErrors: [{ id: 1, ts: now, source: 'runtime', severity: 'error', message: 'TypeError: x', signature: 'typeerror #' }],
    signals: [{ id: 1, title: 'Retry storms', status: 'open', severity: 'high', applyTo: 'none', detail: 'd', evidence: 'e' }],
  },
  structural: { scanned: 40, candidates: [{ file: 'src/big.js', lines: 800, complexity: 40, recipe: 'split-god-file', why: 'god file' }] },
  // The iteration detail: `status` is read with `.replace`, so it must be a string, and `phases`
  // and `tasks` are mapped.
  iteration: {
    id: 3, status: 'committed', trigger: 'loop', startedAt: now, finishedAt: now,
    filesChanged: 2, additions: 40, deletions: 10, commitSha: 'abc1234', branch: 'agents/auto-improve',
    scores: { review: 88, security: 90, regression: 80, test: 85, workbench: 78, total: 84 },
    plan: { title: 'Improve x', theme: 'reliability', tasks: [] },
    phases: [{ id: 1, phase: 'implement', status: 'ok', score: 90, summary: 'done', startedAt: now, finishedAt: now }],
    tasks: [{ id: 1, kind: 'improvement', title: 'Tighten x', status: 'done', agent: 'implementer', filesChanged: ['src/a.js'], summary: 's' }],
    failure: null, resumable: false, restarts: 0, isolation: null,
  },
  flaky: { events: [], stats: { total: 0, week: 0, topOffenders: [] }, retries: 1, scan: null, running: false },
  memory: { list: [{ id: 1, scope: 'global', kind: 'lesson', title: 'A lesson', content: 'body', source: 'engine', uses: 0, pinned: false, createdAt: now, updatedAt: now }], stats: { total: 1, byScope: { global: 1 }, byKind: { lesson: 1 } }, impact: [] },
};

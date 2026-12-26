import { vi } from 'vitest';
import { API_SHAPES } from './shapes.js';

export { API_SHAPES };

/**
 * ONE SET OF TEST FIXTURES FOR EVERY VIEW-LEVEL TEST.
 *
 * The smoke test and the accessibility audit both need a mocked API and a realistic prop bag, and
 * they briefly had their own copies. Two copies of a response shape drift, and when they drift the
 * *test* fails for a reason that has nothing to do with the code — which teaches whoever is on call
 * to loosen the assertion rather than fix the page. So there is one copy, here.
 *
 * Every shape mirrors what the server actually sends: they live in `shapes.js`, and
 * `test/dashboardContract.test.js` asks a real server and compares. That is not pedantry: a stub missing a
 * field the view is entitled to assume crashes the render, and a crashed render audits nothing while
 * looking like a pass. Three separate rounds of this were needed before the audit found anything
 * real — `services/inventory.js`, `deploy/cloudDetect.js` and `files.js` each had a field the first
 * guess got wrong.
 */

const now = Date.now();

/** Fields common enough that most endpoints carry some of them. */
const GENERIC = {
  ok: true, items: [], list: [], findings: [], commits: [], runs: [],
  totals: { count: 2 }, health: 72, stats: { files: 10 }, effective: {}, snapshot: {},
};

/**
 * A mocked `api` module: every method resolves to its shape, or a generic one.
 *
 * An ARRAY shape is returned as-is. Spreading the generic object over one would quietly turn a list
 * into an object, and the view's `.map` would fail on a fixture that looked perfectly reasonable.
 */
export const mockApi = () => new Proxy({}, {
  get: (_t, name) => {
    const shape = API_SHAPES[name];
    return vi.fn().mockResolvedValue(Array.isArray(shape) ? shape : { ...GENERIC, ...(shape || {}) });
  },
});

/** An `api` where everything fails — for asserting the operator is told, not shown a blank page. */
export const failingApi = (message = 'backend unreachable') => new Proxy({}, {
  get: () => vi.fn().mockRejectedValue(new Error(message)),
});

/**
 * Props for the views that receive their data from the store rather than fetching it. Populated,
 * not empty: a view handed nothing renders nothing, and auditing nothing proves nothing.
 */
export const VIEW_PROPS = {
  toast: vi.fn(),
  user: { id: 1, email: 'op@example.com', role: 'admin' },
  actions: new Proxy({}, { get: () => vi.fn() }),
  onNavigate: vi.fn(),
  onOpenProposal: vi.fn(),
  onOpen: vi.fn(),
  onSwitch: vi.fn(),
  onConfigSaved: vi.fn(),
  openInEditor: vi.fn(),
  toggleTheme: vi.fn(),
  theme: 'dark',
  selectedId: null,
  activeId: 'default',
  // `byLanguage` is a LIST where the views filter it — not the keyed object the context response
  // uses. Same field name, two shapes, and only one of them has `.filter`.
  //
  // Mirrors codeScan.scanCodebase(): each entry is keyed by `key` (the language id, e.g. the value
  // compliance findings join on) and LABELLED by `lang`. A fixture carrying `name` instead left both
  // undefined, so the views rendered blank pills under `key={undefined}` — an unkeyed-list warning,
  // and an a11y audit reading empty elements.
  codeStats: {
    totalFiles: 40, totalLines: 5000, languages: 1,
    byLanguage: [{ key: 'javascript', lang: 'JavaScript', accent: 'amber', family: 'script', files: 40, lines: 5000, pct: 100, pctAll: 100 }],
  },

  agents: [{
    id: 'implementer', name: 'Implementer', status: 'idle', role: 'implementer', enabled: 1, runs: 3,
    emoji: 'wrench', description: 'writes the change', model: 'qwen3.6',
    scope: { include: ['src/**'], exclude: [] },
  }],
  // `byAgent` is read without a guard by Telemetry, so an absent array crashes the page rather than
  // rendering an empty chart. Mirrored here for the same reason every other shape is.
  metrics: {
    generatedAt: now,
    // `runs` is an object here, not a list — the generic fixture's `runs: []` used to shadow it and
    // every field read off it rendered as "undefined" on screen.
    runs: { total: 5, errors: 1, avgDurationMs: 4200, tokensIn: 100, tokensOut: 50, llmCalls: 8 },
    timeline: [{ t: now - 3600000, proposals: 1, runs: 2 }],
    byAgent: [{ agentId: 'implementer', applied: 3, rejected: 1, runs: 4, proposals: 4, tokensIn: 100, tokensOut: 50 }],
    byDay: [{ day: '2026-07-30', runs: 2, proposals: 1 }],
    totals: { proposals: 4, applied: 3, pendingReview: 1, rejected: 1 },
    byStatus: { pending: 0, applied: 3, rejected: 1 },
    verification: { passed: 3, failed: 1, skipped: 0 },
    proposalsByStatus: { pending: 0, applied: 3, rejected: 1, verified: 3, failed: 1 },
  },
  proposals: [{ id: 1, title: 'Improve x', agentId: 'implementer', status: 'pending', createdAt: now, risk: 'low' }],
  managers: { briefs: [{ name: 'Quality', summary: 'all good', severity: 'info', at: now }], messages: [] },
  events: [{ id: 1, type: 'iteration.started', ts: now, iterationId: 3 }],
  logs: [{ id: 1, ts: now, level: 'info', source: 'engine', message: 'started' }],
  runs: [{ id: 1, agentId: 'implementer', status: 'done', startedAt: now, finishedAt: now, steps: 2 }],
  thoughts: [],
  plans: {
    list: [{
      id: 1, title: 'Plan', criticality: 'medium', createdAt: now, agentId: 'implementer',
      steps: ['a'], rationale: 'r', status: 'open', pros: ['clear win'], cons: ['some risk'],
      files: ['src/a.js'], risks: 'none material', approach: 'incremental',
    }],
    byCriticality: { medium: 1 },
  },
  notifications: { list: [{ id: 1, ts: now, kind: 'iteration', severity: 'info', title: 'Done', read: 0 }], unread: 1 },
  deploy: { workBranch: 'agents/auto-improve', workSha: 'abc1234', mainSha: 'def5678', ahead: 2, canPromote: true, commits: ['abc1234 [ai-iter#3] Improve x'], blockedReason: null },
  repo: { branch: 'main', head: 'abc1234', dirty: false },
  wsStatus: 'online',
  orchestrator: {
    looping: true, running: true, current: { agentId: 'implementer', runId: 1 }, intervalSeconds: 120,
    fleet: { pending: 0, maxPending: 10, queued: [], current: { agentId: 'implementer' } },
    parallel: { maxTasks: 2, llmInFlight: 1, llmQueued: 0 }, batch: { improvements: 2, features: 1 },
    restartable: [], workBranch: 'agents/auto-improve', todayCount: 1, maxPerDay: 100, headCommit: 'abc1234',
  },
  control: { looping: false, running: false, current: null, intervalSeconds: 120, parallel: { maxTasks: 2 }, batch: {}, restartable: [] },
  iteration: {
    controller: { looping: false, running: false, restartable: [] },
    recent: [{ id: 3, status: 'committed', trigger: 'loop', startedAt: now, finishedAt: now, filesChanged: 2, scores: { total: 84 } }],
    restartable: [],
    backlog: { functions: { pending: 2 }, features: { pending: 1 } },
    kpi: { improvements_per_iter: 2, features_per_iter: 1, rollback_threshold: 60 },
  },
};

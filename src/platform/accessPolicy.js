import { ACTIVE_PROJECT_ID } from '../config.js';
import { can, roleFor } from './rbac.js';
import { refusalFor } from './keys.js';
import { audit } from './platformDb.js';
import { hasToEnrol } from './secondFactor.js';

/**
 * WHO MAY DO WHAT, FOR EVERY ROUTE, IN ONE TABLE.
 *
 * The roles existed (`rbac.js`) and three groups of routes checked them; the other hundred did not.
 * A `viewer` could stop the loop, edit files and promote to the shipping branch. Checking inside each
 * handler is how that happened — a new route is unprotected until somebody remembers — so the check
 * lives here, in front of all of them, and a mutating route nobody listed needs the highest
 * capability. A test reads the source and fails when a route has no line in this table.
 *
 * First match wins, so the specific goes before the general.
 */
const SELF = null; // any signed-in user, acting on their own things or changing nothing
const RULES = [
  // Their own account, and requests that are POST only because they carry a body.
  [/^\/api\/(auth|preferences|notifications)(\/|$)/, SELF],
  // Works only with the token given to whoever made the change, so it asks for nothing that change did not.
  [/^\/api\/undo\/[^/]+$/, SELF],
  [/^\/api\/governance\/(egress\/preview|policy\/simulate|protected\/check|evidence\/verify|eval\/compare)$/, SELF],
  // Guarded by `requireAdmin` on the route itself.
  [/^\/api\/(admin|control\/shutdown|languages)(\/|$)/, SELF],
  // Switching re-points the whole fleet. The handler also asks for this in the project being OPENED.
  [/^\/api\/projects\/active$/, 'loop.run'],
  [/^\/api\/projects(\/|$)/, SELF],

  [/^\/api\/governance\/roles(\/|$)/, 'roles.write'],
  [/^\/api\/(governance|isolation|autonomy|coverage-gate|scope-gate|mutation-check|change-budget|dependencies\/lookup)(\/|$)/, 'governance.write'],
  [/^\/api\/managers\/([^/]+\/enabled|settings)$/, 'governance.write'],

  [/^\/api\/review-queue\/[^/]+\/decide$/, 'review.decide'],
  [/^\/api\/proposals\/[^/]+\/(approve|reject|apply)$/, 'review.decide'],
  [/^\/api\/deploy\/(promote|apply-plan|autofix|park)$/, 'deploy.promote'],
  [/^\/api\/(auto-promote|regression\/revert|tree|dora\/(auto-revert|bake-window|[^/]+\/resolve))(\/|$)/, 'deploy.promote'],

  // Steering: what the fleet works on, when, and with which model.
  // What an advice does may need more than this: the route asks for that too.
  [/^\/api\/managers\/advice\/[^/]+$/, 'scope.write'],
  [/^\/api\/(scope|goal|kpi|flaky\/(retries|quarantine|release))(\/|$)/, 'scope.write'],
  [/^\/api\/(schedule|writing-language)$/, 'scope.write'],
  [/^\/api\/models\/(config|reset|adopt|assignments|routing)(\/|$)/, 'scope.write'],
  [/^\/api\/looks\/pages$/, 'scope.write'],
  [/^\/api\/agents\/plugins(\/|$)/, 'scope.write'],
  [/^\/api\/(control\/config|agents(\/[^/]+(\/prompts\/.*)?)?)$/, 'scope.write'],

  [/^\/api\/(backlog|structural|coverage\/seed|frontend-audit|cross-project|memory|bestpractices)(\/|$)/, 'backlog.write'],
  [/^\/api\/(context|compliance)\/findings\//, 'backlog.write'],
  [/^\/api\/context\/glossary(\/|$)/, 'backlog.write'],

  // Running things: the loop, the agents, the checks, the app.
  [/^\/api\/(control|iterations|agents|runs|repair|runtime|research|reliability|services|chat|files|schedule|models|proposals|context|compliance|knowledge|health-index|summary|dora|coverage|dependencies|flaky|regression|deploy)(\/|$)/, 'loop.run'],
];

/**
 * Reads that show the RECORD — states, scores, decisions, policies — and no source code. Everything
 * else needs `code.read`, so a new endpoint that returns a diff is closed to an auditor from the day
 * it is written, not from the day somebody notices.
 */
const RECORD_READS = new RegExp('^/api/(' + [
  'auth(/.*)?', 'admin(/.*)?', 'preferences', 'notifications(/devices)?', 'projects(/.*)?', 'dashboard-config', 'health', 'state', 'control(/.*)?',
  'governance(/(?!injections).*)?', 'autonomy', 'coverage-gate', 'scope-gate', 'change-budget', 'auto-promote', 'review-queue', 'inbox',
  'agents', 'languages(/.*)?', 'calibration', 'writing-language', 'managers(/.*)?', 'models(/.*)?', 'toolchain', 'schedule', 'scope', 'goal', 'kpi', 'metrics(/prometheus)?', 'openapi\\.json', 'impact', 'project-map', 'dependency-graph', 'decisions',
  'iterations', 'runs(/problems)?', 'plans', 'proposals', 'backlog(/.*)?', 'summary/commits', 'digest', 'changelog', 'report',
  'compliance', 'bestpractices', 'dependencies(/remediate)?', 'coverage(/measured)?', 'flaky', 'health-index', 'reliability', 'regression/.*',
  'deploy(/cloud)?', 'dora', 'services', 'events', 'search',
].join('|') + ')$');

/** The folders of the whole machine, not of a project. The route also asks for an administrator. */
const MACHINE_READS = /^\/api\/projects\/browse$/;

const isRead = (method) => method === 'GET' || method === 'HEAD' || method === 'OPTIONS';

/**
 * The path as the ROUTER understands it. Express ignores case and a trailing slash when it matches a
 * route; a guard that compares the raw string does not, and the difference is a way in:
 * `POST /API/control/stop` used to reach its handler without a session. Every check below goes
 * through here, and the app is also told to be case-sensitive.
 */
export const normalPath = (p) => (String(p || '').toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/');
const isApi = (path) => path === '/api' || path.startsWith('/api/');

/** The capability a request needs, or null when being signed in is enough. */
export function capabilityFor(method, rawPath) {
  const path = normalPath(rawPath);
  if (isRead(method)) return MACHINE_READS.test(path) ? 'governance.write' : RECORD_READS.test(path) ? null : 'code.read';
  const rule = RULES.find(([re]) => re.test(path));
  return rule ? rule[1] : 'governance.write';
}

/** Is there an explicit rule for this mutating path? (For the test that keeps the table complete.) */
export const hasRule = (path) => RULES.some(([re]) => re.test(normalPath(path)));

/** Reachable without a session: signing in, and the liveness probe. */
const PUBLIC_API = new Set(['/api/auth/login', '/api/auth/logout', '/api/auth/me', '/api/health']);
/** The page to sign in has to be read by whoever has not signed in: the words of a language are only words. */
export const isPublicPath = (method, path) => PUBLIC_API.has(path) || (method === 'GET' && /^\/api\/languages(\/(?:[a-z]{2}|:code))?$/.test(path));
const isPublic = (req, path) => isPublicPath(req.method, path);

export function requireSession(req, res, next) {
  const path = normalPath(req.path);
  if (!isApi(path) || isPublic(req, path)) return next();
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  // An administrator requires the second factor: until it is on, the session is good only to turn it on.
  if (hasToEnrol(req.user) && !/^\/api\/(auth|preferences)(\/|$)/.test(path)) return res.status(403).json({ error: 'Set up the second factor first', mustEnrol: true });
  return next();
}

export function enforceAccess(req, res, next) {
  const path = normalPath(req.path);
  if (!isApi(path) || isPublic(req, path)) return next();
  const cap = capabilityFor(req.method, req.path);
  const refused = req.key && refusalFor(req.key, { method: req.method, path, capability: cap, projectId: ACTIVE_PROJECT_ID });
  if (refused) {
    audit('access.denied', { actor: req.user.email, target: `${req.method} ${req.path}`, detail: { key: req.key.name, needs: cap } });
    return res.status(403).json({ error: refused });
  }
  if (!cap || can(ACTIVE_PROJECT_ID, req.user, cap)) return next();
  const role = roleFor(ACTIVE_PROJECT_ID, req.user);
  audit('access.denied', { actor: req.user.email, target: `${req.method} ${req.path}`, detail: { needs: cap, role } });
  return res.status(403).json({ error: `your role in this project (${role}) does not allow this`, needs: cap, role });
}

/**
 * Did this request come from ISL's own page?
 *
 * The session cookie is `SameSite=Lax`, and to a browser every port of `localhost` is the SAME site.
 * So a page served by the application under improvement — code ISL is asked to look at precisely
 * because it is not trusted — could post to ISL with the operator's cookie and stop the loop or
 * promote a commit. A browser always sends `Origin` with such a request; a command-line client sends
 * none and carries no cookie it was not given.
 */
export function sameOrigin(headers = {}) {
  const origin = headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === headers.host || allowedOrigins().has(origin);
  } catch {
    return false; // "null": a sandboxed frame or a local file
  }
}

/**
 * What a live event may carry to this user. Events hold tool arguments and drafts — source code — so a
 * role without `code.read` is told THAT something happened and refreshes its own views; it does not
 * receive the content through a side door.
 */
/**
 * Whether a release goes ahead against the rules of the project, and who says so. Setting a rule aside weighs
 * as much as changing it, so it takes the same right; the release itself writes it in the audit record.
 */
export function overrideOf(req) {
  if (!req.body?.override) return { override: false };
  if (!can(ACTIVE_PROJECT_ID, req.user, 'governance.write')) {
    throw Object.assign(new Error('your role in this project cannot release against its rules'), { status: 403 });
  }
  return { override: true, by: req.user?.email || req.user?.id };
}

export function eventFor(user, event) {
  if (can(ACTIVE_PROJECT_ID, user, 'code.read')) return event;
  const { id, type, ts, iterationId, agentId, proposalId, status, phase } = event;
  return { id, type, ts, iterationId, agentId, proposalId, status, phase };
}

/** Extra origins, e.g. the Vite dev server when it does not rewrite the header. Comma-separated. */
const allowedOrigins = () => new Set(String(process.env.ISL_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean));

/** What is not about a project: the account, the people, the projects themselves, the models of this computer, and stopping. */
const NOT_ABOUT_A_PROJECT = /^\/api\/(?:(?:auth|admin|preferences|notifications\/devices|projects|languages)(?:\/|$)|control\/(?:shutdown|stop|cancel)$|models\/(?:detect|test|pull(?:\/cancel)?)$)/;

/** The page says which project it was showing. If another one was opened meanwhile, the click was not about this one. */
export function rejectOtherProject(req, res, next) {
  const shown = req.headers['x-isl-project'];
  if (isRead(req.method) || !shown || shown === String(ACTIVE_PROJECT_ID) || NOT_ABOUT_A_PROJECT.test(normalPath(req.path))) return next();
  return res.status(409).json({ error: 'Another project was opened meanwhile: nothing was changed. Look again at the page before you repeat it.' });
}

export function rejectForeignOrigin(req, res, next) {
  // A read has no `Origin`, but the browser says which kind of page asked. Any page can open an address with the
  // operator's session, and a folder of another computer is opened with the credentials of this one.
  const site = req.headers['sec-fetch-site'];
  if (MACHINE_READS.test(normalPath(req.path)) && /^(same|cross)-site$/.test(site)) {
    return res.status(403).json({ error: `request refused: it came from another site (${site})` });
  }
  if (isRead(req.method) || !isApi(normalPath(req.path)) || sameOrigin(req.headers)) return next();
  return res.status(403).json({ error: `request refused: it came from another site (${req.headers.origin})` });
}

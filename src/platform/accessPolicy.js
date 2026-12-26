import { ACTIVE_PROJECT_ID } from '../config.js';
import { can, roleFor } from './rbac.js';
import { audit } from './platformDb.js';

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
  [/^\/api\/governance\/(egress\/preview|policy\/simulate|protected\/check|evidence\/verify|eval\/compare)$/, SELF],
  // Guarded by `requireAdmin` on the route itself.
  [/^\/api\/(admin|control\/shutdown)(\/|$)/, SELF],
  [/^\/api\/projects\/active$/, 'loop.run'], // switching re-points the whole fleet
  [/^\/api\/projects(\/|$)/, SELF],

  [/^\/api\/governance\/roles(\/|$)/, 'roles.write'],
  [/^\/api\/(governance|autonomy|coverage-gate|scope-gate|change-budget)(\/|$)/, 'governance.write'],

  [/^\/api\/review-queue\/[^/]+\/decide$/, 'review.decide'],
  [/^\/api\/proposals\/[^/]+\/(approve|reject|apply)$/, 'review.decide'],
  [/^\/api\/deploy\/(promote|apply-plan|autofix|park)$/, 'deploy.promote'],
  [/^\/api\/(auto-promote|regression\/revert|tree|dora\/(auto-revert|bake-window|[^/]+\/resolve))(\/|$)/, 'deploy.promote'],

  // Steering: what the fleet works on, when, and with which model.
  [/^\/api\/(scope|goal|kpi|flaky\/retries)(\/|$)/, 'scope.write'],
  [/^\/api\/schedule$/, 'scope.write'],
  [/^\/api\/models\/(config|reset|adopt|assignments|routing)(\/|$)/, 'scope.write'],
  [/^\/api\/(control\/config|iteration\/loop\/settings|orchestrator\/settings|agents\/[^/]+)$/, 'scope.write'],

  [/^\/api\/(backlog|structural|coverage\/seed|frontend-audit|cross-project|memory|bestpractices)(\/|$)/, 'backlog.write'],
  [/^\/api\/(context|compliance)\/findings\//, 'backlog.write'],

  // Running things: the loop, the agents, the checks, the app.
  [/^\/api\/(control|iteration|iterations|orchestrator|agents|runs|repair|runtime|research|reliability|chat|files|schedule|models|proposals|context|compliance|knowledge|health-index|summary|dora|coverage|dependencies|flaky|regression|deploy)(\/|$)/, 'loop.run'],
];

/** Reads that return source code or a diff: not for a role that sees the record but never the code. */
const CODE_READS = /^\/api\/(files|knowledge|similar-changes|refactor|blast-radius|deploy\/recovery-patch|contract\/diff|iterations\/[^/]+|proposals\/[^/]+|summary\/commits\/[^/]+)(\/|$)/;

const isRead = (method) => method === 'GET' || method === 'HEAD' || method === 'OPTIONS';

/** The capability a request needs, or null when being signed in is enough. */
export function capabilityFor(method, path) {
  if (isRead(method)) return CODE_READS.test(path) ? 'code.read' : null;
  const rule = RULES.find(([re]) => re.test(path));
  return rule ? rule[1] : 'governance.write';
}

/** Is there an explicit rule for this mutating path? (For the test that keeps the table complete.) */
export const hasRule = (path) => RULES.some(([re]) => re.test(path));

export function enforceAccess(req, res, next) {
  if (!req.path.startsWith('/api/') || !req.user) return next();
  const cap = capabilityFor(req.method, req.path);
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

/** Extra origins, e.g. the Vite dev server when it does not rewrite the header. Comma-separated. */
const allowedOrigins = () => new Set(String(process.env.ISL_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean));

export function rejectForeignOrigin(req, res, next) {
  if (isRead(req.method) || !req.path.startsWith('/api/') || sameOrigin(req.headers)) return next();
  return res.status(403).json({ error: `request refused: it came from another site (${req.headers.origin})` });
}

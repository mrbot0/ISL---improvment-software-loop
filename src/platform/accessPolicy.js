import { ACTIVE_PROJECT_ID } from '../config.js';
import { accessOf, can } from './rbac.js';
import { refusalFor } from './keys.js';
import { audit } from './platformDb.js';
import { hasToEnrol } from './secondFactor.js';
import { provedLately } from './users.js';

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
  // Which panels stand beside which: what is in them is asked for apart, with the rights of whoever looks.
  [/^\/api\/(boards|team-views)(\/|$)/, SELF],
  // Asking for a role is for who has not got it, and who answers is asked for the right to give that one.
  [/^\/api\/access-requests(\/|$)/, SELF],
  // A page that broke says so whoever was looking at it.
  [/^\/api\/browser-reports$/, SELF],
  // Whoever sees the project can say something about it, and put off what waits for them.
  [/^\/api\/(comments(\/[^/]+)?|inbox\/later)$/, 'project.read'],
  [/^\/api\/inbox\/give$/, 'project.read'], // the route asks for more, by what is given
  // Works only with the token given to whoever made the change, so it asks for nothing that change did not.
  [/^\/api\/undo\/[^/]+$/, SELF],
  [/^\/api\/governance\/(egress\/preview|policy\/simulate|protected\/check|evidence\/verify|attestations\/verify|eval\/compare)$/, 'project.read'],
  // About ISL and not about a project: guarded on the route itself, by `requireAdmin` or `requireRight`.
  [/^\/api\/(admin|control\/shutdown|languages|look|company-notices)(\/|$)/, SELF],
  // Switching re-points the whole fleet. The handler also asks for this in the project being OPENED.
  [/^\/api\/projects\/active$/, 'loop.run'],
  [/^\/api\/projects(\/|$)/, SELF],

  [/^\/api\/governance\/roles(\/|$)/, 'roles.write'],
  [/^\/api\/governance\/(webhooks\/(mail|inside)|signing\/(key|commits))$/, SELF], // of ISL: the route asks for the right to change its settings
  [/^\/api\/governance\/(webhooks|deliveries|trackers)(\/|$)/, 'connections.write'],
  [/^\/api\/governance\/cost(\/|$)/, 'budget.write'],
  // What is in the file may need more than this: the route asks for that too, part by part.
  [/^\/api\/governance\/settings-file$/, 'governance.write'],
  [/^\/api\/(governance|isolation|autonomy|coverage-gate|scope-gate|copied-code|mutation-check|change-budget|dependencies\/lookup)(\/|$)/, 'governance.write'],
  [/^\/api\/managers\/([^/]+\/enabled|settings)$/, 'governance.write'],

  [/^\/api\/review-queue\/[^/]+\/(decide|assign)$/, 'review.decide'],
  [/^\/api\/review-queue\/duty$/, 'governance.write'],
  [/^\/api\/proposals\/[^/]+\/(approve|reject|apply)$/, 'review.decide'],
  [/^\/api\/(regression\/revert|deploy\/park|tree|dora\/(auto-revert|bake-window|[^/]+\/resolve))(\/|$)/, 'deploy.revert'],
  [/^\/api\/(deploy\/(promote|apply-plan|autofix|change-request|request\/(merge|mode))|auto-promote|dora\/[^/]+\/undo)(\/|$)/, 'deploy.promote'],

  // Steering: who does the work, with which model, on what and when.
  [/^\/api\/agents\/[^/]+\/run$/, 'agents.run'],
  [/^\/api\/agents(\/|$)/, 'agents.write'],
  [/^\/api\/(skills|handbook)(\/|$)/, 'agents.write'], // what is in a skill is told to an agent, like its instructions
  [/^\/api\/models(\/|$)/, 'models.write'],
  // What an advice does may need more than this: the route asks for that too.
  [/^\/api\/managers\/advice\/[^/]+$/, 'scope.write'],
  [/^\/api\/schedule\/run-now$/, 'loop.run'],
  [/^\/api\/(flaky\/scan|attacks\/run|previews(\/[^/]+)?)$/, 'loop.run'],
  [/^\/api\/attacks\/mode$/, 'governance.write'],
  [/^\/api\/attacks\/work$/, 'backlog.write'],
  [/^\/api\/(scope|goal|kpi|schedule|writing-language|flaky|looks|control\/config)(\/|$)/, 'scope.write'],

  [/^\/api\/(context\/findings|compliance\/findings)\//, 'backlog.write'],
  [/^\/api\/(backlog|structural|debt|coverage\/seed|frontend-audit|cross-project)(\/|$)/, 'backlog.write'],
  // What ISL knows about the project: its words, its lessons, its rules.
  [/^\/api\/(context|memory|bestpractices|knowledge)(\/|$)/, 'context.write'],

  // Running things: the web, the application, the assistant, the files, and the loop with its checks.
  [/^\/api\/research\/notes\/[^/]+\/backlog$/, 'backlog.write'],
  [/^\/api\/research(\/|$)/, 'research.run'],
  [/^\/api\/(runtime|services|repair)(\/|$)/, 'services.run'],
  [/^\/api\/chat(\/|$)/, 'chat.use'],
  [/^\/api\/files(\/|$)/, 'files.write'],
  [/^\/api\/(control|iterations|runs|reliability|proposals|compliance|health-index|summary|dora|coverage|dependencies|regression|deploy)(\/|$)/, 'loop.run'],
];

/** Reads about the person and about ISL, not about a project. */
const ABOUT_ISL = new RegExp('^/api/(' + ['auth(/.*)?', 'admin(/.*)?', 'preferences', 'boards', 'team-views', 'access-requests', 'history', 'notifications/devices', 'projects(/(?!active$).*)?', 'dashboard-config', 'health', 'languages(/.*)?', 'look(/(logo|logo-dark|sign-in))?', 'company-notices(/all)?', 'openapi\\.json', 'editor/vscode\\.vsix', 'vault'].join('|') + ')$');
const THE_RECORD = /^\/api\/governance\/(audit(\/.*)?|egress\/ledger)$/;
const THE_EVIDENCE = /^\/api\/governance\/(evidence|attestations|signing|controls)(\/.*)?$/;
/**
 * Reads that show states, scores, decisions and policies, and no source code. Everything else needs `code.read`, so a
 * new endpoint that returns a diff is closed to an auditor from the day it is written, not from the day somebody notices.
 */
const RECORD_READS = new RegExp('^/api/(' + [
  'projects/active', 'notifications', 'state', 'control(/.*)?',
  'governance(/(?!injections).*)?', 'autonomy', 'coverage-gate', 'scope-gate', 'copied-code', 'change-budget', 'mutation-check', 'attacks', 'auto-promote', 'review-queue', 'inbox(/people)?', 'comments(/counts)?',
  'agents', 'calibration', 'handbook(/.*)?', 'writing-language', 'managers(/.*)?', 'models(/.*)?', 'toolchain', 'schedule', 'scope', 'goal', 'kpi', 'metrics(/prometheus)?', 'impact', 'project-map', 'dependency-graph', 'decisions',
  'iterations(/\\d+)?', 'similar-changes', 'runs(/problems)?', 'plans', 'proposals', 'backlog(/.*)?', 'summary/commits', 'digest', 'changelog', 'report',
  'compliance', 'bestpractices', 'dependencies(/remediate)?', 'coverage(/measured)?', 'structural', 'debt', 'flaky', 'health-index', 'timeline', 'reliability', 'regression/.*',
  'deploy(/(cloud|unlanded|request))?', 'dora', 'services', 'events', 'search',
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

/** The capability a request needs in the open project, or null when it is not about one. */
export function capabilityFor(method, rawPath) {
  const path = normalPath(rawPath);
  if (isRead(method)) {
    if (ABOUT_ISL.test(path)) return null; // the folders of the machine included: the route asks for the right to manage projects
    if (THE_RECORD.test(path)) return 'audit.read';
    if (THE_EVIDENCE.test(path)) return 'evidence.read';
    return RECORD_READS.test(path) ? 'project.read' : 'code.read';
  }
  const rule = RULES.find(([re]) => re.test(path));
  return rule ? rule[1] : 'governance.write';
}

/** Is there an explicit rule for this mutating path? (For the test that keeps the table complete.) */
export const hasRule = (path) => RULES.some(([re]) => re.test(normalPath(path)));

/** Reachable without a session: signing in, and the liveness probe. */
const PUBLIC_API = new Set(['/api/auth/login', '/api/auth/logout', '/api/auth/me', '/api/auth/options', '/api/auth/sso/start', '/api/auth/sso/callback', '/api/auth/sso/code', '/api/auth/editor/token', '/api/health', '/api/ready']);
/** The page to sign in has to be read by whoever has not signed in: the words of a language are only words, and the look of the company is there to be seen. */
export const isPublicPath = (method, path) => PUBLIC_API.has(path) || (method === 'GET' && /^\/api\/(?:languages(\/(?:[a-z]{2}|:code))?|look(?:\/(?:logo|logo-dark|sign-in))?)$/.test(path));
const isPublic = (req, path) => isPublicPath(req.method, path);

/** Signed in, and still nothing else is open to them: what the page has to have them do first, or null. */
export const heldBack = (user) => (hasToEnrol(user) ? 'mustEnrol' : user?.passwordOld ? 'mustChangePassword' : null);
const FIRST = { mustEnrol: 'Set up the second factor first', mustChangePassword: 'Your password is too old: choose a new one first' };

export function requireSession(req, res, next) {
  const path = normalPath(req.path);
  if (!isApi(path) || isPublic(req, path)) return next();
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  // Until it is done, the session is good only to do it.
  const first = req.key ? null : heldBack(req.user);
  if (first && !/^\/api\/(auth|preferences)(\/|$)/.test(path)) return res.status(403).json({ error: FIRST[first], [first]: true });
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
  const { role, roleName } = accessOf(ACTIVE_PROJECT_ID, req.user);
  audit('access.denied', { actor: req.user.email, target: `${req.method} ${req.path}`, detail: { needs: cap, role } });
  return res.status(403).json({ error: role ? `your role in this project (${roleName}) does not allow this` : CLOSED_TO_YOU, needs: cap, role });
}
const CLOSED_TO_YOU = 'this project is open only to who was given a role in it';

/**
 * WHAT A PAGE LEFT OPEN MUST NOT BE ABLE TO DO.
 *
 * A session that has been open for a week says that somebody signed in a week ago, not that the person at the keyboard
 * now is them. Who may do what, the way back to an old copy of the data, and taking copies away ask for the password
 * again when it was last typed more than a quarter of an hour ago. So does connecting an editor, which stays connected.
 */
const WEIGHTY = [/^\/api\/admin\/(users|roles|groups|security|sso|scim|project-folders|company-rules|approved-models|limits|forwarding)(\/|$)/, /^\/api\/governance\/(roles|signing)(\/|$)/, /^\/api\/projects\/[^/]+\/closed$/, /^\/api\/auth\/editor$/, /^\/api\/admin\/backups\/(?!settings$)[^/]+(\/restore)?$/, /^\/api\/access-requests\/[^/]+\/answer$/];
export const asksForPassword = (method, path) => !isRead(method) && WEIGHTY.some((re) => re.test(normalPath(path)));

export function requireFreshPassword(req, res, next) {
  if (!req.user || !asksForPassword(req.method, req.path) || provedLately(req.sessionToken)) return next();
  return res.status(403).json({ error: 'Type your password again to do this.', needsPassword: true });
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
 * Whether a release goes ahead against the rules of the project, and who says so. Setting a rule aside weighs
 * as much as changing it, so it takes the same right; the release itself writes it in the audit record.
 */
export function overrideOf(req) {
  const by = req.user?.email || req.user?.id;
  if (!req.body?.override) return { override: false, by };
  if (!can(ACTIVE_PROJECT_ID, req.user, 'governance.write')) {
    throw Object.assign(new Error('your role in this project cannot release against its rules'), { status: 403 });
  }
  return { override: true, by };
}

/**
 * What a live event may carry to this user. Events hold tool arguments and drafts — source code — so a
 * role without `code.read` is told THAT something happened and refreshes its own views; it does not
 * receive the content through a side door.
 */
export function eventFor(user, event) {
  if (event.forUser && event.forUser !== user?.id) return null; // a notice for one person
  if (can(ACTIVE_PROJECT_ID, user, 'code.read')) return event;
  // The list of the projects is on every page. Nothing else of a closed project leaves it, not even that it happened.
  if (!can(ACTIVE_PROJECT_ID, user, 'project.read') && !/^(project|team|campaign)\.changed$/.test(event.type)) return null;
  const { id, type, ts, iterationId, agentId, proposalId, status, phase } = event;
  return { id, type, ts, iterationId, agentId, proposalId, status, phase };
}

/** Extra origins, e.g. the Vite dev server when it does not rewrite the header. Comma-separated. */
const allowedOrigins = () => new Set(String(process.env.ISL_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean));

/** What is not about a project: the account, the people, the projects themselves, the models of this computer, and stopping. */
const NOT_ABOUT_A_PROJECT = /^\/api\/(?:(?:auth|admin|browser-reports|preferences|boards|team-views|notifications\/devices|projects|languages|look|company-notices)(?:\/|$)|control\/(?:shutdown|stop|cancel)$|models\/(?:detect|test|pull(?:\/cancel)?)$)/;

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

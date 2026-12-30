import { ACTIVE_PROJECT_ID } from '../config.js';
import { companyRules } from '../core/companyRules.js';
import { getBudget } from '../core/costMeter.js';
import { egressPolicy } from '../core/egress.js';
import { approvedModels } from '../core/modelCatalogue.js';
import { choicesFor, managerOf } from '../core/modelAssignments.js';
import { agentAsSaved, settingsNow } from '../core/settingsFile.js';
import { getSetting, listAgents } from '../db.js';
import { isolationRequired, verificationImage } from '../sandbox/container.js';
import { normalPath } from './accessPolicy.js';
import { called } from './comments.js';
import { pdb } from './platformDb.js';
import { listProjects } from './projects.js';
import { can } from './rbac.js';
import { hasRight } from './rights.js';
import { getUser } from './users.js';

/**
 * WHAT WAS CHANGED IN THE AGENTS, IN THE RULES AND IN THE PROJECTS: BEFORE AND AFTER.
 *
 * The record (`audit`) says that somebody changed the checks. It does not say that the least score went from 70 to 40,
 * and that is the question of whoever finds bad work in the code a month later.
 *
 * Each page that saves something has its own route, and a route that has to remember to write down what it did forgets
 * it one day. So it is done here once, around all of them: what is in use is read before the request and after the
 * answer, and what is not the same is kept. A request that failed changed nothing, and leaves nothing.
 *
 * What is changed without a request (a manager that picks another model, a trial that ends by itself) is written where it
 * happens and is not here: this is about people.
 */
pdb.exec(`
CREATE TABLE IF NOT EXISTS change_history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ts         INTEGER NOT NULL,
  project_id TEXT,                       -- NULL: of the whole company
  about      TEXT NOT NULL,              -- agent:security | rules:checks | project:shop
  user_id    TEXT,
  user_email TEXT NOT NULL,
  what       TEXT NOT NULL,              -- added | removed | changed
  changes    TEXT NOT NULL DEFAULT '[]'  -- [{ what, from, to }]
);
CREATE INDEX IF NOT EXISTS idx_change_history ON change_history(project_id, about, id);
`);

const LONGEST = 20_000; // of one value: the instructions of an agent, whole
const MOST_CHANGES = 60; // in one time
const MOST_ROWS = 20_000;
export const COMPANY = 'company';

/* -------------------------------- what is read ------------------------------- */

const agents = () => { const choices = choicesFor(); return new Map(listAgents().map((a) => [`agent:${a.id}`, { ...agentAsSaved(a), manager: managerOf(a.id) ?? null, model: choices.of(a.id) }])); };
const rules = () => {
  const now = settingsNow({ but: ['agents'] });
  const { setAt, ...goal } = getSetting('projectGoal', null) ?? {};
  // What the file of the settings leaves out because it belongs to this computer or to this project alone.
  const more = { models: { ...now.models, ...choicesFor().all }, budget: getBudget(), containers: { required: isolationRequired(), image: verificationImage() }, goal };
  return new Map(Object.entries({ ...now, ...more }).map(([part, v]) => [`rules:${part}`, v]));
};
const company = () => {
  const { version, updatedAt, updatedBy, ...said } = companyRules();
  // Of the words to hide only how many: whoever reads this is not always who may know the customers.
  const { alsoHide, ...leaves } = egressPolicy();
  return new Map([[`rules:${COMPANY}`, { ...said, models: approvedModels(), whatLeaves: { ...leaves, alsoHide: alsoHide.length } }]]);
};
const projects = () => new Map(listProjects({ includeArchived: true }).map(({ id, name, description, codePath, baseBranch, color, archived, closed }) => [`project:${id}`, { name, description, folder: codePath, baseBranch, color, archived, closed }]));

/** Which requests can change what. Too wide costs a reading; too narrow loses a change, and a test tries each page. */
const WATCHED = [
  [/^\/api\/(agents(?!\/[^/]+\/run$)|models\/assignments)(\/|$)/, [agents, rules]],
  [/^\/api\/(governance\/(gates|protected|policy|cost\/budget)|isolation|autonomy|coverage-gate|scope-gate|copied-code|mutation-check|change-budget|attacks\/mode|flaky|auto-promote|dora|control\/config|schedule|scope|goal|managers|models\/routing|handbook|writing-language)(\/|$)/, [rules]],
  [/^\/api\/(governance\/settings-file|undo\/[^/]+)$/, [rules, agents]],
  [/^\/api\/(admin\/(company-rules|approved-models)|governance\/egress)$/, [company]],
  [/^\/api\/projects(\/(?!active$|campaigns)[^/]+(\/(closed|archive|source))?)?$/, [projects]],
];
const NOT_A_CHANGE = /\/(preview|simulate|check|look|validate-path)$/;

/* --------------------------- what is not the same --------------------------- */

const isTree = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const nameOf = (v) => (isTree(v) ? v.id ?? v.name : undefined);
/** A list of things with a name (the rules on approvals) is compared one by one: "the second one changed" helps nobody. */
const byName = (list) => (list.length && list.every((v) => typeof nameOf(v) === 'string') && new Set(list.map(nameOf)).size === list.length ? Object.fromEntries(list.map((v) => [nameOf(v), v])) : null);
const text = (v) => (v === undefined || v === null || v === '' ? null : typeof v === 'string' ? v : JSON.stringify(v));
const cut = (v) => { const t = text(v); return t && t.length > LONGEST ? `${t.slice(0, LONGEST)}…` : t; };

/** One for each value that is not what it was, with the way to it: `gates.minScore`, 70, 40. */
export function changesBetween(was, is, at = []) {
  const [a, b] = Array.isArray(was) && Array.isArray(is) ? [byName(was), byName(is)] : [was, is];
  // One of the two lists can be empty: then the other says how they are compared.
  const [left, right] = Array.isArray(was) && Array.isArray(is) && (a || b) && (a || !was.length) && (b || !is.length) ? [a ?? {}, b ?? {}] : [was, is];
  if (isTree(left) && isTree(right)) return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap((k) => changesBetween(left[k], right[k], [...at, k]));
  return text(was) === text(is) ? [] : [{ what: at.join('.'), from: cut(was), to: cut(is) }];
}

function keep(before, after, user, now) {
  const put = pdb.prepare('INSERT INTO change_history (ts, project_id, about, user_id, user_email, what, changes) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const about of new Set([...before.keys(), ...after.keys()])) {
    const what = !before.has(about) ? 'added' : !after.has(about) ? 'removed' : 'changed';
    const changes = what === 'changed' ? changesBetween(before.get(about), after.get(about)) : [];
    if (what === 'changed' && !changes.length) continue;
    const where = about === `rules:${COMPANY}` ? null : about.startsWith('project:') ? about.slice(8) : ACTIVE_PROJECT_ID;
    put.run(now, where, about, user.id, user.email, what, JSON.stringify(changes.slice(0, MOST_CHANGES)));
  }
}

/** `rules:checks 84000`: what the page is about, and for how many ms somebody has been writing in it. */
const WRITING = /^((?:agent|rules|project):[\w.-]{1,80}) (\d{1,10})$/;
/**
 * What the others did to the same thing while this person was writing. Whoever saves last would undo it without knowing:
 * so they are told, with who and what, and save again if they still want to.
 */
function meanwhile(req) {
  const [, about, ms] = WRITING.exec(req.headers['x-isl-writing'] ?? '') ?? [];
  if (!about) return [];
  try { return historyOf(req.user, about, { limit: 10, since: Date.now() - Number(ms), but: req.user.id }).list; } catch { return []; /* not theirs to read: the route says it better */ }
}

const readAll = (sources) => new Map(sources.flatMap((read) => [...read()]));

/** In front of every route, after whoever asks was let in. What it cannot read is not written; it stops only who would undo, without knowing, what somebody else has just done. */
export function keepHistory(req, res, next) {
  // The router also takes an address that ends with a slash, so it is made the same as the others before it is compared.
  const at = normalPath(req.path);
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.user || NOT_A_CHANGE.test(at)) return next();
  const sources = WATCHED.find(([path]) => path.test(at))?.[1];
  if (!sources) return next();
  const others = meanwhile(req);
  if (others.length) return res.status(409).json({ error: 'Somebody has changed this while you were writing.', meanwhile: others });
  const project = ACTIVE_PROJECT_ID;
  let before;
  try { before = readAll(sources); } catch { return next(); }
  const { user } = req;
  // Before the answer leaves, so that whoever asks for the history right after finds it.
  const send = res.end;
  res.end = function end(...args) {
    res.end = send;
    // Another project was opened meanwhile: the two readings are of two things.
    if (res.statusCode < 400 && project === ACTIVE_PROJECT_ID) try { keep(before, readAll(sources), user, Date.now()); } catch { /* the change is made: not having written it must not undo it */ }
    return send.apply(this, args);
  };
  return next();
}

/** The oldest go when there are too many. Asked by the daily cleaning. */
export const trimHistory = () => Number(pdb.prepare('DELETE FROM change_history WHERE id <= (SELECT MAX(id) FROM change_history) - ?').run(MOST_ROWS).changes);

/* --------------------------------- reading it -------------------------------- */

const fail = (message, status) => Object.assign(new Error(message), { status });
const INSTRUCTIONS = /^(instructions|objective)$/; // they quote the code

/**
 * @param {string} about  `agent:security`, `rules:checks`, `project:shop`; `agent` or `rules` for all of them
 * @param {{since?: number, but?: string|null}} options  `since`: only from then on; `but`: not the ones of this person
 * @returns {{list: object[], more: boolean}} from the last one
 */
export function historyOf(user, about, { before = null, limit = 30, since = 0, but = null } = {}) {
  const [, kind, id] = (typeof about === 'string' && /^(agent|rules|project)(?::([\w.-]{1,80}))?$/.exec(about)) || [];
  if (!kind || (kind === 'project' && !id)) throw fail('Say of what.', 400);
  const where = kind === 'project' ? id : id === COMPANY ? null : ACTIVE_PROJECT_ID;
  if (where === null && !hasRight(user, 'company.rules')) throw fail('You need the right to change the rules of the company.', 403);
  if (where !== null && !can(where, user, 'project.read')) throw fail('Unknown project', 404);
  const rows = pdb.prepare(`SELECT * FROM change_history WHERE project_id IS ? AND ${id ? 'about = ?' : "about LIKE ? || ':%'"} AND id < ? AND ts >= ? AND user_id IS NOT ? ORDER BY id DESC LIMIT ?`)
    .all(where, id ? `${kind}:${id}` : kind, before ?? Number.MAX_SAFE_INTEGER, since, but ?? '', limit + 1);
  const reads = where === null || can(where, user, 'code.read');
  const list = rows.slice(0, limit).map((r) => {
    const who = getUser(r.user_id);
    const changes = JSON.parse(r.changes).map((c) => (!reads && INSTRUCTIONS.test(c.what) ? { ...c, from: null, to: null, hidden: true } : c));
    return { id: r.id, at: r.ts, about: r.about, by: who ? called(who) : r.user_email, what: r.what, changes };
  });
  return { list, more: rows.length > limit };
}

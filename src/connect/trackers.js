import { bus, emit } from '../bus.js';
import { BASE_BRANCH, WORK_BRANCH } from '../config.js';
import { inferArea } from '../core/decisionNetwork.js';
import { isListed, mayCall } from '../core/outbound.js';
import { invalidateKnowledgeIndex } from '../context/knowledgeIndex.js';
import { inspect } from '../core/untrusted.js';
import { db, registerSchema, whichDb } from '../db.js';
import { addFeature, getFeature, getIteration, setFeatureStatus } from '../db_iteration.js';
import { log } from '../logger.js';
import { isInVault, isLost, openSecret, referenceIn, seal, unseal } from '../platform/secretBox.js';
import { takeOut } from '../platform/undo.js';
import { git } from '../sandbox/worktree.js';
import { followRequests, leaveRequests } from '../deploy/changeRequests.js';
import { forgetRequest } from '../deploy/requestDb.js';
import { isIn, isOut } from '../deploy/deploymentsDb.js';
import { followPages } from './companyPages.js';
import { errorReport } from './errorReport.js';
import { KINDS } from './trackerKinds.js';
import { ofField } from '../core/ofField.js';

/**
 * WORK FROM WHERE IT IS BORN.
 *
 * What somebody reports on GitHub, GitLab, Jira or Azure DevOps enters the backlog, and is answered and closed there
 * when the change is out and the release was not taken back: not when an agent says it is done. The errors that Sentry
 * and Datadog count in the running application enter it too, when they happen often enough. So do the remarks on the
 * pull request, which are answered when the correction is on the branch.
 *
 * Anybody can write a report, so only those with a label are taken: on GitHub and GitLab only who belongs to the
 * project can put one. In Jira and Azure DevOps whoever writes a report can also label it, and what an error says can
 * be what a visitor typed: there each waits for a person to read it, unless told otherwise. The text stays somebody
 * else's: it reaches the agents marked as information, and one that tries to give them orders always waits.
 */
const lg = log.for('trackers');
const EVERY = 10 * 60_000;
const KEPT_TEXT = 4000;
const SETTLES = 5 * 60_000; // a list there can still show as open what was closed a moment ago
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const PAGES_EVERY = 6 * HOUR; // the pages of a company change slowly, and there are many
const LEAST = 10; //      times in a day before an error becomes work
const NEW_ERRORS = 10; // at one look, the most frequent first: the first look at an old application would fill the backlog
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS trackers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    kind        TEXT NOT NULL,             -- one of KINDS in trackerKinds.js
    site        TEXT NOT NULL,             -- https://github.com
    place       TEXT NOT NULL,             -- owner/name, group/project, the key of the Jira project...
    person      TEXT,                      -- whose token it is, for Jira and Bitbucket in the cloud
    token       TEXT,
    label       TEXT NOT NULL DEFAULT 'isl', -- for the errors, the environment: empty for all
    close       INTEGER NOT NULL DEFAULT 1, -- answer and close when the change is released
    requests    INTEGER NOT NULL DEFAULT 0, -- open a pull request and follow what is said about it
    push        INTEGER NOT NULL DEFAULT 0, -- send the branch of the agents there
    pushed      TEXT,                      -- the last commit sent: nothing else is ever overwritten
    keep        TEXT NOT NULL DEFAULT 'look', -- what ISL does by itself with the pull request: look | bring | merge
    ask         INTEGER NOT NULL DEFAULT 0, -- a person reads each report before it becomes work
    least       INTEGER,                   -- how many times in a day an error happens before it counts
    watch       INTEGER NOT NULL DEFAULT 1, -- count the errors after each release
    enabled     INTEGER NOT NULL DEFAULT 1,
    created_at  INTEGER NOT NULL,
    last_at     INTEGER,
    last_answer TEXT
  );
  CREATE TABLE IF NOT EXISTS outside_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    tracker_id  INTEGER NOT NULL,          -- 0: the pull request configured in the environment
    kind        TEXT NOT NULL,             -- issue | error | remark
    key         TEXT NOT NULL,             -- its number there
    thread      TEXT,                      -- the pull request a remark is about
    url         TEXT,
    title       TEXT NOT NULL,
    person      TEXT,
    text        TEXT,                      -- kept only while it waits for a person to read it
    feature_id  INTEGER,
    state       TEXT NOT NULL,             -- taken | held | answered | done
    note        TEXT,                      -- why it could not be answered
    at          INTEGER NOT NULL,
    answered_at INTEGER,
    UNIQUE(tracker_id, kind, key)
  );`);
});

/* ------------------------------- the connections ------------------------------- */

const rowToTracker = (r) => ({
  id: r.id, kind: r.kind, site: r.site, place: r.place, user: r.person, label: r.label, close: !!r.close, requests: !!r.requests, push: !!r.push, ask: !!r.ask, keep: r.keep ?? 'look',
  ...(KINDS[r.kind]?.errors ? { least: r.least ?? LEAST, watch: !!r.watch } : {}), enabled: !!r.enabled, lastAt: r.last_at, lastAnswer: r.last_answer, tokenLost: isLost(r.token), inVault: referenceIn(r.token),
});
export function listTrackers() { try { return db.prepare('SELECT * FROM trackers ORDER BY id').all().map(rowToTracker); } catch { return []; } }
const rowOf = (id) => { const r = db.prepare('SELECT * FROM trackers WHERE id = ?').get(Number(id)); if (!r) throw bad('this connection is no longer there', 404); return r; };
const withToken = (r) => { if (isLost(r.token)) throw bad('the token cannot be read: the key that encrypts it has changed. Write it again.'); return { ...rowToTracker(r), token: openSecret(r.token), pushed: r.pushed }; };

/** What was written about a connection, put in order. @param {boolean} [o.tokenless]  it only reads what everybody can read */
export async function checkedConnection({ kind, site, place, user, token, label, close, requests, push, ask, least, watch }, { tokenless = false } = {}) {
  if (!Object.hasOwn(KINDS, kind)) throw bad('Choose one of the services ISL knows.');
  const is = KINDS[kind];
  const url = await mayCall(String(site || '').trim() || is.site);
  if (url.protocol !== 'https:' && !isListed(url)) throw ofField('site', bad('A token is only sent over https.'));
  const clean = { kind, site: `${url.origin}${url.pathname}`.replace(/\/+$/, ''), place: String(place || '').trim().replace(/^\/+|\/+$/g, '').replace(/\.git$/, ''), user: String(user || '').trim().slice(0, 200) || null, label: String(label ?? (is.errors ? 'production' : 'isl')).trim() };
  if (!is.place(clean.place)) throw ofField('place', bad(is.wrongPlace));
  if (is.person && !is.person(clean.user ?? '')) throw ofField('user', bad(is.wrongPerson));
  if (is.changes) { clean.label = is.labels.includes(clean.label) ? clean.label : is.labels[0]; } // which kind of change it is
  else if (!/^[\w][\w .:/-]{0,49}$/.test(clean.label) && !(is.errors && !clean.label)) throw ofField('label', bad(is.errors ? 'This is not the name of an environment.' : 'Write the label: only the reports that have it are taken.'));
  if (!String(token || '').trim() && !tokenless) throw ofField('token', bad('Write the token.'));
  const kept = isInVault(token) ? token : null; // where it is, and not what it is, is what stays here
  const asks = !!is.requests && (!!requests || !is.open); // where there are no reports, the pull request is all there is
  return {
    ...clean, token: kept ? openSecret(kept) : String(token || '').trim(), kept, close: close !== false, ask: ask ?? !!is.waits, requests: asks, push: asks && !!push,
    least: Math.min(1_000_000, Math.max(1, Math.round(Number(least)) || LEAST)), watch: watch !== false,
  };
}

/** Said now and not in ten minutes: whether the name and the token are right. For the errors, also how many it finds. */
export async function tried(t) {
  const is = KINDS[t.kind];
  await (is.check ?? is.open)(t);
  return is.errors ? { lately: await is.count(t, Date.now() - 14 * DAY, Date.now()) } : {};
}

export async function addTracker(input = {}) {
  const t = await checkedConnection(input);
  const found = await tried(t);
  return { ...keepTracker(t), ...found };
}

/** A connection that was already checked becomes one of this project. `kept`: its token as it is kept, when it already is. */
export function keepTracker(t) {
  const { lastInsertRowid } = db.prepare('INSERT INTO trackers (kind, site, place, person, token, label, close, requests, push, ask, least, watch, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(t.kind, t.site, t.place, t.user, t.kept ?? seal(t.token), t.label, +t.close, +t.requests, +t.push, +!!t.ask, t.least, +t.watch, Date.now());
  return rowToTracker(rowOf(lastInsertRowid));
}

/** What changes. The token is kept only while it goes to the same place: another address could read it. */
export async function changeTracker(id, patch = {}) {
  const r = rowOf(id);
  const before = rowToTracker(r);
  if (Object.keys(patch).every((k) => k === 'enabled')) {
    db.prepare('UPDATE trackers SET enabled = ? WHERE id = ?').run(patch.enabled ? 1 : 0, r.id);
    if (KINDS[r.kind]?.pages) invalidateKnowledgeIndex();
    return rowToTracker(rowOf(r.id));
  }
  const next = { ...before, ...patch, kind: r.kind };
  const moved = patch.site !== undefined && String(patch.site).replace(/\/+$/, '') !== r.site;
  const t = await checkedConnection({ ...next, token: patch.token || (moved ? '' : isInVault(r.token) ? r.token : unseal(r.token)) });
  const found = await tried(t);
  db.prepare("UPDATE trackers SET site = ?, place = ?, person = ?, token = ?, label = ?, close = ?, requests = ?, push = ?, ask = ?, least = ?, watch = ?, pushed = CASE WHEN place = ? AND site = ? THEN pushed END, keep = CASE WHEN place = ? AND site = ? THEN keep ELSE 'look' END, last_answer = NULL WHERE id = ?")
    .run(t.site, t.place, t.user, t.kept ?? seal(t.token), t.label, +t.close, +t.requests, +t.push, +!!t.ask, t.least, +t.watch, t.place, t.site, t.place, t.site, r.id);
  if (t.place !== r.place || t.site !== r.site) forgetRequest(r.id);
  if (KINDS[t.kind].changes && (t.place !== r.place || t.site !== r.site)) leaveRequests(r.id);
  if (KINDS[t.kind].pages && (t.place !== r.place || t.site !== r.site || t.user !== r.person)) {
    forgetPages(r.id);
    db.prepare('UPDATE trackers SET last_at = NULL WHERE id = ?').run(r.id); // the clock looks there soon, if nobody does before
  }
  return { ...rowToTracker(rowOf(r.id)), ...found };
}

/** The copy of the pages of a connection goes with it: what it could read may not be for who works here now. */
function forgetPages(id) {
  const pages = takeOut(db, 'outside_pages', 'tracker_id = ?', Number(id));
  if (pages.deleted) invalidateKnowledgeIndex();
  return pages;
}

export function removeTracker(id) {
  const items = takeOut(db, 'outside_items', 'tracker_id = ?', Number(id));
  const pages = forgetPages(id);
  const tracker = takeOut(db, 'trackers', 'id = ?', Number(id));
  return { deleted: tracker.deleted, putBack: () => { tracker.putBack(); items.putBack(); pages.putBack(); if (pages.deleted) invalidateKnowledgeIndex(); } };
}

/** Where the pull request goes: the connection that asks for it, or the one written in the environment. */
export function requestsTo() {
  const row = db.prepare('SELECT * FROM trackers WHERE requests = 1 AND enabled = 1 ORDER BY id LIMIT 1').get();
  if (row) return withToken(row);
  const { GITHUB_TOKEN: token, GITHUB_REPO: place, GITHUB_API: api } = process.env;
  if (!token || !place) return null;
  return { id: 0, kind: 'github', site: api ? api.replace(/\/(api\/v3)?\/?$/, '').replace('//api.github.com', '//github.com') : KINDS.github.site, place, token, requests: true, push: false, close: true };
}
/** Where the company approves what goes out, or null. `ask`: nothing goes out before; `since`: from when it is known here. */
export function changeDesk() {
  const t = listTrackers().find((x) => x.enabled && KINDS[x.kind]?.changes);
  if (!t) return null;
  const row = rowOf(t.id);
  // Read only by who asks the register something: what was written here answers without it.
  return { ...t, get token() { return openSecret(row.token); }, since: row.created_at };
}
/** What counts the errors of the running application, for who looks at a release. `lost`: why one cannot be asked. */
export const errorSources = () => listTrackers().filter((t) => t.enabled && t.watch).map((t) => { try { return withToken(rowOf(t.id)); } catch (err) { return { ...t, lost: err.message }; } });
export const notePushed = (id, sha) => db.prepare('UPDATE trackers SET pushed = ? WHERE id = ?').run(sha, id);
export const noteKeep = (id, keep) => db.prepare('UPDATE trackers SET keep = ? WHERE id = ?').run(keep, id);
export const noteAnswer = (id, answer) => db.prepare('UPDATE trackers SET last_at = ?, last_answer = ? WHERE id = ?').run(Date.now(), answer, id);

/* ----------------------------- into the backlog ----------------------------- */

/** Without what the page there does not show: a comment, closed or not, and a link definition that nobody uses. */
const readable = (text) => String(text || '').replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/^ {0,3}\[[^\]\n]+\]:.*$/gm, '').trim();
const ODD = 'it speaks to an AI agent, or hides something that does';
const STRANGER = 'everybody can write there, and ISL does not know whether this person belongs to the project';
const itemOf = (tracker, kind, key) => db.prepare('SELECT * FROM outside_items WHERE tracker_id = ? AND kind = ? AND key = ?').get(tracker, kind, key);

/** A new one: work, or put aside for a person to read. `said` is all that was written there, what is not shown included. */
function take(t, kind, it, said) {
  const where = `${{ issue: 'report', error: 'error' }[kind] ?? 'remark'} ${it.ref || it.key} · ${t.place}`;
  const odd = inspect(`${it.title}\n${said}\n${it.text}`, where) /* taking a comment out can join two halves of an order */.length > 0;
  const waits = odd || !!it.stranger || (kind !== 'remark' && !!t.ask);
  const { lastInsertRowid } = db.prepare("INSERT INTO outside_items (tracker_id, kind, key, thread, url, title, person, text, state, note, at) VALUES (?,?,?,?,?,?,?,?,'held',?,?)")
    .run(t.id, kind, it.key, it.thread ?? null, it.url ?? null, it.title, it.by ?? null, it.text.slice(0, KEPT_TEXT), odd ? ODD : it.stranger ? STRANGER : null, Date.now());
  if (!waits) toBacklog(Number(lastInsertRowid));
  return !waits;
}

function toBacklog(id) {
  const it = db.prepare('SELECT * FROM outside_items WHERE id = ?').get(id);
  const target = /^Target: (.+)$/m.exec(it.text || '')?.[1];
  const [from, priority] = { issue: ['Reported', 70], error: ['Counted in production', 80] }[it.kind] ?? ['Asked by a reviewer', 90];
  const feature = addFeature({
    title: it.title, description: `${from}${it.person ? ` by ${it.person}` : ''}: ${it.url || ''}\n\n${it.text || ''}`,
    area: target ? inferArea([target]) : null, source: it.kind, priority,
  });
  db.prepare("UPDATE outside_items SET feature_id = ?, state = 'taken', text = NULL, note = NULL WHERE id = ?").run(feature, id);
}

/** A person read what was put aside, and it is work like any other. */
export function takeHeld(id) {
  const it = db.prepare("SELECT * FROM outside_items WHERE id = ? AND state = 'held'").get(Number(id));
  if (!it) throw bad('this one is no longer waiting', 409);
  toBacklog(it.id);
  emit('backlog.taken_in', { taken: 1 });
}

const oneLine = (s, n) => { const l = String(s || '').replace(/\s+/g, ' ').trim(); return l.length > n ? `${l.slice(0, n - 1)}…` : l; };

function takeIssues(t, issues) {
  let taken = 0;
  for (const i of issues) {
    const known = itemOf(t.id, 'issue', i.key);
    if (!known) { taken += take(t, 'issue', { ...i, text: readable(i.text), title: `${oneLine(i.title, 140) || 'Untitled'} (${i.ref})` }, i.raw ?? i.text); continue; }
    // Closed by ISL and open again: whoever opened it says that it was not solved.
    if (Date.now() - known.answered_at > SETTLES) taken += again(known, 'opened again');
  }
  return taken;
}

function again(known, note) {
  if (known.state !== 'answered' || !getFeature(known.feature_id)) return 0;
  setFeatureStatus(known.feature_id, 'pending');
  db.prepare("UPDATE outside_items SET state = 'taken', answered_at = NULL, note = ? WHERE id = ?").run(note, known.id);
  return 1;
}

async function takeErrors(t, errors) {
  const home = whichDb();
  let taken = 0;
  let fresh = 0;
  for (const e of errors) {
    const known = itemOf(t.id, 'error', e.key);
    // For a while after the correction the pages that were already open still have the old code.
    if (known) { if (e.lastSeen > known.answered_at + HOUR) taken += again(known, 'it happened again'); continue; }
    if (e.times < t.least || fresh >= NEW_ERRORS) continue;
    fresh++;
    const report = errorReport(e, e.known ?? await KINDS[t.kind].detail(t, e.key).catch(() => ({})), t.label);
    if (home !== whichDb()) return taken;
    taken += take(t, 'error', report, '');
  }
  return taken;
}

/** Where the service does not send the lines with the remark: as they are on the branch of the agents. */
function linesOf(path, line) {
  if (!path || !line) return '';
  try { return git(['show', `${WORK_BRANCH}:${path}`]).split('\n').slice(Math.max(0, line - 4), line + 3).join('\n'); } catch { return ''; }
}

function takeRemarks(t, number, asks) {
  let taken = 0;
  for (const a of asks) {
    if (itemOf(t.id, 'remark', a.key)) continue;
    // Under a remark that is still being worked on people talk among themselves. Under one that was answered, it is not finished.
    if (a.under && itemOf(t.id, 'remark', a.under)?.state !== 'answered') continue;
    const at = a.path ? `${a.path}${a.line ? `:${a.line}` : ''}` : `#${number}`;
    const code = a.code || linesOf(a.path, a.line);
    const text = [a.path && `Target: ${a.path}`, readable(a.text), code && `The lines it is about:\n${code.slice(-1500)}`].filter(Boolean).join('\n\n');
    taken += take(t, 'remark', { ...a, thread: String(number), text, title: `Review: ${oneLine(readable(a.text), 110)} (${at}, ${a.key.replace(/\D/g, '').slice(-6)})` }, `${a.text}\n${code}`);
  }
  return taken;
}

/* -------------------------------- and back -------------------------------- */

/** Those whose change is where it had to arrive: out and staying out for a report, the branch of the request for a remark. */
function ready(trackerId) {
  return db.prepare("SELECT * FROM outside_items WHERE tracker_id = ? AND state = 'taken' ORDER BY id").all(trackerId).flatMap((it) => {
    const f = getFeature(it.feature_id);
    const run = f?.status === 'done' && f.doneIter ? getIteration(f.doneIter) : null;
    return run?.commitSha && !run.rolledBack && (it.kind === 'remark' ? isIn(run.commitSha, WORK_BRANCH) : isOut(run)) ? [{ ...it, sha: run.commitSha.slice(0, 8) }] : [];
  });
}

async function answerReady(t) {
  const home = whichDb();
  let answered = 0;
  let wrong = null;
  for (const it of ready(t.id)) {
    const settle = (state, note = null) => { if (home === whichDb()) db.prepare('UPDATE outside_items SET state = ?, note = ?, answered_at = ? WHERE id = ?').run(state, note, state === 'taken' ? null : Date.now(), it.id); };
    try {
      const is = KINDS[t.kind];
      if (it.kind !== 'remark' && !t.close) { settle('done'); continue; }
      if (it.kind !== 'remark') await is.finish(t, it.key, `Released to \`${BASE_BRANCH}\` in ${it.sha}. If it is not solved, open this again and it goes back to work.`);
      else if (it.key.startsWith('line-')) await is.requests.answer(t, it.thread, it.key.slice('line-'.length), `Corrected in ${it.sha}.`);
      else await is.requests.say(t, it.thread, `Corrected in ${it.sha}: ${it.url}`);
      settle('answered');
      answered++;
    } catch (err) { settle('taken', err.message.slice(0, 200)); wrong = err; }
  }
  if (wrong) throw wrong;
  return answered;
}

const busy = new Set();
/**
 * One look at a connection: what is new comes in, what is finished is answered. Two looks never overlap, or the same
 * report would be answered twice.
 */
async function look(t, { onlyAnswer = false } = {}) {
  if (busy.has(t.id)) return { taken: 0, answered: 0 };
  busy.add(t.id);
  const home = whichDb();
  let taken = 0;
  let answered = 0;
  let wrong = null;
  let read = 0;
  let note = null;
  let stopped = false;
  try {
    const is = KINDS[t.kind];
    if (is.pages) {
      if (onlyAnswer) return { taken, answered };
      ({ read, note, stopped = false } = await followPages(t, is));
    }
    if (is.changes) answered = await followRequests({ ...t, since: rowOf(t.id).created_at });
    if (!onlyAnswer && t.id && is.open) { const found = await is.open(t); if (home !== whichDb()) return { taken, answered }; taken += is.errors ? await takeErrors(t, found) : takeIssues(t, found); if (home !== whichDb()) return { taken, answered }; }
    if (!onlyAnswer && t.requests) {
      const request = await is.requests.find(t, { head: WORK_BRANCH, base: BASE_BRANCH });
      const asks = request ? await is.requests.asks(t, request.number) : [];
      if (home !== whichDb()) return { taken, answered };
      if (request) taken += takeRemarks(t, request.number, asks);
    }
    if (!is.changes && !is.pages) answered = await answerReady(t);
  } catch (err) { wrong = err; lg.warn(`${t.kind} ${t.place}: ${err.message}`); } finally { busy.delete(t.id); }
  if (home === whichDb() && t.id && !stopped) db.prepare('UPDATE trackers SET last_at = ?, last_answer = ? WHERE id = ?').run(Date.now(), wrong ? String(wrong.message).slice(0, 200) : note, t.id);
  if (home === whichDb() && (taken || answered)) emit('backlog.taken_in', { taken, answered });
  if (wrong) throw wrong;
  return { taken, answered, ...(read ? { read } : {}) };
}

export const lookAt = (id, options) => look(withToken(rowOf(id)), options);

/** Every connection that is on. One that does not answer does not stop the others. */
export async function lookAtAll(options) {
  const env = (() => { try { const t = requestsTo(); return t && !t.id ? t : null; } catch { return null; } })();
  const due = (x) => !KINDS[x.kind]?.pages || (!options?.onlyAnswer && Date.now() - (x.lastAt ?? 0) > (x.lastAnswer ? HOUR : PAGES_EVERY));
  for (const t of listTrackers().filter((x) => x.enabled && due(x))) await lookAt(t.id, options).catch(() => {}); // kept on the connection, where the page shows it
  if (env) await look(env, options).catch(() => {});
}

/** What came in, for the page: the open ones first. The text only for who may read the project. */
export const outsideItems = ({ limit = 60, text = true } = {}) => db.prepare("SELECT o.*, f.status AS work FROM outside_items o LEFT JOIN features f ON f.id = o.feature_id ORDER BY o.state IN ('answered', 'done'), o.id DESC LIMIT ?").all(limit)
  .map((r) => ({ id: r.id, trackerId: r.tracker_id, kind: r.kind, key: r.key, url: /^https?:/.test(r.url || '') ? r.url : null, title: r.title, by: r.person, text: text && r.state === 'held' ? r.text : null, featureId: r.feature_id, work: r.work, state: r.state, note: r.note, at: r.at, answeredAt: r.answered_at }));

let wired = false;
export function wireTrackers() {
  if (wired) return false;
  wired = true;
  bus.on('event', (e) => {
    if (e.type === 'deploy.promoted' || (e.type === 'iteration.finished' && e.status === 'committed')) lookAtAll({ onlyAnswer: true }).catch((err) => lg.warn(err.message));
  });
  setInterval(() => { lookAtAll().catch((err) => lg.warn(err.message)); }, EVERY).unref();
  return true;
}

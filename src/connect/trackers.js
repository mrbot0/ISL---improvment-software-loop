import { bus, emit } from '../bus.js';
import { BASE_BRANCH, WORK_BRANCH } from '../config.js';
import { inferArea } from '../core/decisionNetwork.js';
import { isListed, mayCall } from '../core/outbound.js';
import { inspect } from '../core/untrusted.js';
import { db, registerSchema } from '../db.js';
import { addFeature, getFeature, getIteration, setFeatureStatus } from '../db_iteration.js';
import { log } from '../logger.js';
import { seal, unseal } from '../platform/secretBox.js';
import { takeOut } from '../platform/undo.js';
import { git } from '../sandbox/worktree.js';
import { KINDS, pullRequests } from './trackerKinds.js';

/**
 * WORK FROM WHERE IT IS BORN.
 *
 * What somebody reports on GitHub, GitLab or Jira enters the backlog, and is answered and closed there when the change
 * is released: not when an agent says it is done. The remarks on the pull request enter it too, and are answered when
 * the correction is on the branch.
 *
 * Anybody can write a report, so only those with a label are taken: on GitHub and GitLab only who belongs to the
 * project can put one. In Jira whoever writes a report can also label it, so there each waits for a person to read it,
 * unless told otherwise. The text stays somebody else's: it reaches the agents marked as information, and one that
 * tries to give them orders always waits.
 */
const lg = log.for('trackers');
const EVERY = 10 * 60_000;
const KEPT_TEXT = 4000;
const SETTLES = 5 * 60_000; // a list there can still show as open what was closed a moment ago
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS trackers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    kind        TEXT NOT NULL,             -- github | gitlab | jira
    site        TEXT NOT NULL,             -- https://github.com
    place       TEXT NOT NULL,             -- owner/name, group/project, or the key of the Jira project
    person      TEXT,                      -- whose token it is, for Jira in the cloud
    token       TEXT,
    label       TEXT NOT NULL DEFAULT 'isl',
    close       INTEGER NOT NULL DEFAULT 1, -- answer and close when the change is released
    requests    INTEGER NOT NULL DEFAULT 0, -- open a pull request and follow what is said about it
    push        INTEGER NOT NULL DEFAULT 0, -- send the branch of the agents there
    pushed      TEXT,                      -- the last commit sent: nothing else is ever overwritten
    ask         INTEGER NOT NULL DEFAULT 0, -- a person reads each report before it becomes work
    enabled     INTEGER NOT NULL DEFAULT 1,
    created_at  INTEGER NOT NULL,
    last_at     INTEGER,
    last_answer TEXT
  );
  CREATE TABLE IF NOT EXISTS outside_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    tracker_id  INTEGER NOT NULL,          -- 0: the pull request configured in the environment
    kind        TEXT NOT NULL,             -- issue | remark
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
  id: r.id, kind: r.kind, site: r.site, place: r.place, user: r.person, label: r.label, close: !!r.close, requests: !!r.requests, push: !!r.push, ask: !!r.ask,
  enabled: !!r.enabled, lastAt: r.last_at, lastAnswer: r.last_answer, tokenLost: !!r.token && unseal(r.token) === null,
});
export function listTrackers() { try { return db.prepare('SELECT * FROM trackers ORDER BY id').all().map(rowToTracker); } catch { return []; } }
const rowOf = (id) => { const r = db.prepare('SELECT * FROM trackers WHERE id = ?').get(Number(id)); if (!r) throw bad('this connection is no longer there', 404); return r; };
const withToken = (r) => { const token = unseal(r.token); if (!token) throw bad('the token cannot be read: the key that encrypts it has changed. Write it again.'); return { ...rowToTracker(r), token, pushed: r.pushed }; };

async function checked({ kind, site, place, user, token, label, close, requests, push, ask }) {
  if (!Object.hasOwn(KINDS, kind)) throw bad('Choose GitHub, GitLab or Jira.');
  const url = await mayCall(String(site || '').trim() || KINDS[kind].site);
  if (url.protocol !== 'https:' && !isListed(url)) throw bad('A token is only sent over https.');
  const clean = { kind, site: `${url.origin}${url.pathname}`.replace(/\/+$/, ''), place: String(place || '').trim().replace(/^\/+|\/+$/g, '').replace(/\.git$/, ''), user: String(user || '').trim().slice(0, 200) || null, label: String(label ?? 'isl').trim() };
  if (!KINDS[kind].place(clean.place)) throw bad(kind === 'jira' ? 'Write the key of the project, as in SHOP.' : 'Write the project as owner/name.');
  if (!/^[\w][\w .:/-]{0,49}$/.test(clean.label)) throw bad('Write the label: only the reports that have it are taken.');
  if (!String(token || '').trim()) throw bad('Write the token.');
  return { ...clean, token: String(token).trim(), close: close !== false, ask: ask ?? kind === 'jira', requests: kind === 'github' && !!requests, push: kind === 'github' && !!requests && !!push };
}

export async function addTracker(input = {}) {
  const t = await checked(input);
  await KINDS[t.kind].open(t); // a wrong name or token is said now, not in ten minutes
  const { lastInsertRowid } = db.prepare('INSERT INTO trackers (kind, site, place, person, token, label, close, requests, push, ask, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(t.kind, t.site, t.place, t.user, seal(t.token), t.label, +t.close, +t.requests, +t.push, +!!t.ask, Date.now());
  return rowToTracker(rowOf(lastInsertRowid));
}

/** What changes. The token is kept only while it goes to the same place: another address could read it. */
export async function changeTracker(id, patch = {}) {
  const r = rowOf(id);
  const before = rowToTracker(r);
  if (Object.keys(patch).every((k) => k === 'enabled')) {
    db.prepare('UPDATE trackers SET enabled = ? WHERE id = ?').run(patch.enabled ? 1 : 0, r.id);
    return rowToTracker(rowOf(r.id));
  }
  const next = { ...before, ...patch, kind: r.kind };
  const moved = patch.site !== undefined && String(patch.site).replace(/\/+$/, '') !== r.site;
  const t = await checked({ ...next, token: patch.token || (moved ? '' : unseal(r.token)) });
  await KINDS[t.kind].open(t);
  db.prepare('UPDATE trackers SET site = ?, place = ?, person = ?, token = ?, label = ?, close = ?, requests = ?, push = ?, ask = ?, pushed = CASE WHEN place = ? AND site = ? THEN pushed END, last_answer = NULL WHERE id = ?')
    .run(t.site, t.place, t.user, seal(t.token), t.label, +t.close, +t.requests, +t.push, +!!t.ask, t.place, t.site, r.id);
  return rowToTracker(rowOf(r.id));
}

export function removeTracker(id) {
  const items = takeOut(db, 'outside_items', 'tracker_id = ?', Number(id));
  const tracker = takeOut(db, 'trackers', 'id = ?', Number(id));
  return { deleted: tracker.deleted, putBack: () => { tracker.putBack(); items.putBack(); } };
}

/** Where the pull request goes: the connection that asks for it, or the one written in the environment. */
export function requestsTo() {
  const row = db.prepare('SELECT * FROM trackers WHERE requests = 1 AND enabled = 1 ORDER BY id LIMIT 1').get();
  if (row) return withToken(row);
  const { GITHUB_TOKEN: token, GITHUB_REPO: place, GITHUB_API: api } = process.env;
  if (!token || !place) return null;
  return { id: 0, kind: 'github', site: api ? api.replace(/\/(api\/v3)?\/?$/, '').replace('//api.github.com', '//github.com') : KINDS.github.site, place, token, requests: true, push: false, close: true };
}
export const notePushed = (id, sha) => db.prepare('UPDATE trackers SET pushed = ? WHERE id = ?').run(sha, id);
export const noteAnswer = (id, answer) => db.prepare('UPDATE trackers SET last_at = ?, last_answer = ? WHERE id = ?').run(Date.now(), answer, id);

/* ----------------------------- into the backlog ----------------------------- */

/** Without what the page there does not show: a comment, closed or not, and a link definition that nobody uses. */
const readable = (text) => String(text || '').replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/^ {0,3}\[[^\]\n]+\]:.*$/gm, '').trim();
const ODD = 'it speaks to an AI agent, or hides something that does';
const itemOf = (tracker, kind, key) => db.prepare('SELECT * FROM outside_items WHERE tracker_id = ? AND kind = ? AND key = ?').get(tracker, kind, key);

/** A new one: work, or put aside for a person to read. `said` is all that was written there, what is not shown included. */
function take(t, kind, it, said) {
  const where = `${kind === 'issue' ? 'report' : 'remark'} ${it.ref || it.key} · ${t.place}`;
  const odd = inspect(`${it.title}\n${said}\n${it.text}`, where) /* taking a comment out can join two halves of an order */.length > 0;
  const waits = odd || (kind === 'issue' && !!t.ask);
  const { lastInsertRowid } = db.prepare("INSERT INTO outside_items (tracker_id, kind, key, thread, url, title, person, text, state, note, at) VALUES (?,?,?,?,?,?,?,?,'held',?,?)")
    .run(t.id, kind, it.key, it.thread ?? null, it.url ?? null, it.title, it.by ?? null, it.text.slice(0, KEPT_TEXT), odd ? ODD : null, Date.now());
  if (!waits) toBacklog(Number(lastInsertRowid));
  return !waits;
}

function toBacklog(id) {
  const it = db.prepare('SELECT * FROM outside_items WHERE id = ?').get(id);
  const target = /^Target: (.+)$/m.exec(it.text || '')?.[1];
  const issue = it.kind === 'issue';
  const feature = addFeature({
    title: it.title, description: `${issue ? 'Reported' : 'Asked by a reviewer'}${it.person ? ` by ${it.person}` : ''}: ${it.url || ''}\n\n${it.text || ''}`,
    area: target ? inferArea([target]) : null, source: it.kind, priority: issue ? 70 : 90,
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
    if (!known) { taken += take(t, 'issue', { ...i, text: readable(i.text), title: `${oneLine(i.title, 140) || 'Untitled'} (${i.ref})` }, i.text); continue; }
    // Closed by ISL and open again: whoever opened it says that it was not solved.
    if (known.state === 'answered' && Date.now() - known.answered_at > SETTLES && getFeature(known.feature_id)) {
      setFeatureStatus(known.feature_id, 'pending');
      db.prepare("UPDATE outside_items SET state = 'taken', answered_at = NULL, note = 'opened again' WHERE id = ?").run(known.id);
      taken++;
    }
  }
  return taken;
}

function takeRemarks(t, number, asks) {
  let taken = 0;
  for (const a of asks) {
    if (itemOf(t.id, 'remark', a.key)) continue;
    // Under a remark that is still being worked on people talk among themselves. Under one that was answered, it is not finished.
    if (a.under && itemOf(t.id, 'remark', a.under)?.state !== 'answered') continue;
    const at = a.path ? `${a.path}${a.line ? `:${a.line}` : ''}` : `#${number}`;
    const text = [a.path && `Target: ${a.path}`, readable(a.text), a.code && `The lines it is about:\n${a.code.slice(-1500)}`].filter(Boolean).join('\n\n');
    taken += take(t, 'remark', { ...a, thread: String(number), text, title: `Review: ${oneLine(readable(a.text), 110)} (${at}, ${a.key.replace(/\D/g, '').slice(-6)})` }, `${a.text}\n${a.code || ''}`);
  }
  return taken;
}

/* -------------------------------- and back -------------------------------- */

const inBranch = (sha, branch) => { try { git(['merge-base', '--is-ancestor', sha, branch]); return true; } catch { return false; } };

/** Those whose change is where it had to arrive: the release for a report, the branch of the request for a remark. */
function ready(trackerId) {
  return db.prepare("SELECT * FROM outside_items WHERE tracker_id = ? AND state = 'taken' ORDER BY id").all(trackerId).flatMap((it) => {
    const f = getFeature(it.feature_id);
    const sha = f?.status === 'done' && f.doneIter ? getIteration(f.doneIter)?.commitSha : null;
    return sha && inBranch(sha, it.kind === 'issue' ? BASE_BRANCH : WORK_BRANCH) ? [{ ...it, sha: sha.slice(0, 8) }] : [];
  });
}

async function answerReady(t) {
  const home = db;
  let answered = 0;
  let wrong = null;
  for (const it of ready(t.id)) {
    const settle = (state, note = null) => { if (home === db) db.prepare('UPDATE outside_items SET state = ?, note = ?, answered_at = ? WHERE id = ?').run(state, note, state === 'taken' ? null : Date.now(), it.id); };
    try {
      if (it.kind === 'issue' && !t.close) { settle('done'); continue; }
      if (it.kind === 'issue') await KINDS[t.kind].finish(t, it.key, `Released to \`${BASE_BRANCH}\` in ${it.sha}. If it is not solved, open this again and it goes back to work.`);
      else if (it.key.startsWith('line-')) await pullRequests.answer(t, it.thread, it.key.slice('line-'.length), `Corrected in ${it.sha}.`);
      else await pullRequests.say(t, it.thread, `Corrected in ${it.sha}: ${it.url}`);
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
  const home = db;
  let taken = 0;
  let answered = 0;
  let wrong = null;
  try {
    if (!onlyAnswer && t.id) { const issues = await KINDS[t.kind].open(t); if (home !== db) return { taken, answered }; taken += takeIssues(t, issues); }
    if (!onlyAnswer && t.requests) {
      const request = await pullRequests.find(t, { head: WORK_BRANCH, base: BASE_BRANCH });
      const asks = request ? await pullRequests.asks(t, request.number) : [];
      if (home !== db) return { taken, answered };
      if (request) taken += takeRemarks(t, request.number, asks);
    }
    answered = await answerReady(t);
  } catch (err) { wrong = err; lg.warn(`${t.kind} ${t.place}: ${err.message}`); } finally { busy.delete(t.id); }
  if (home === db && t.id) db.prepare('UPDATE trackers SET last_at = ?, last_answer = ? WHERE id = ?').run(Date.now(), wrong ? String(wrong.message).slice(0, 200) : null, t.id);
  if (home === db && (taken || answered)) emit('backlog.taken_in', { taken, answered });
  if (wrong) throw wrong;
  return { taken, answered };
}

export const lookAt = (id, options) => look(withToken(rowOf(id)), options);

/** Every connection that is on. One that does not answer does not stop the others. */
export async function lookAtAll(options) {
  const env = (() => { try { const t = requestsTo(); return t && !t.id ? t : null; } catch { return null; } })();
  for (const t of listTrackers().filter((x) => x.enabled)) await lookAt(t.id, options).catch(() => {}); // kept on the connection, where the page shows it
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

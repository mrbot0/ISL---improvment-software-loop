import { ACTIVE_PROJECT_ID, BASE_BRANCH, WORK_BRANCH } from '../config.js';
import { changeDesk } from '../connect/trackers.js';
import { serviceNow, STATE } from '../connect/serviceNow.js';
import { db, registerSchema, whichDb } from '../db.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';
import { getProject } from '../platform/projects.js';
import { sameAsOneOf } from '../iteration/takenBack.js';
import { git, revParse } from '../sandbox/worktree.js';
import { commitsBetween } from './dora.js';

const lg = log.for('change-request');

/**
 * EVERY RELEASE IN THE REGISTER OF THE COMPANY.
 *
 * Where changes to what is running are approved in ServiceNow, a release that skips it is a finding of the next audit. So
 * ISL opens the change request, writes in it what goes out and how it comes back, follows it, and closes it with how the
 * release really went: after it was watched, not when it went out.
 *
 * With "wait for the approval" nothing goes out before somebody approved it there, nor out of the hours it was approved
 * for. An approval is for what was asked: a change added afterwards is not in it.
 *
 *   asked → approved → out → closed          refused: it was sent back or cancelled there
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS change_requests (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    tracker_id    INTEGER NOT NULL,
    register      TEXT NOT NULL,             -- the site and the group it was asked to
    key           TEXT NOT NULL,             -- its name there
    number        TEXT NOT NULL,             -- CHG0030012
    url           TEXT,
    type          TEXT NOT NULL,             -- normal | standard | emergency
    up_to         TEXT NOT NULL,             -- the commit it was asked for
    state         TEXT NOT NULL,             -- asked | approved | refused | out | closed
    not_before    INTEGER,                   -- the hours it was approved for
    not_after     INTEGER,
    read_at       INTEGER,                   -- when ServiceNow last said it
    deployment_id INTEGER,
    note          TEXT,                      -- what ServiceNow did not accept
    asked_by      TEXT,
    asked_at      INTEGER NOT NULL,
    closed_at     INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_change_requests_open ON change_requests(state);
  `);
});

const short = (sha) => String(sha).slice(0, 8);
const bad = (message, status = 409) => Object.assign(new Error(message), { status });
const moved = () => bad('Another project was opened meanwhile. Nothing was changed.');
const registerOf = (desk) => `${desk.site}\n${desk.place}`;
/** The last one asked to this register: what another one approved says nothing here, not even one this connection led to before. */
const latest = (desk) => { try { return db.prepare('SELECT * FROM change_requests WHERE tracker_id = ? AND register = ? ORDER BY id DESC LIMIT 1').get(desk.id, registerOf(desk)) ?? null; } catch { return null; } };
const waiting = (r) => !!r && ['asked', 'approved'].includes(r.state);

/**
 * The commits between `from` and `target` that were not in what somebody asked for, or null when that is no longer known.
 * One that was carried to another branch has another name and does the same. Git finds those that look alike, without
 * looking at the spaces; in some languages a space decides what is run, so each has to be the same to the last one.
 * One that joins two branches is always news.
 */
function notAsked(r, target, from = BASE_BRANCH) {
  const list = (...args) => git(['rev-list', ...args]).split('\n').filter(Boolean);
  try {
    const news = list('--cherry-pick', '--right-only', `${r.up_to}...${target}`, `^${from}`);
    const alike = list(target, `^${r.up_to}`, `^${from}`).filter((sha) => !news.includes(sha));
    if (!alike.length) return news;
    const same = sameAsOneOf(alike, list(r.up_to, `^${target}`));
    return [...news, ...alike.filter((sha) => !same.includes(sha))];
  } catch { return null; }
}
const covers = (r, target, from) => notAsked(r, target, from)?.length === 0;
/** The newest of these commits, each on top of the next, that was asked for with all those under it. */
function coveredOf(r, ahead) {
  const news = ahead.length ? notAsked(r, ahead[0]) : null;
  return news && (ahead[ahead.findLastIndex((sha) => news.some((n) => n.startsWith(sha))) + 1] ?? null);
}

const hour = (ms) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
/** Why a request does not let anything out now, or null. */
function notYet(r) {
  if (!r || ['out', 'closed'].includes(r.state)) return 'it needs a change request approved in ServiceNow, and nobody has asked for one';
  if (r.state === 'refused') return `the change request ${r.number} was sent back or cancelled in ServiceNow`;
  if (r.state === 'asked') return `the change request ${r.number} is not approved yet`;
  if (r.not_before && Date.now() < r.not_before) return `the change request ${r.number} is approved from ${hour(r.not_before)}`;
  if (r.not_after && Date.now() > r.not_after) return `the change request ${r.number} was approved until ${hour(r.not_after)}: have it planned again there`;
  return null;
}

const HOLDS = 15 * 60_000; // the clock looks every ten
/** Whether what was approved a while ago still is: it can be taken back there at any moment. */
const old = (r) => (Date.now() - (r.read_at ?? 0) > HOLDS ? `ServiceNow has not said lately whether ${r.number} is still approved: look again` : null);
/** Before a release: what the register says now. When it does not answer, what it said a moment ago still holds. */
export async function askBeforeRelease() {
  const home = whichDb();
  const desk = changeDesk();
  if (desk?.ask && ['asked', 'approved', 'refused'].includes(latest(desk)?.state)) await lookAtRequests().catch((err) => lg.warn(`the register did not answer before a release: ${err.message}`));
  if (home !== whichDb()) throw moved(); // who asked may release the other one, not this
}
/** The connection goes to another register: what was open in the one before is no longer followed, and counts for nothing. */
export const leaveRequests = (trackerId) => db.prepare("UPDATE change_requests SET state = 'closed', closed_at = ?, note = 'the connection was moved to another register' WHERE tracker_id = ? AND state <> 'closed'").run(Date.now(), trackerId);

/** Why a release up to `target` waits for its change request, or null. */
export function heldByRequest(target) {
  const desk = changeDesk();
  if (!desk?.ask) return null;
  const r = latest(desk);
  return notYet(r) ?? old(r) ?? (covers(r, revParse(target)) ? null : `the change request ${r.number} was asked up to ${short(r.up_to)}: release up to there, or ask for a new one`);
}

/** What the page shows, or null when no register is connected. `covered`: the newest of these commits that was asked for. @param {string[]} ahead the newest first */
export function requestState(ahead) {
  const desk = changeDesk();
  if (!desk) return null;
  const r = latest(desk);
  return {
    waits: desk.ask, hold: desk.ask ? notYet(r) : null, covered: waiting(r) ? coveredOf(r, ahead) : null,
    request: r && { number: r.number, url: /^https?:/.test(r.url || '') ? r.url : null, state: r.state, note: r.note, askedBy: r.asked_by, askedAt: r.asked_at },
  };
}

/** What is written in it: what goes out, who made it, how it comes back. */
function written(commits, target) {
  const line = (c) => {
    const mark = c.iterationId && db.prepare('SELECT total_score FROM iterations WHERE id = ?').get(c.iterationId)?.total_score;
    return `- ${c.title} (${short(c.sha)}, ${c.byIsl ? 'by the agents' : 'by a person'}${mark == null ? '' : `, review ${Math.round(mark)}/100`})`;
  };
  const agents = commits.filter((c) => c.byIsl).length;
  return {
    title: `Release of ${getProject(ACTIVE_PROJECT_ID)?.name ?? ACTIVE_PROJECT_ID}: ${commits.length === 1 ? commits[0].title : `${commits.length} changes`}`,
    text: [`${commits.length} commit(s) go to ${BASE_BRANCH}, up to ${short(target)}: ${agents} by the agents of ISL, ${commits.length - agents} by people.`, commits.slice(0, 60).map(line).join('\n'), commits.length > 60 && `And ${commits.length - 60} more.`].filter(Boolean).join('\n\n'),
    back: `ISL undoes the whole release with new commits on ${BASE_BRANCH}: all of it or nothing, and no history is rewritten. Where the installations start from a push, the branch is sent again.`,
    tests: 'What the agents wrote passed the tests of the project and the checks it asks for before it was kept. After the release ISL watches the errors for the time chosen in the project, and closes this request with how it went.',
  };
}

function mustSpeak(desk) {
  if (!desk) throw bad('No register of the changes is connected.', 400);
  if (!desk.token) throw bad('the token cannot be read: the key that encrypts it has changed. Write it again.', 400);
}

/** One thing at a time is written there: the page and the clock could open the same request together. */
let last = Promise.resolve();
const inTurn = (job) => {
  const home = whichDb(); // the one it was asked for: by its turn another project may be open
  const mine = last.then(() => { if (home !== whichDb()) throw moved(); return job(); });
  last = mine.catch(() => {});
  return mine;
};

/** Opens the change request for what is on its way up to `upTo`, and sends it to who approves. */
export const askForChange = ({ upTo = null, by }) => inTurn(async () => {
  const desk = changeDesk();
  mustSpeak(desk);
  const target = revParse(upTo || WORK_BRANCH);
  const commits = commitsBetween(BASE_BRANCH, target);
  if (!commits.length) throw bad('nothing to promote', 400);
  const r = latest(desk);
  if (waiting(r) && covers(r, target)) throw bad(`the change request ${r.number} already covers this`);
  await openOne(desk, { commits, target, by });
  return { number: latest(desk).number };
});

async function openOne(desk, { commits, target, by, type = desk.label, deploymentId = null }) {
  const home = whichDb();
  const made = await serviceNow.ask(desk, { ...written(commits, target), type });
  if (home !== whichDb()) throw moved(); // it stays open there, and nothing here knows of it
  const older = db.prepare("SELECT * FROM change_requests WHERE state IN ('asked', 'approved', 'refused')").all();
  const { lastInsertRowid: id } = db.prepare('INSERT INTO change_requests (tracker_id, register, key, number, url, type, up_to, state, deployment_id, asked_by, asked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(desk.id, registerOf(desk), made.key, made.number, made.url, type, target, deploymentId ? 'out' : 'asked', deploymentId, by, Date.now());
  emit('deploy.change_request', { number: made.number, state: 'asked' });
  lg.info(`opened ${made.number} for ${commits.length} commit(s)`);
  // Where who approves is chosen by hand, the company may let it go no further: then a person sends it, there.
  let stopped = null;
  const sent = await serviceNow.send(desk, made.key, type).catch((err) => { stopped = err.message; });
  if (home !== whichDb()) return;
  if (sent?.approved && !deploymentId) db.prepare("UPDATE change_requests SET state = 'approved', not_before = ?, not_after = ?, read_at = ? WHERE id = ?").run(sent.from, sent.until, Date.now(), id); // of a kind the company approved once for all
  if (stopped) db.prepare('UPDATE change_requests SET note = ? WHERE id = ?').run(`it was opened, but not sent to who approves: ${stopped}`, id);
  // All of them here before a word to the register: another project may be opened while it answers.
  for (const r of older) db.prepare("UPDATE change_requests SET state = 'closed', closed_at = ? WHERE id = ?").run(Date.now(), r.id);
  for (const r of older) {
    if (r.state !== 'refused') await serviceNow.move(desk, r.key, STATE.canceled, { work_notes: `What it asked for is in ${made.number}.` }).catch((err) => lg.warn(`${r.number} could not be cancelled: ${err.message}`));
  }
}

/** A release went out: the request that was asked for it is at work. */
export function requestIsOut(deploymentId, { from, to }) {
  const desk = changeDesk();
  const r = desk && latest(desk);
  if (waiting(r) && covers(r, to, from)) db.prepare("UPDATE change_requests SET state = 'out', deployment_id = ? WHERE id = ?").run(deploymentId, r.id);
}

/** How a release went, in the words of the register, or null while it is not known. */
function outcomeOf(dep) {
  if (!dep) return ['successful_issues', 'ISL no longer has the record of this release, so nobody can say how it went.'];
  const why = dep.breach_reason ? `: ${dep.breach_reason}` : '';
  if (dep.reverted_sha) return ['unsuccessful', `It was undone in ${short(dep.reverted_sha)}${why}.`];
  if (dep.bake_status === 'clean') return ['successful', 'It was watched after it went out, and nothing got worse.'];
  if (dep.bake_status === 'unobserved') return ['successful_issues', 'It is out, but nothing could be read of how it goes: nobody checked.'];
  if (dep.bake_status === 'breached' && dep.resolved_at) return ['successful_issues', `Something got worse after it went out${why}. A person says it is solved.`];
  return null;
}

/** Now, for who waits for an approval. */
export async function lookAtRequests() {
  const desk = changeDesk();
  mustSpeak(desk);
  return { changed: await followRequests(desk) };
}

/** What changed there comes here, and what happened here goes there. @returns how many moved on */
export const followRequests = (desk) => inTurn(async () => {
  const home = whichDb();
  let went = 0;
  const set = (r, state, note = null) => {
    if (home !== whichDb()) throw moved();
    went++;
    db.prepare('UPDATE change_requests SET state = ?, note = ?, closed_at = ? WHERE id = ?').run(state, note, state === 'closed' ? Date.now() : null, r.id);
    emit('deploy.change_request', { number: r.number, state });
  };

  // What went out without one, since the register was connected, is written there now. Where nothing goes out without an
  // approval, somebody released it against the rules: that is an emergency.
  const unwritten = db.prepare('SELECT * FROM deployments WHERE ts > ? AND undoes IS NULL AND id NOT IN (SELECT deployment_id FROM change_requests WHERE deployment_id IS NOT NULL) ORDER BY id LIMIT 5').all(desk.since);
  for (const dep of unwritten) {
    const commits = commitsBetween(dep.from_sha, dep.to_sha);
    if (!commits.length) continue;
    await openOne(desk, { commits, target: dep.to_sha, by: 'isl', type: desk.ask ? 'emergency' : desk.label, deploymentId: dep.id });
    if (home !== whichDb()) throw moved();
    went++;
  }

  for (const r of db.prepare("SELECT * FROM change_requests WHERE tracker_id = ? AND register = ? AND state <> 'closed' ORDER BY id DESC LIMIT 20").all(desk.id, registerOf(desk))) {
    const there = await serviceNow.read(desk, r.key);
    if (home !== whichDb()) throw moved();
    if (there.state === STATE.closed || (r.state === 'out' && there.state === STATE.canceled)) { set(r, 'closed'); continue; }
    if (r.state !== 'out') {
      db.prepare('UPDATE change_requests SET not_before = ?, not_after = ?, read_at = ? WHERE id = ?').run(there.from, there.until, Date.now(), r.id);
      // One that could not be sent is still where it began, and nobody refused it.
      const now = there.approved ? 'approved' : there.refused && !(r.note && there.state === STATE.new) ? 'refused' : 'asked';
      if (now !== r.state) set(r, now); else if (r.note && there.state !== STATE.new) set(r, now);
      continue;
    }
    await finish(r, there, set).catch((err) => {
      if (home !== whichDb()) throw moved();
      // The rules there are those of the company: what ISL may not close is closed by a person.
      db.prepare('UPDATE change_requests SET note = ? WHERE id = ?').run(`ServiceNow did not accept it: ${err.message}`, r.id);
      lg.warn(`${r.number}: ${err.message}`);
    });
  }
  return went;

  async function finish(r, there, close) {
    const dep = db.prepare('SELECT * FROM deployments WHERE id = ?').get(r.deployment_id);
    const how = outcomeOf(dep);
    if (there.state < STATE.implement && !there.approved) { // released before anybody approved it
      const note = 'it is out, and nobody has approved it there yet: it can be closed only after that';
      if (r.note !== note) { await serviceNow.note(desk, r.key, `Released to ${BASE_BRANCH} in ${short(r.up_to)}, before the approval.`); if (home === whichDb()) db.prepare('UPDATE change_requests SET note = ? WHERE id = ?').run(note, r.id); }
      return;
    }
    if (there.state === STATE.scheduled) await serviceNow.move(desk, r.key, STATE.implement, { work_notes: `Released to ${BASE_BRANCH} in ${short(dep?.to_sha ?? r.up_to)}.` });
    if (!how) return;
    if (!desk.close) { await serviceNow.note(desk, r.key, how[1]); close(r, 'closed'); return; }
    if (there.state < STATE.review) await serviceNow.move(desk, r.key, STATE.review);
    await serviceNow.move(desk, r.key, STATE.closed, { close_code: how[0], close_notes: how[1] });
    close(r, 'closed');
  }
});

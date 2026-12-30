import { bus, emit } from '../bus.js';
import { ACTIVE_PROJECT_ID, projectDbPath, TEAM_OF } from '../config.js';
import { controller } from '../core/controller.js';
import { notify } from '../db_iteration.js';
import { doPart } from '../iteration/campaignPart.js';
import { log } from '../logger.js';
import { openDatabase } from '../sqlite.js';
import { campaignRow, campaignRows, changeCampaign, changePart, liveCampaigns, partRow, partsOf, partState, writeCampaign } from './campaignsDb.js';
import { audit, getPlatformSetting, setPlatformSetting } from './platformDb.js';
import { getProject, listProjects } from './projects.js';
import { openReadOnly } from './projectsOverview.js';
import { can } from './rbac.js';
import { askTeam, listTeams, startTeam, stopTeam, teamsWorking } from './teams.js';
import { getUser } from './users.js';
import { ofField } from '../core/ofField.js';

/**
 * ONE PIECE OF WORK IN MANY PROJECTS.
 *
 * The same change everywhere (a library to update, a rule to follow), or one change that several projects make together:
 * the service that answers and the site that asks. A project is worked on where it is open, so each part waits for room:
 * this server gives the project a team of its own, has the work done by the rules of that project, and sends the team
 * home. Together means that no part is released until all of them are ready, and that if one cannot go out, the ones that
 * went out come back.
 *
 * All this is on the account of a person, and it is asked again at every step whether they still may: a campaign that
 * was started last month does not outlive the rights of who started it.
 */
const lg = log.for('campaign');
const EVERY = 10_000;
const MOST_PARTS = 50;
const MOST_TRIES = 6;
const MINUTE = 60_000;
const LONG = 45 * MINUTE; // the tests of a whole project may run in there
const HOUSED = 'teams.campaigns'; // the teams that were started here, to be sent home from here

const fail = (status, message) => Object.assign(new Error(message), { status });
const OVER = new Set(['done', 'failed', 'stopped']);
const TO_WORK = ['backlog.write', 'loop.run'];
const nameOf = (projectId) => getProject(projectId)?.name ?? projectId;
const told = (id) => emit('campaign.changed', { campaignId: id });

/* ------------------------------------ reading ------------------------------------ */

function stateOf(part) {
  if (!part.feature_id) return { status: 'waiting', runs: [], reason: null };
  const db = openReadOnly(part.project_id);
  if (!db) return { status: 'gone', runs: [], reason: 'The data of this project cannot be read.' };
  try { return partState(db, part.feature_id); } finally { db.close(); }
}

const SHOWN = { waiting: 'waiting', working: 'working', failed: 'failed', stopped: 'stopped' };
function shownPart(part, user, before) {
  const s = part.feature_id && part.status !== 'waiting' ? stateOf(part) : { runs: [], reason: null };
  return {
    id: part.id, projectId: part.project_id, name: nameOf(part.project_id), text: part.text,
    status: SHOWN[part.status] ?? s.status, reason: before ?? part.reason, tries: part.tries, tryAfter: part.try_after, reviewId: s.reviewId ?? null,
    runs: s.runs.map(({ id, title, status, files, additions, deletions, undone }) => ({ id, title, status, files, additions, deletions, undone: !!undone })),
    may: { read: mayIn(user, part, 'code.read'), decide: s.status === 'review' && mayIn(user, part, 'review.decide'), work: mayIn(user, part, 'loop.run'), release: mayIn(user, part, 'deploy.promote'), undo: mayIn(user, part, 'deploy.revert') },
  };
}
const mayIn = (user, part, capability) => can(part.project_id, user, capability);
const READY = new Set(['landed', 'nothing', 'released']);

const AFTER = 'It comes after one that failed.';

/** What went wrong, by project: the ones this person may not look at have no name and no reason. */
const notes = (list) => (list.length ? JSON.stringify(list) : null);
function wentWrong(c, user) {
  const list = JSON.parse(c.reason || '[]').flatMap(({ project, text, stuck }) => {
    if (!user || !mayIn(user, { project_id: project }, 'project.read')) return [stuck ? 'In a project you may not see, the change went out and could not be taken back.' : 'In a project you may not see, something went wrong.'];
    return [...(stuck ? [`${nameOf(project)}: It went out and could not be taken back.`] : []), `${nameOf(project)}: ${text}`];
  });
  return [...new Set(list)].join(' · ') || null;
}

/** A person sees the parts in the projects they may look at. Of the others, only how many there are. */
function shownCampaign(c, user) {
  const all = partsOf(c.id);
  const seen = all.filter((p) => mayIn(user, p, 'project.read'));
  if (!seen.length) return null;
  const broke = seen.find((p) => p.status === 'failed');
  const parts = seen.map((p) => shownPart(p, user, broke && p.status === 'stopped' && p.reason === AFTER ? `It comes after ${nameOf(broke.project_id)}, which failed.` : null));
  const everywhere = (capability) => all.every((p) => mayIn(user, p, capability));
  const ended = all.every((p) => OVER.has(p.status));
  const have = (...statuses) => parts.some((p) => statuses.includes(p.status));
  const live = c.status === 'open' || c.status === 'paused';
  return {
    id: c.id, title: c.title, description: c.description, together: !!c.together, inTurn: !!c.in_turn, priority: c.priority,
    status: c.status, reason: wentWrong(c, user), ended, createdAt: c.created_at, endedAt: c.ended_at, by: getUser(c.by_user)?.name ?? null,
    parts, hidden: all.length - seen.length,
    may: {
      steer: live && !ended && everywhere('loop.run'),
      again: live && have('failed', 'rejected') && everywhere('loop.run'),
      // Together: all of them or nothing. Otherwise, the ones that are ready.
      release: live && (c.together ? ended && parts.length === all.length && parts.every((p) => READY.has(p.status)) && have('landed') : have('landed')) && everywhere('deploy.promote'),
      undo: ['open', 'paused', 'stopped', 'released'].includes(c.status) && have('landed', 'review', 'rejected', 'released') && everywhere('deploy.revert'),
      separate: !!c.together && ['open', 'paused', 'stopped'].includes(c.status) && everywhere('deploy.promote'),
    },
  };
}
/** With the projects this person can start one in. */
export const listCampaigns = (user) => ({
  campaigns: campaignRows().map((c) => shownCampaign(c, user)).filter(Boolean),
  projects: listProjects().filter((p) => !p.archived && !mayNot(user, p.id, ['project.read', ...TO_WORK])).map((p) => ({ id: p.id, name: p.name })),
});

function mine(user, id) {
  const c = campaignRow(id);
  const shown = c && shownCampaign(c, user);
  if (!shown) throw fail(404, 'This campaign is not there.');
  return { c, shown };
}
function allowed(user, id, what, why) {
  const { c, shown } = mine(user, id);
  if (!shown.may[what]) throw fail(409, why);
  return c;
}
const after = (user, c, action, detail) => {
  audit(`campaign.${action}`, { actor: user.email, target: c.title, detail: { campaign: c.id, ...detail } });
  told(c.id);
  goOnSoon();
  return shownCampaign(campaignRow(c.id), user);
};

/* ------------------------------------ what a person asks ------------------------------------ */

const text = (v, most) => String(v ?? '').trim().slice(0, most);

export function startCampaign(user, body = {}) {
  const title = text(body.title, 160);
  if (title.length < 4) throw ofField('title', fail(400, 'Say in a few words what has to be done.'));
  const asked = Array.isArray(body.parts) ? body.parts : [];
  const parts = [...new Map(asked.map((p) => [String(p?.projectId ?? ''), { projectId: String(p?.projectId ?? ''), text: text(p?.text, 2000) }])).values()];
  if (!parts.length) throw fail(400, 'Choose the projects.');
  if (parts.length > MOST_PARTS) throw fail(400, `At most ${MOST_PARTS} projects in one campaign.`);
  const together = body.together === true;
  if (together && parts.length < 2) throw fail(400, 'A change made together needs at least two projects.');
  for (const p of parts) {
    const project = getProject(p.projectId);
    if (!project || !can(p.projectId, user, 'project.read')) throw fail(404, `Unknown project: ${p.projectId}`);
    if (project.archived) throw fail(409, `${project.name} is archived: bring it back first.`);
    const why = mayNot(user, p.projectId, TO_WORK);
    if (why) throw fail(403, `${project.name}: ${why}`);
  }
  const priority = Math.min(100, Math.max(1, Math.round(Number(body.priority) || 80)));
  const id = writeCampaign({ title, description: text(body.description, 6000), together, inTurn: body.inTurn === undefined ? together : body.inTurn === true, priority, by: user.id, parts });
  return after(user, campaignRow(id), 'started', { projects: parts.map((p) => p.projectId), together });
}

/** pause | resume | stop: the run that is going on ends by itself, no new one begins. */
export function steerCampaign(user, id, how) {
  const c = allowed(user, id, 'steer', 'There is nothing to steer here.');
  if (how === 'pause') changeCampaign(c.id, { status: 'paused' });
  else if (how === 'resume') changeCampaign(c.id, { status: 'open', reason: null });
  else {
    changeCampaign(c.id, { status: 'stopped', ended_at: Date.now() });
    for (const p of partsOf(c.id).filter((x) => !OVER.has(x.status))) setAside(p, 'stopped', null);
  }
  return after(user, c, { pause: 'paused', resume: 'resumed', stop: 'stopped' }[how]);
}

/** The parts that failed are tried again, as if it were the first time. One that a person refused is undone first. */
export function tryAgain(user, id) {
  const c = allowed(user, id, 'again', 'No part of this campaign failed.');
  const refused = partsOf(c.id).filter((x) => x.status === 'done' && stateOf(x).status === 'rejected');
  if (refused.some((p) => mayNot(user, p.project_id, toUndo(stateOf(p))))) throw fail(403, 'A change that was refused is undone before it is done again, and you may not undo it in every project.');
  for (const p of refused) changePart(p.id, { status: 'waiting', reason: null, tries: 0, try_after: null, told_json: null, again_by: user.id });
  for (const p of partsOf(c.id).filter((x) => x.status === 'failed' || x.status === 'stopped')) { // and the ones that were stopped because of them
    inProject(p, "UPDATE features SET status = 'pending', failures = 0 WHERE (id = ?1 OR parent_id = ?1) AND status = 'deferred'");
    changePart(p.id, { status: 'waiting', reason: null, tries: 0, try_after: null, ...(stateOf(p).status === 'gone' ? { feature_id: null } : {}) });
  }
  changeCampaign(c.id, { status: 'open', ended_at: null, reason: null });
  return after(user, c, 'tried_again');
}

/** From now on each project releases its own part when it wants. */
export function separateCampaign(user, id) {
  const c = allowed(user, id, 'separate', 'The parts of this campaign are not tied together.');
  changeCampaign(c.id, { together: 0 });
  return after(user, c, 'separated');
}

export function askRelease(user, id) {
  const c = allowed(user, id, 'release', 'This campaign is not ready to be released.');
  changeCampaign(c.id, { status: 'releasing', asked_by: user.id, reason: null, ended_at: null });
  return after(user, c, 'release_asked');
}

export function askUndo(user, id) {
  const { c, shown } = mine(user, id);
  if (!shown.may.undo) throw fail(409, 'There is nothing to undo here.');
  if (partsOf(c.id).some((p) => stateOf(p).onMain && !mayIn(user, p, 'deploy.promote'))) throw fail(403, 'Taking a change off the main branch needs the right to release.');
  for (const p of partsOf(c.id).filter((x) => !OVER.has(x.status))) setAside(p, 'stopped', null);
  changeCampaign(c.id, { status: 'undoing', asked_by: user.id, reason: null, ended_at: null });
  return after(user, c, 'undo_asked');
}

function onePart(user, id, partId) {
  const { c, shown } = mine(user, id);
  const part = shown.parts.find((p) => p.id === Number(partId));
  if (!part) throw fail(404, 'This campaign is not there.');
  return { c, part };
}

/** What one part changed, and why it waits for a person. */
export function readPart(user, id, partId) {
  const { part } = onePart(user, id, partId);
  if (!part.may.read) throw fail(403, 'Your role in this project does not let you read its code.');
  const db = openReadOnly(part.projectId);
  if (!db) throw fail(404, 'The data of this project cannot be read.');
  try {
    const diff = part.runs.filter((r) => !r.undone).map((r) => db.prepare('SELECT diff FROM iterations WHERE id = ?').get(r.id)?.diff || '').join('\n');
    const review = part.reviewId && db.prepare('SELECT status, risk, reasons, decision_note AS note, decided_by AS decidedBy FROM review_queue WHERE id = ?').get(part.reviewId);
    return { diff, review: review ? { ...review, reasons: JSON.parse(review.reasons || '[]') } : null };
  } finally { db.close(); }
}

export async function decidePart(user, id, partId, { verdict, note } = {}) {
  const { c, part } = onePart(user, id, partId);
  if (part.status !== 'review') throw fail(409, 'Nothing waits for a decision here.');
  if (!part.may.decide) throw fail(403, 'your role in this project cannot decide reviews');
  return hold(part.projectId, async () => {
    await open(part.projectId, user, { now: true });
    const r = await ask(part.projectId, 'decide', { reviewId: part.reviewId, verdict: verdict === 'approve' ? 'approve' : 'reject', note: text(note, 4000), by: user.email, asPersonId: user.id });
    return { ...r, campaign: after(user, c, 'decided', { project: part.projectId, verdict: r.status }) };
  });
}

/* ------------------------------------ going on ------------------------------------ */

/** Why this person may not do this there, or null. */
function mayNot(user, projectId, capabilities) {
  if (!user || user.status !== 'active') return 'whoever asked for this has no account any more.';
  const missing = capabilities.find((x) => !can(projectId, user, x));
  return missing ? 'whoever asked for this may not do it in this project.' : null;
}

/** What taking the work of a part away takes: what is on the main branch comes off with a release. */
const toUndo = ({ onMain }) => ['deploy.revert', ...(onMain ? ['deploy.promote'] : [])];

/** A small change in the data of a project that may not be open. */
function inProject(part, sql) {
  if (!part.feature_id) return;
  const db = openDatabase(projectDbPath(part.project_id));
  try { db.prepare(sql).run(part.feature_id); } catch (e) { lg.warn(`${part.project_id}: ${e.message}`); } finally { db.close(); }
}
/** Its entry does not stay in the backlog as if somebody were going to do it. */
function setAside(part, status, reason) {
  inProject(part, "UPDATE features SET status = 'deferred' WHERE (id = ?1 OR parent_id = ?1) AND status = 'pending'");
  changePart(part.id, { status, reason });
}

const later = (part, reason, ms) => changePart(part.id, { status: 'waiting', reason, try_after: Date.now() + ms });
const isOpen = (projectId) => projectId === ACTIVE_PROJECT_ID || listTeams().some((t) => t.id === projectId && t.state === 'up');
const works = (projectId) => (projectId === ACTIVE_PROJECT_ID ? controller.running : teamsWorking().includes(projectId));
const ask = (projectId, what, args, within) => (projectId === ACTIVE_PROJECT_ID ? doPart(what, args) : askTeam(projectId, what, args, within));

const housed = () => getPlatformSetting(HOUSED, []) || [];
/** Whoever opens the project by hand keeps it: it is not sent home from here any more. */
export const keepTeam = (projectId) => { if (housed().includes(projectId)) setPlatformSetting(HOUSED, housed().filter((x) => x !== projectId)); };

/** While this lasts, the team of the project is not sent home by somebody else who needs its place. */
const held = new Map();
async function hold(projectId, work) {
  held.set(projectId, (held.get(projectId) ?? 0) + 1);
  try { return await work(); } finally { if (held.get(projectId) > 1) held.set(projectId, held.get(projectId) - 1); else held.delete(projectId); }
}

/**
 * The project is open somewhere, with a team of its own when needed. Throws when there is no room. For what cannot wait
 * (`now`), a team that was opened from here and is doing nothing leaves its place.
 */
async function open(projectId, by, { now = false } = {}) {
  await leaving.get(projectId);
  if (isOpen(projectId)) return;
  if (listTeams().some((t) => t.id === projectId)) throw fail(503, 'The team of this project is starting.');
  setPlatformSetting(HOUSED, [...new Set([...housed(), projectId])]); // before it starts: it is told not to go on with a loop of its own
  try { await startTeam(projectId, by.email); } catch (e) {
    if (listTeams().some((t) => t.id === projectId)) throw e;
    keepTeam(projectId);
    const idle = now && e.full && listTeams().find((t) => housed().includes(t.id) && !held.has(t.id) && !works(t.id));
    if (!idle) throw e;
    await goHome(idle.id);
    await open(projectId, by, { now });
  }
}

const leaving = new Map(); // project → until its team has gone
function goHome(id) {
  keepTeam(id);
  const gone = stopTeam(id, 'isl').catch((e) => lg.warn(`${id}: ${e.message}`)).finally(() => leaving.delete(id));
  leaving.set(id, gone);
  return gone;
}

/** The teams nobody needs any more go home. */
async function sendHome() {
  const needed = new Set(liveCampaigns().flatMap((c) => (c.status === 'open' ? partsOf(c.id).filter((p) => !OVER.has(p.status)) : partsOf(c.id))).map((p) => p.project_id));
  const at = new Set(listTeams().map((t) => t.id));
  for (const id of housed()) {
    if (!at.has(id)) { keepTeam(id); continue; }
    if (!needed.has(id) && !held.has(id) && !works(id)) await goHome(id);
  }
}

/** What the agents read: the whole, their part of it, and what the others have done already. */
function brief(c, part, before) {
  const lines = [c.description];
  if (part.text) lines.push(`In this project: ${part.text}`);
  if (part.refused) lines.push(`It was done once and a person refused it: ${part.refused}`);
  const tales = before.map((p) => ({ name: nameOf(p.project_id), ...JSON.parse(p.told_json || 'null') })).filter((x) => x.done);
  if (c.together) lines.push(`This is one part of a change made in ${partsOf(c.id).length} projects, released together. Do only the part of this project.`);
  if (c.together && tales.length) {
    lines.push('Already done in the others:', ...tales.map((x) => [`- ${x.name}`, ...x.done.map((d) => `  ${d}`), ...(x.changed.length ? ['  What others can use changed:', ...x.changed.map((d) => `    ${d}`)] : [])].join('\n')));
  }
  return lines.filter(Boolean).join('\n\n').slice(0, 12_000);
}

async function partOn(c, part, before) {
  const by = getUser(c.by_user);
  const id = part.project_id;
  const project = getProject(id);
  if (!project || project.archived) return setAside(part, 'failed', 'This project is not among the ones at work any more.');
  const refused = mayNot(by, id, TO_WORK);
  if (refused) return setAside(part, 'failed', refused);

  if (part.feature_id) {
    const s = stateOf(part);
    if (part.again_by) return doAgain(c, part, s);
    // Until there is a plan nothing says which entry a run is for: what goes on after this began it is its own.
    if (works(id) && (s.status === 'working' || (s.status === 'waiting' && part.status === 'working'))) { if (part.status !== 'working') changePart(part.id, { status: 'working', reason: null }); return undefined; }
    if (s.status === 'gone' || s.status === 'failed') return changePart(part.id, { status: 'failed', reason: s.reason || 'It was tried several times, and it did not work.' });
    if (s.status !== 'waiting' && s.status !== 'working') {
      const tale = c.together && isOpen(id) ? await ask(id, 'tell', { featureId: part.feature_id }, LONG).catch(() => null) : null;
      return changePart(part.id, { status: 'done', reason: null, told_json: JSON.stringify(tale) });
    }
    if (part.tries >= MOST_TRIES) return setAside(part, 'failed', s.reason || 'It was tried several times, and it did not work.');
    if (s.reason && part.reason !== s.reason) changePart(part.id, { reason: s.reason });
  }

  try { await open(id, by); } catch (e) { return later(part, e.message, EVERY); }
  if (works(id)) return later(part, 'Another run is going on in this project.', EVERY);
  let featureId = part.feature_id;
  if (!featureId) {
    ({ featureId } = await ask(id, 'begin', { title: c.title, description: brief(c, part, before), priority: c.priority }));
    changePart(part.id, { feature_id: featureId });
  }
  const r = await ask(id, 'work', { featureId, asPersonId: by.id });
  if (r.busy) return later(part, 'Another run is going on in this project.', EVERY);
  if (r.refused) return later(part, r.refused, 10 * MINUTE);
  return changePart(part.id, { status: 'working', reason: null, tries: part.tries + 1, try_after: null });
}

/** What a person refused is taken away, and the work begins again knowing why. It is on the account of who asked for it. */
async function doAgain(c, part, s) {
  const by = getUser(part.again_by);
  const leave = (reason) => changePart(part.id, { status: 'done', reason, again_by: null });
  if (s.status !== 'rejected') return leave(null);
  const why = mayNot(by, part.project_id, toUndo(s));
  if (why) return leave(why);
  const r = await there(part.project_id, by, 'undo', { featureId: part.feature_id, campaignId: c.id });
  if (!r.ok) return r.later ? later(part, r.reason, EVERY) : leave(r.reason);
  const db = openReadOnly(part.project_id);
  let note = null;
  try { note = db?.prepare('SELECT decision_note AS note FROM review_queue WHERE id = ?').get(s.reviewId)?.note; } finally { db?.close(); }
  return changePart(part.id, { feature_id: null, refused: note || null, try_after: null, again_by: null });
}

/** Something that must happen in a project now, wherever it is open. */
async function there(projectId, by, what, args) {
  const r = await hold(projectId, async () => {
    if (works(projectId)) return { ok: false, later: true, reason: 'Another run is going on in this project.' };
    try { await open(projectId, by, { now: true }); } catch (e) { return { ok: false, later: true, reason: e.message }; }
    return ask(projectId, what, { ...args, by: by.email, asPersonId: by.id }, LONG);
  }).catch((e) => ({ ok: false, reason: e.message }));
  await sendHomeSoon(projectId);
  return r;
}
/** In a campaign with more projects than room, one goes home before the next one comes. */
async function sendHomeSoon(projectId) {
  if (!housed().includes(projectId) || works(projectId) || held.has(projectId)) return;
  const others = liveCampaigns().some((c) => c.status === 'open' && partsOf(c.id).some((p) => p.project_id === projectId && !OVER.has(p.status)));
  if (!others) await goHome(projectId);
}

const inWords = (part, text, stuck = false) => ({ project: part.project_id, text, ...(stuck ? { stuck } : {}) });

async function releaseAll(c) {
  const by = getUser(c.asked_by);
  const parts = partsOf(c.id).map((p) => ({ part: p, state: stateOf(p).status }));
  const goes = parts.filter((p) => p.state === 'landed');
  const end = (patch) => { changeCampaign(c.id, patch); finished(c); };
  const refused = goes.map(({ part }) => [part, mayNot(by, part.project_id, ['deploy.promote'])]).find(([, why]) => why);
  if (refused) return end({ status: 'open', reason: notes([inWords(...refused)]) });
  const late = c.together && parts.find((p) => !READY.has(p.state));
  if (late) return end({ status: 'open', reason: notes([inWords(late.part, 'it is not ready.')]) });

  const args = (part) => ({ featureId: part.feature_id, campaignId: c.id });
  const wrong = [];
  const ready = [];
  for (const { part } of goes) {
    const r = await there(part.project_id, by, 'prepare', args(part));
    if (r.ok) ready.push({ part, ...r }); else wrong.push(inWords(part, r.reason));
    if (wrong.length && c.together) break;
  }
  const out = [];
  if (!(wrong.length && c.together)) {
    for (const m of ready.filter((x) => !x.nothing)) {
      const r = await there(m.part.project_id, by, 'release', { ...args(m.part), tip: m.tip, branch: m.branch });
      m.gone = true;
      if (r.ok) out.push(m); else wrong.push(inWords(m.part, r.reason));
      if (wrong.length && c.together) break;
    }
  }
  for (const m of ready.filter((x) => x.branch && !x.gone)) await there(m.part.project_id, by, 'drop', { branch: m.branch });
  const all = c.together || parts.every((p) => READY.has(p.state)); // the ones that were not ready can follow
  if (!wrong.length) return end({ status: all ? 'released' : 'open', reason: null, ended_at: Date.now() });
  if (!c.together) return end({ status: 'open', reason: notes(wrong) });

  const stuck = [];
  for (const m of out.reverse()) {
    const back = await there(m.part.project_id, by, 'takeBack', args(m.part));
    if (!back.ok) stuck.push(inWords(m.part, back.reason, true));
  }
  if (stuck.length) lg.error(`"${c.title}": released only in part: ${notes(stuck)}`);
  return end({ status: 'open', reason: notes([...wrong, ...stuck]) });
}

async function undoAll(c) {
  const by = getUser(c.asked_by);
  const wrong = [];
  // The last one first: what it needed is taken away after it.
  for (const part of partsOf(c.id).filter((p) => p.feature_id).reverse()) {
    const s = stateOf(part);
    if (!s.runs.some((r) => r.sha && !r.undone)) continue;
    const why = mayNot(by, part.project_id, toUndo(s));
    const r = why ? { ok: false, reason: why } : await there(part.project_id, by, 'undo', { featureId: part.feature_id, campaignId: c.id });
    if (!r.ok) wrong.push(inWords(part, r.reason));
  }
  changeCampaign(c.id, { status: wrong.length ? 'stopped' : 'undone', reason: notes(wrong), ended_at: Date.now() });
  finished(c);
}

/** Said to who started it: they may be looking at another project, or at nothing. */
function finished(c) {
  const now = campaignRow(c.id);
  const failed = partsOf(c.id).filter((p) => p.status === 'failed').length;
  const waits = now.status === 'open' && partsOf(c.id).some((p) => p.status === 'done' && stateOf(p).status === 'review');
  const how = { released: 'was released', undone: 'was undone', stopped: 'was stopped' }[now.status] ?? (now.reason ? 'needs you' : failed ? 'ended, and not everywhere' : waits ? 'is done, and waits to be approved' : 'is ready in every project');
  try { notify({ kind: 'campaign', severity: now.reason || failed ? 'warn' : 'info', title: `"${c.title}" ${how}`.slice(0, 200), body: wentWrong(now, getUser(now.by_user)), link: 'campaigns', forUser: now.by_user }); } catch { /* no project open */ }
  audit('campaign.ended', { actor: 'isl', target: c.title, detail: { campaign: c.id, status: now.status, reason: now.reason } });
}

const doing = new Set();
function alone(key, campaignId, work) {
  if (doing.has(key)) return;
  doing.add(key);
  work().catch((e) => { lg.warn(`${key}: ${e.message}`); if (key.startsWith('part:')) later(partRow(Number(key.slice(5))), e.message, MINUTE); })
    .finally(() => { doing.delete(key); told(campaignId); });
}

/** One look at everything there is to do. What takes time goes on by itself. */
export async function goOn() {
  for (const c of liveCampaigns()) {
    if (c.status === 'releasing' || c.status === 'undoing') { alone(`all:${c.id}`, c.id, () => (c.status === 'releasing' ? releaseAll(c) : undoAll(c))); continue; }
    const parts = partsOf(c.id);
    if (parts.every((p) => OVER.has(p.status))) {
      changeCampaign(c.id, { ended_at: Date.now() });
      finished(c);
      told(c.id);
      continue;
    }
    for (const [i, p] of parts.entries()) {
      if (OVER.has(p.status) && !(c.in_turn && p.status === 'failed')) continue;
      if (p.status === 'failed') { // what comes after may need it
        for (const rest of parts.slice(i + 1).filter((x) => !OVER.has(x.status))) setAside(rest, 'stopped', AFTER);
        told(c.id);
        break;
      }
      if (!(p.try_after > Date.now())) alone(`part:${p.id}`, c.id, () => hold(p.project_id, () => partOn(c, partRow(p.id), parts.slice(0, i))));
      if (c.in_turn) break;
    }
  }
  if (![...doing].some((k) => k.startsWith('all:'))) await sendHome();
}

let timer = null;
let looking = false;
const look = async () => { if (looking) return; looking = true; try { await goOn(); } catch (e) { lg.warn(e.message); } finally { looking = false; } };
const goOnSoon = () => { if (timer) setImmediate(look); };
export function startCampaigns() {
  if (TEAM_OF || timer) return;
  timer = setInterval(look, EVERY);
  timer.unref();
  bus.on('event', (e) => { if (e?.type === 'iteration.finished' || e?.type === 'team.changed') goOnSoon(); });
}

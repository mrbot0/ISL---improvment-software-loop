import { fork } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { emit } from '../bus.js';
import { ACTIVE_PROJECT_ID, AGENTS_ROOT, TEAM_KEY, TEAM_OF } from '../config.js';
import { log } from '../logger.js';
import { normalPath } from './accessPolicy.js';
import { audit, getPlatformSetting, setPlatformSetting, takeLateRows } from './platformDb.js';
import { getProject, teamsWanted } from './projects.js';
import { isKept } from './undo.js';

/**
 * MORE PROJECTS AT WORK TOGETHER.
 *
 * One server has one project open: its database, its folder, its loop are the same for every module. So a second
 * project gets a second server, a process started and kept alive by this one, that opens that project and nothing else.
 * It listens on this computer only and answers only to this server, which passes it what a page showing that project
 * asks. Who may do what is decided over there, by the same rules, on the same accounts.
 *
 * What is about ISL and not about a project (accounts, backups, the list of the projects, turning off) stays here.
 */
const lg = log.for('teams');
const SERVER = process.env.ISL_SERVER_ENTRY || path.join(AGENTS_ROOT, 'src/server.js');
const MOST = () => { const n = Number(process.env.ISL_MAX_TEAMS); return Number.isInteger(n) && n >= 0 ? n : 2; };
const UP_WITHIN = 90_000;
const LEAVE_WITHIN = 6_000;
const KEY = 'x-isl-team-key';
const teams = new Map(); // project → { child, port, key, state: 'starting'|'up', working, falls, leaving }
let closing = false;

const no = (status, message, more) => Object.assign(new Error(message), { status, ...more });
const RUNNING = 'A run is going on in that project. Stop it first.';

/* ------------------------------------ whose folder ------------------------------------ */

const real = (p) => { let r = path.resolve(p); try { r = fs.realpathSync.native(r); } catch { /* it is not there now */ } return process.platform === 'win32' ? r.toLowerCase() : r; };
const inside = (a, b) => a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
/** Two teams in one folder would write on the same branch. */
export function sharesFolder(project, ids) {
  const mine = real(project.codePath);
  return ids.filter((id) => id !== project.id).map(getProject).find((p) => p && (inside(real(p.codePath), mine) || inside(mine, real(p.codePath)))) ?? null;
}

/* ------------------------------------ their processes ------------------------------------ */

const told = (id) => { const t = teams.get(id); return { id, state: t?.state ?? 'starting', working: !!t?.working }; };
/** The projects with a team of their own, besides the one this server has open. */
export const listTeams = () => teamsWanted().map(told);
const announce = (id) => emit('team.changed', { projectId: id, state: teams.get(id)?.state ?? 'gone' });

function launch(id, falls = []) {
  const t = { state: 'starting', working: false, port: null, key: randomBytes(24).toString('hex'), falls, leaving: false, asked: new Map() };
  teams.set(id, t);
  t.child = fork(SERVER, [], { cwd: AGENTS_ROOT, env: { ...process.env, ISL_TEAM_OF: id, ISL_TEAM_KEY: t.key, ...((getPlatformSetting('teams.campaigns', []) || []).includes(id) ? { ISL_TEAM_QUIET: '1' } : {}) }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'], windowsHide: true });
  t.up = new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(no(504, 'The team of this project did not start in time.')), UP_WITHIN);
    t.child.on('message', (m) => {
      if (m?.up) { Object.assign(t, { port: m.up, state: 'up' }); clearTimeout(late); resolve(); announce(id); }
      if (typeof m?.working === 'boolean' && m.working !== t.working) { t.working = m.working; announce(id); }
      if (m?.answered) t.asked.get(m.answered)?.(m);
    });
    t.gone = new Promise((left) => {
      const over = (why) => { clearTimeout(late); reject(no(502, 'The team of this project could not start. The reason is in the log of ISL.')); for (const answer of t.asked.values()) answer({ error: 'The team of this project stopped before it answered.' }); left(); ended(id, t, why); };
      t.child.once('exit', (code, signal) => over(signal || `code ${code}`));
      t.child.once('error', (err) => over(err.message));
    });
  });
  t.up.catch(() => { /* told to whoever asked for it */ });
  return t;
}

/** It must stay up like this server does: it starts again, more slowly when it falls again and again. */
function ended(id, t, why) {
  if (teams.get(id) !== t) return;
  teams.delete(id);
  announce(id);
  takeLateRows();
  if (closing || t.leaving || !teamsWanted().includes(id)) return;
  const falls = [...t.falls.filter((at) => Date.now() - at < 60_000), Date.now()];
  lg.warn(`the team of ${id} stopped (${why}): it is started again`);
  setTimeout(() => { if (!closing && !teams.has(id) && teamsWanted().includes(id)) launch(id, falls); }, falls.length > 4 ? 30_000 : 2_000).unref();
}

async function dismiss(id, forGood = false) {
  const t = teams.get(id);
  if (!t) return;
  t.leaving = true;
  try { t.child.send({ leave: true, forGood }); } catch { /* it is going away by itself */ }
  const late = setTimeout(() => t.child.kill(), LEAVE_WITHIN);
  await t.gone;
  clearTimeout(late);
}

/** Every team that was at work before, at the start of this server. */
export function startTeams() {
  if (TEAM_OF) return;
  const wanted = teamsWanted().filter((id) => id !== ACTIVE_PROJECT_ID && getProject(id) && !getProject(id).archived);
  setPlatformSetting('teams', wanted.filter((id, i) => !sharesFolder(getProject(id), [ACTIVE_PROJECT_ID, ...wanted.slice(0, i)])).slice(0, MOST()));
  for (const id of teamsWanted()) if (!teams.has(id)) launch(id);
}

/** Before this server goes away: nothing may still hold the databases. @param {boolean} [forGood] their loops stay off at the next start */
export async function stopTeams(forGood = false) {
  closing = true;
  await Promise.all([...teams.keys()].map((id) => dismiss(id, forGood)));
}

/** A team for this project; for one that has it already, the same team started again, with what changed in the project. */
export async function startTeam(id, by) {
  const project = getProject(id);
  if (!project) throw no(404, `Unknown project: ${id}`);
  if (project.archived) throw no(409, 'This project is archived: bring it back before you open it');
  if (id === ACTIVE_PROJECT_ID) throw no(409, 'This project is already open.');
  if (teamsWanted().includes(id)) {
    if (teams.get(id)?.working) throw no(409, RUNNING);
    await dismiss(id);
  } else {
    if (teamsWanted().length >= MOST()) throw Object.assign(no(409, `At most ${MOST()} projects can have a team of their own on this computer.`), { full: true });
    const other = sharesFolder(project, [ACTIVE_PROJECT_ID, ...teamsWanted()]);
    if (other) throw no(409, `Its folder is also the one of ${other.name}: two teams would write in the same place.`);
    setPlatformSetting('teams', [...teamsWanted(), id]);
    audit('team.started', { actor: by, target: id });
  }
  if (!teams.has(id)) launch(id);
  await teams.get(id).up;
  return told(id);
}

export async function stopTeam(id, by) {
  if (!teamsWanted().includes(id)) throw no(404, 'This project has no team of its own.');
  if (teams.get(id)?.working) throw no(409, RUNNING);
  setPlatformSetting('teams', teamsWanted().filter((x) => x !== id));
  await dismiss(id);
  audit('team.stopped', { actor: by, target: id });
  announce(id);
}

let questions = 0;
/** Has a team do something and waits for what it says. What can be asked is in `iteration/campaignPart.js`. */
export function askTeam(id, what, args, within = 60_000) {
  const t = teams.get(id);
  if (t?.state !== 'up') return Promise.reject(no(503, 'The team of this project is starting. Try again in a moment.'));
  return new Promise((resolve, reject) => {
    const n = ++questions;
    const answer = (m) => { clearTimeout(late); t.asked.delete(n); if (m.error) reject(no(m.status ?? 500, m.error)); else resolve(m.value); };
    const late = setTimeout(() => answer({ error: 'The team of this project did not answer. Try again in a moment.', status: 504 }), within);
    late.unref?.();
    t.asked.set(n, answer);
    t.child.send({ ask: n, what, args }, (err) => { if (err) answer({ error: err.message }); });
  });
}

export const teamsWorking = () => [...teams].filter(([, t]) => t.working).map(([id]) => id);

/* ------------------------------------ what is passed on ------------------------------------ */

const HERE = /^\/api\/(?:(?:auth|admin|preferences|boards|team-views|projects|languages|notifications\/devices)(?:\/|$)|control\/shutdown$)/;
const UNDO = /^\/api\/undo\/([^/]+)$/;

/** The project a page is showing, when it is not the one open here. */
export const shownBy = (req) => { const id = req.headers['x-isl-project']; return id && id !== ACTIVE_PROJECT_ID && teamsWanted().includes(id) ? id : null; };

const passOn = (req, key, from) => {
  const headers = { ...req.headers, [KEY]: key, 'x-forwarded-for': from.ip, 'x-forwarded-proto': from.protocol };
  delete headers.connection;
  return headers;
};

/** Express: what a page of another team asks goes to that team, as it is. */
export function toTheirTeam(req, res, next) {
  const id = req.headers['x-isl-project'];
  const at = normalPath(req.path);
  if (TEAM_OF || !id || id === ACTIVE_PROJECT_ID || !at.startsWith('/api/') || HERE.test(at)) return next();
  if (isKept(UNDO.exec(at)?.[1])) { delete req.headers['x-isl-project']; return next(); } // taken away here, so given back here
  if (!teamsWanted().includes(id)) return next(); // refused later, to who has signed in
  const t = teams.get(id);
  if (t?.state !== 'up') return res.status(503).json({ error: 'The team of this project is starting. Try again in a moment.' });
  const out = http.request({ host: '127.0.0.1', port: t.port, method: req.method, path: req.originalUrl, headers: passOn(req, t.key, req) }, (answer) => {
    const { connection, 'keep-alive': _, ...headers } = answer.headers;
    res.writeHead(answer.statusCode, headers);
    answer.pipe(res);
    answer.on('error', () => res.destroy());
  });
  out.on('error', () => { if (res.headersSent) res.destroy(); else res.status(502).json({ error: 'The team of this project did not answer. Try again in a moment.' }); });
  res.on('close', () => out.destroy());
  return req.pipe(out);
}

/** What a page reads about a project that is not open here any more would be about another one. */
export function refuseNoTeam(req, res, next) {
  const id = req.headers['x-isl-project'];
  if (TEAM_OF || !id || id === ACTIVE_PROJECT_ID || !/^(GET|HEAD)$/.test(req.method) || HERE.test(normalPath(req.path))) return next();
  return res.status(409).json({ error: 'This project no longer has a team of its own: open it again from Projects.', noTeam: true });
}

/** The live connection of a page of another team. @returns {boolean} whether it was one */
export function socketToTheirTeam(req, socket, head, { secure = false } = {}) {
  let id = null;
  try { id = new URL(req.url, 'http://isl').searchParams.get('project'); } catch { /* not an address: refused by who comes next */ }
  if (TEAM_OF || !id || id === ACTIVE_PROJECT_ID) return false;
  const t = teams.get(id);
  if (t?.state !== 'up') { socket.destroy(); return true; } // the page tries again
  const out = net.connect(t.port, '127.0.0.1', () => {
    const headers = { ...passOn(req, t.key, { ip: req.socket.remoteAddress, protocol: secure ? 'https' : 'http' }), connection: 'Upgrade' };
    out.write(`GET ${req.url} HTTP/1.1\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`);
    if (head.length) out.write(head);
    socket.pipe(out).pipe(socket);
  });
  const end = () => { socket.destroy(); out.destroy(); };
  for (const s of [socket, out]) s.on('error', end).on('close', end);
  return true;
}

/* ------------------------------------ in the process of a team ------------------------------------ */

/** Only the server that started this team may talk to it. */
export function fromTheMainServer(headers) {
  if (!TEAM_OF) return true;
  const given = Buffer.from(String(headers[KEY] || ''));
  const ours = Buffer.from(String(TEAM_KEY));
  return given.length === ours.length && timingSafeEqual(given, ours);
}

/** A team says where it answers and whether it is at work, does what it is asked, and leaves when it is told, or when who started it is gone. */
export function reportToMain({ port, working, leave, answer }) {
  if (!TEAM_OF) return;
  if (!process.connected) { leave(false); return; } // who started it went away while it was getting ready
  let last = null;
  const say = (m) => { if (process.connected) process.send(m, () => { /* the other side is leaving */ }); };
  const look = () => { const now = !!working(); if (now !== last) say({ working: last = now }); };
  process.on('message', (m) => {
    if (m?.leave) leave(!!m.forGood);
    if (m?.ask) Promise.resolve().then(() => answer(m.what, m.args)).then((value) => { look(); say({ answered: m.ask, value }); }, (e) => say({ answered: m.ask, error: e.message, status: e.status }));
  });
  process.on('disconnect', () => leave(false));
  say({ up: port });
  setInterval(look, 1000).unref();
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bus, emit } from '../bus.js';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { projectRoots } from '../core/projectRoots.js';
import { db, whichDb } from '../db.js';
import { whyNotRun } from '../iteration/langRunners.js';
import { log } from '../logger.js';
import { audit } from '../platform/platformDb.js';
import { isolationRequired } from '../sandbox/container.js';
import { createSandbox, git, removeWorktree, revParse } from '../sandbox/worktree.js';
import { buildInterface, filesOf, interfacesOf, pagesOf } from './looks.js';
import { openDoor, outsideAddress } from './previewDoor.js';
import { openToNetwork, serverIn, startHere } from './startServer.js';

/**
 * A CHANGE, RUNNING, WITH AN ADDRESS TO OPEN.
 *
 * A diff says what changed, and the pictures of a run how a page looks. Only the application says how it feels to use. This
 * starts a commit in a copy of its own, next to the one somebody is working on, and gives a link that whoever has it can
 * open. It lasts as long as it is used: half an hour after the last visit it is gone, and after four hours in any case.
 *
 * It never receives the credentials of this computer, so it has no real data unless the operator hands them over by name
 * (`ISL_PROJECT_ENV`). What cannot start that way is started once more as the boot check does, and the page says so.
 */
const lg = log.for('preview');
const MOST = 3, IDLE = 30 * 60_000, LONGEST = 4 * 60 * 60_000;
/** id → { key, projectId, sha, title, runId, by, state: starting|open|failed, why, note, output, port, files, used, openedAt, … } */
const all = new Map();
let door = null, opening = null, clock = null;

const bad = (message, status = 409) => Object.assign(new Error(message), { status });
const mine = () => [...all.values()].filter((p) => p.projectId === ACTIVE_PROJECT_ID);
const tell = (p) => emit('preview.changed', { state: p.state });
export const whyNotPreview = () => (isolationRequired() ? 'this project only allows isolated runs, and nobody can open what runs in a container without a network' : null);

const shown = (p) => ({
  id: p.id, commit: p.sha, title: p.title, runId: p.runId, by: p.by, state: p.state, why: p.why ?? null, note: p.note ?? null, output: p.output ?? null, parts: p.parts ?? [],
  openedAt: p.openedAt, until: Math.min(p.used + IDLE, p.openedAt + LONGEST), url: p.state === 'open' && door ? door.linkTo(p) : null,
});
export const previewsNow = () => ({ whyNot: whyNotPreview(), most: MOST, outside: !!outsideAddress(), previews: mine().map(shown).sort((a, b) => b.openedAt - a.openedAt) });

/** Start one, or give the one that is there already for the same commit. It goes on by itself: the page hears when it is ready. */
export async function openPreview({ commit, by }) {
  const no = whyNotPreview();
  if (no) throw bad(no);
  const sha = /^[0-9a-f]{7,64}$/i.test(String(commit)) ? revParse(`${commit}^{commit}`) : null;
  if (!sha) throw bad('this commit is not in the project', 404);
  const known = mine().find((p) => p.sha === sha && p.state !== 'failed');
  if (known) return shown(known);
  for (const p of mine()) if (p.sha === sha) all.delete(p.id);
  if ([...all.values()].filter((p) => p.state !== 'failed').length >= MOST) throw bad(`There are already ${MOST} previews open: close one first.`);

  const run = db.prepare('SELECT id FROM iterations WHERE commit_sha = ? ORDER BY id DESC LIMIT 1').get(sha);
  const p = {
    id: `p${crypto.randomBytes(6).toString('hex')}`, key: crypto.randomBytes(24).toString('base64url'), projectId: ACTIVE_PROJECT_ID, home: whichDb(), sha, by, runId: run?.id ?? null,
    title: git(['log', '-1', '--format=%s', sha]).trim().slice(0, 200), state: 'starting', openedAt: Date.now(), used: Date.now(),
  };
  all.set(p.id, p);
  try {
    opening ??= openDoor((id) => { const x = all.get(id); return x?.state === 'open' ? x : null; });
    const mine = await opening;
    if (!all.has(p.id)) { if (!all.size) mine.close(); throw bad('this preview is closed already'); } // another project was opened meanwhile
    door = mine;
  } catch (e) { opening = null; all.delete(p.id); throw e; }
  clock ??= setInterval(sweep, 60_000).unref();
  audit('preview.opened', { actor: by, target: sha.slice(0, 8), detail: { title: p.title } });
  tell(p);
  p.starting = start(p).catch((e) => fail(p, e.message));
  return shown(p);
}

/** The files of an interface. Pages nobody builds lie next to other things: who has the link gets the pages, not the project. */
function onlyPages(root, page) {
  const files = filesOf(pagesOf(root, page));
  if (page.built) return files;
  const others = projectRoots(root).filter((d) => d !== page.dir && (page.dir === '.' || d.startsWith(`${page.dir}/`))).map((d) => (page.dir === '.' ? d : d.slice(page.dir.length + 1)));
  const home = fs.realpathSync.native(pagesOf(root, page));
  return (rel) => {
    const file = files(rel);
    if (!file) return null;
    // Judged by where it really is: Windows gives the same file under many names.
    const at = path.relative(home, fs.realpathSync.native(file)).replace(/\\/g, '/');
    return /(^|\/)(\.|node_modules\/)/.test(at) || others.some((d) => at.startsWith(`${d}/`)) || !WEB.test(at) ? null : file;
  };
}
const WEB = /\.(?:html?|m?js|css|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp[34]|webm|ogg|wasm|webmanifest|pdf|txt|xml|map)$/i;

function fail(p, why, output = null) {
  if (!all.has(p.id)) return;
  Object.assign(p, { state: 'failed', why, output: output || null, used: Date.now() });
  lg.warn(`${p.sha.slice(0, 8)}: ${why}`);
  tell(p);
  letGo(p);
}

/** As people run it. Without what it needs, perhaps a database, it may start only as the tests start it. */
async function startFor(p, server) {
  const first = await startHere(p.dir, server, { env: { NODE_ENV: 'development', PYTHONDONTWRITEBYTECODE: '1' } });
  if (first.skipped || first.health.ok || !all.has(p.id)) return first;
  first.stop();
  await first.died;
  const second = await startHere(p.dir, server);
  if (second.health.ok) return { ...second, note: 'it starts only the way the tests start it, so what needs a database may not work' };
  second.stop();
  return first; // what it wrote the first time says more
}

async function start(p) {
  p.dir = await createSandbox([], p.sha);
  const gone = () => !all.has(p.id);
  if (p.home !== whichDb()) throw bad('another project was opened meanwhile');
  if (gone()) return letGo(p);

  const page = interfacesOf(p.dir)[0], server = serverIn(p.dir);
  if (!page && !server) return fail(p, 'there is nothing here that ISL knows how to start or build');
  const pages = !page ? null : (async () => {
    if (page.built) {
      const r = await buildInterface(p.dir, page.dir);
      if (r.refused) return { why: whyNotRun(r, 'the build of the interface') };
      if (r.exitCode !== 0) return { why: `the build of ${page.dir} fails`, output: r.output.slice(-2000) };
    }
    return { files: onlyPages(p.dir, page) };
  })();
  const [ui, app] = await Promise.all([pages, server && startFor(p, server)]);
  if (app?.stop) p.app = app;
  if (gone()) return letGo(p);

  const down = !app ? null : app.skipped ? app.detail : app.health.crashed ? `the server exited on boot (code ${app.health.exitCode})` : !app.health.ok ? 'the server started but never answered'
    : await openToNetwork(app.port) ? 'the server listens for the whole network and not for this computer only, so anybody could reach it without the key: have it listen on the address in HOST' : null;
  if (gone()) return letGo(p);
  if (ui?.why) return fail(p, ui.why, ui.output);
  // Pages in the main folder have the whole project around them: with a server, it is the server that knows what may be seen.
  const amongTheRest = page?.dir === '.' && !page.built && !!app;
  // With an interface there is something to open anyway, and it is said what is missing behind it.
  if (down && (!ui || amongTheRest)) return fail(p, down, app.output?.());
  if (down) { p.app?.stop(); p.app = null; }
  Object.assign(p, { state: 'open', files: amongTheRest ? null : ui?.files ?? null, port: down ? null : app?.port ?? null, note: down ?? app?.note ?? null, output: down ? app.output?.() ?? null : null, parts: [ui && 'interface', app && !down && 'server'].filter(Boolean), used: Date.now() });
  p.app?.died.then((code) => { if (p.state === 'open' && all.has(p.id)) fail(p, `the application stopped by itself (code ${code})`, p.app.output()); });
  tell(p);
}

/** Stop what runs and throw the copy away. */
async function letGo(p) {
  p.app?.stop();
  await p.app?.died; // on Windows a file is held until the program is gone
  const { dir } = p;
  p.dir = null;
  if (dir) await removeWorktree(dir).catch((e) => lg.warn(e.message));
}

export async function closePreview(id, { by }) {
  const p = mine().find((x) => x.id === id);
  if (!p) throw bad('this preview is closed already', 404);
  audit('preview.closed', { actor: by, target: p.sha.slice(0, 8) });
  const wait = p.state !== 'starting', ended = end(p);
  if (wait) await ended;
  return previewsNow();
}
const leaving = new Set(); // closed for the page, and still putting things away
function end(p) {
  all.delete(p.id);
  tell({ state: 'closed' });
  if (!all.size) { door?.close(); door = opening = null; clearInterval(clock); clock = null; }
  // One that is still starting finds out by itself, and only then is there something to stop.
  const job = Promise.resolve(p.state === 'starting' ? p.starting : letGo(p)).finally(() => leaving.delete(job));
  leaving.add(job);
  return job;
}
/** Those nobody uses any more. */
export function sweep(now = Date.now()) {
  const none = !!whyNotPreview(); // the rule can arrive while some are open
  return Promise.all([...all.values()].filter((p) => p.state !== 'starting' && (none || now > p.used + IDLE || now > p.openedAt + LONGEST)).map(end));
}
// Nobody sees those of a project that is not open, so nobody could close them.
bus.on('project.activated', () => { for (const p of all.values()) if (p.projectId !== ACTIVE_PROJECT_ID) end(p); });
/** ISL is leaving: nothing of this may stay behind. */
export const closePreviews = () => { [...all.values()].forEach(end); return Promise.all(leaving); };

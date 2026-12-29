import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { compareIn, findBrowser, openBrowser } from '../core/browser.js';
import { getDetected } from '../core/models.js';
import { placeOf } from '../core/modelPlace.js';
import { classifyHost, remoteHostOf } from '../core/egress.js';
import { projectRoots } from '../core/projectRoots.js';
import { ollama } from '../config.js';
import { db, getSetting, registerSchema, setSetting } from '../db.js';
import { log } from '../logger.js';
import { isolationRequired, runVerification } from '../sandbox/container.js';
import { createSandbox, removeWorktree, run } from '../sandbox/worktree.js';
import { whyNotRun } from '../iteration/langRunners.js';
import { measurePage, tell } from './measurePage.js';

/**
 * LOOKING AT THE SCREEN.
 *
 * An interface can pass every test and be empty, cut in half on a phone, or grey on grey. So the pages are built, opened
 * in the browser of this machine and photographed, before a change and after it: a person sees the two side by side, and
 * the agents that work on the interface get what the browser measured, and the picture itself when their model has eyes.
 *
 * The pages open alone, without the server behind them: what they show is what they show when nobody answers.
 */
const lg = log.for('looks');
const WIDTHS = [{ width: 1280, height: 800 }, { width: 390, height: 844, phone: true }];
const PAGES = 'look.pages';
const MOST_PAGES = 5;
export const INTERFACE = /\.(?:jsx|tsx|vue|svelte|astro|css|scss|sass|less|html?)$/i;
const OUT = '.isl-look';

registerSchema(() => db.exec(`
  CREATE TABLE IF NOT EXISTS looks (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    ts           INTEGER NOT NULL,
    iteration_id INTEGER,            -- the run that left the page like this
    commit_sha   TEXT,               -- the commit that looks like this
    app          TEXT NOT NULL,
    page         TEXT NOT NULL,
    width        INTEGER NOT NULL,
    blank        INTEGER NOT NULL DEFAULT 0,
    problems     TEXT NOT NULL,      -- JSON
    changed      REAL,               -- share of the points that are not as before
    png          BLOB NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_looks_commit ON looks(commit_sha);
  CREATE INDEX IF NOT EXISTS idx_looks_run ON looks(iteration_id);`));

/* ------------------------------- which pages ------------------------------- */

export function pagesToLookAt() { try { const p = JSON.parse(getSetting(PAGES, '[]')); return p.length ? p : ['/']; } catch { return ['/']; } }
export function setPagesToLookAt(list) {
  const pages = [...new Set([list].flat().map((p) => String(p).trim()).filter(Boolean))];
  if (pages.length > MOST_PAGES) throw Object.assign(new Error(`At most ${MOST_PAGES} pages.`), { status: 400 });
  // The rest of an address that begins with two bars is another site.
  if (pages.some((p) => !/^\/(?![/\\])[^\s\\]*$/.test(p) || p.length > 200)) throw Object.assign(new Error('Write each page as it is in the address, from the first bar on: /settings'), { status: 400 });
  setSetting(PAGES, JSON.stringify(pages));
  return pagesToLookAt();
}

const has = (...p) => fs.existsSync(path.join(...p));
const vite = (root, dir) => path.join(root, dir, 'node_modules', 'vite', 'bin', 'vite.js');
/** The interfaces ISL can open: those built with Vite, and the pages that need no building. */
export function interfacesOf(root) {
  const built = projectRoots(root).filter((d) => fs.existsSync(vite(root, d)) && has(root, d, 'index.html')).map((dir) => ({ dir, built: true }));
  const plain = ['.', 'public', 'site', 'www'].filter((d) => !built.some((b) => b.dir === d) && has(root, d, 'index.html'))
    .filter((d) => !/<script[^>]+src=["'][^"']+\.(?:jsx|tsx?|vue)["']/i.test(fs.readFileSync(path.join(root, d, 'index.html'), 'utf8')));
  return [...built, ...plain.map((dir) => ({ dir, built: false }))];
}

/** The folder with the pages of one, once it is built. */
export const pagesOf = (root, { dir, built }) => path.join(root, dir, built ? OUT : '');
/** Build one with its own tool, in a folder of its own. */
export function buildInterface(root, app, { timeoutMs = 240_000 } = {}) {
  return runVerification({ worktree: root, projectDir: app, command: process.execPath, args: [vite(root, app), 'build', '--outDir', OUT, '--emptyOutDir', '--logLevel', 'error'], language: 'javascript', timeoutMs }, run);
}
export const dropBuilds = (root) => { for (const { dir } of interfacesOf(root)) fs.rmSync(path.join(root, dir, OUT), { recursive: true, force: true }); };

/** Why nothing can be looked at here, or null. */
export function whyNotLook(root) {
  if (isolationRequired()) return 'the code of a change runs only in a container, and the browser is on this machine';
  if (!findBrowser()) return 'there is no Edge, Chrome or Chromium on this machine';
  return interfacesOf(root).length ? null : 'no interface that ISL knows how to open';
}

/* -------------------------------- the pages -------------------------------- */

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
/** A page may talk to itself and to nobody else: this is code nobody has read yet. */
const ALONE = "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; connect-src 'self'; frame-src 'self'; form-action 'self'; object-src 'none'; webrtc 'block'; sandbox allow-scripts allow-same-origin allow-forms";

export const typeOf = (file) => TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
/** The file at an address, only if it is really in the folder: a link in it could lead anywhere. */
export function filesOf(folder) {
  const home = fs.realpathSync(folder);
  return (rel) => { try { const f = fs.realpathSync(path.join(home, rel)); return f.startsWith(home + path.sep) && fs.statSync(f).isFile() ? f : null; } catch { return null; } };
}

async function serve(folder) {
  const fileAt = filesOf(folder);
  const server = http.createServer((req, res) => {
    res.setHeader('content-security-policy', ALONE);
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    const file = fileAt(rel) ?? fileAt(path.join(rel, 'index.html')) ?? (path.extname(rel) || /^\/api\//.test(rel) ? null : fileAt('index.html'));
    if (!file) { res.writeHead(/^\/api\//.test(rel) ? 503 : 404).end(); return; }
    res.writeHead(200, { 'content-type': typeOf(file) });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
  await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections?.(); server.close(); } };
}

let turn = Promise.resolve(); // one browser at a time
const inTurn = (work) => { const mine = turn.then(work); turn = mine.catch(() => {}); return mine; };

/**
 * Photograph the pages of a copy of the project. They have to be built already.
 * @returns {Promise<{app: string, page: string, width: number, blank: boolean, problems: object[], png: Buffer}[]>}
 */
const photograph = (root, { pages = pagesToLookAt(), signal } = {}) => inTurn(async () => {
  const out = [];
  const browser = await openBrowser();
  const stop = () => { browser.close(); };
  signal?.addEventListener('abort', stop, { once: true });
  try {
    for (const { dir, built } of interfacesOf(root)) {
      const folder = path.join(root, dir, built ? OUT : '');
      if (!has(folder, 'index.html')) continue;
      const site = await serve(folder);
      try {
        for (const page of pages) for (const { width, height, phone = false } of WIDTHS) {
          const tab = await browser.page({ width, height, touch: phone, allow: (u) => u.origin === site.origin });
          try {
            await tab.goto(site.origin + page);
            const m = await tab.evaluate(measurePage, { phone });
            const errors = [...new Set(tab.errors)].filter((e) => !/Failed to load resource|Content Security Policy|503/.test(e)).slice(0, 5).map((e) => ({ kind: 'error', where: e, more: [] }));
            out.push({ app: dir, page, width, blank: m.blank, problems: [...m.problems, ...errors], png: await tab.shot({ full: true, tallest: 2400 }) });
          } finally { await tab.close(); }
        }
      } finally { site.close(); }
    }
    return out;
  } finally {
    signal?.removeEventListener('abort', stop);
    await browser.close();
  }
});

/** Build and photograph. `built`: somebody has just built them. */
export async function lookAt(root, { signal, built = false, pages } = {}) {
  const why = whyNotLook(root);
  if (why) return { looks: [], why };
  try {
    if (!built) for (const a of interfacesOf(root).filter((i) => i.built)) {
      const r = await buildInterface(root, a.dir);
      if (r.refused) return { looks: [], why: whyNotRun(r, 'the build of the interface') };
      if (r.exitCode !== 0) return { looks: [], why: `the build of ${a.dir} fails`, output: r.output.slice(-2000) };
    }
    return { looks: await photograph(root, { signal, pages }), why: null };
  } catch (err) {
    if (signal?.aborted) throw new Error('interrupted');
    lg.warn(`could not look at the pages: ${err.message}`);
    return { looks: [], why: `the browser could not open the pages: ${err.message.slice(0, 200)}` };
  } finally { if (!built) dropBuilds(root); }
}

/* --------------------------------- memory --------------------------------- */

const fromRow = (r) => ({ id: r.id, app: r.app, page: r.page, width: r.width, blank: !!r.blank, changed: r.changed, problems: JSON.parse(r.problems), ...(r.png ? { png: Buffer.from(r.png) } : {}) });
const keep = (looks, { iterationId = null, commit = null }) => {
  const add = db.prepare('INSERT INTO looks (ts, iteration_id, commit_sha, app, page, width, blank, problems, changed, png) VALUES (?,?,?,?,?,?,?,?,?,?)');
  for (const l of looks) add.run(Date.now(), iterationId, commit, l.app, l.page, l.width, +l.blank, JSON.stringify(l.problems), l.changed ?? null, l.png);
};
const same = (a) => (b) => a.app === b.app && a.page === b.page && a.width === b.width;
const kept = (commit) => db.prepare('SELECT * FROM looks WHERE commit_sha = ? ORDER BY id').all(commit).map(fromRow);

/** How a commit looks. Built once: the next run begins where this one ended. */
export async function looksOfCommit(commit, { signal, build = true } = {}) {
  const pages = pagesToLookAt();
  const known = kept(commit).filter((l) => pages.includes(l.page));
  if (pages.every((p) => known.some((l) => l.page === p)) || !build) return known;
  let dir;
  try {
    dir = await createSandbox([], commit);
    const { looks } = await lookAt(dir, { signal });
    const fresh = looks.filter((l) => !known.some(same(l)));
    keep(fresh, { commit });
    return [...known, ...fresh];
  } finally { if (dir) await removeWorktree(dir); }
}
export const lookCommitted = (iterationId, sha) => db.prepare('UPDATE looks SET commit_sha = ? WHERE iteration_id = ?').run(sha, iterationId);

const key = (p) => `${p.kind} ${p.where}`;
/** What was not there before. A page nobody has seen before has nothing new: it has only what it has. */
export const newProblems = (before, after) => (before ? after.problems.filter((p) => !before.problems.some((q) => key(q) === key(p))) : []);

/* ------------------------------ a change of a run ------------------------------ */

/**
 * The pages after a change, next to how they were. It fails only when a page that showed something shows nothing.
 * @returns the shape of a check of the workbench
 */
export async function checkScreen(root, { iterationId, baseCommit, files, signal }) {
  const none = (detail) => ({ ok: true, skipped: true, detail });
  const apps = interfacesOf(root).map((i) => (i.dir === '.' ? '' : `${i.dir}/`));
  if (files && !files.some((f) => INTERFACE.test(f) || apps.some((a) => a && f.startsWith(a)))) return none('the change does not touch the interface');
  const why = whyNotLook(root);
  if (why) return none(why);
  const { looks, why: failed } = await lookAt(root, { signal, built: true });
  if (!looks.length) return none(failed || 'no page to open');
  const before = baseCommit ? await looksOfCommit(baseCommit, { signal }).catch((e) => { if (signal?.aborted) throw e; return []; }) : [];
  await howMuchChanged(looks, before);
  if (iterationId != null) { db.prepare('DELETE FROM looks WHERE iteration_id = ?').run(iterationId); keep(looks, { iterationId }); }

  const gone = looks.filter((l) => l.blank && before.find(same(l))?.blank === false);
  if (gone.length) {
    const names = [...new Set(gone.map((l) => l.page))].join(', ');
    return { ok: false, detail: `the page ${names} is empty, and it was not before this change`, output: gone.flatMap((l) => l.problems.filter((p) => p.kind === 'error').map(tell)).join('\n') };
  }
  const added = looks.flatMap((l) => newProblems(before.find(same(l)), l));
  const detail = added.length ? `${looks.length} pictures taken: ${added.length} things that were not wrong before` : `${looks.length} pictures taken, nothing new is wrong`;
  return { ok: true, detail, ...(added.length ? { output: [...new Set(added.map(tell))].join('\n') } : {}) };
}

async function howMuchChanged(looks, before) {
  const pairs = looks.map((l) => [l, before.find(same(l))]).filter(([, b]) => b);
  if (!pairs.length) return;
  await inTurn(async () => {
    const browser = await openBrowser();
    try {
      const tab = await browser.page();
      for (const [l, b] of pairs) l.changed = (await compareIn(tab, b.png, l.png)).share;
    } finally { await browser.close(); }
  }).catch((e) => lg.warn(`could not compare the pictures: ${e.message}`));
}

/** For the page of a run: every picture with the one it takes the place of, without the pictures themselves. */
export function looksOfRun(iterationId) {
  const it = db.prepare('SELECT base_commit FROM iterations WHERE id = ?').get(iterationId);
  const light = 'SELECT id, app, page, width, blank, changed, problems FROM looks WHERE';
  const after = db.prepare(`${light} iteration_id = ? ORDER BY id`).all(iterationId).map(fromRow);
  const before = it?.base_commit ? db.prepare(`${light} commit_sha = ? ORDER BY id`).all(it.base_commit).map(fromRow) : [];
  return after.map((a) => {
    const b = before.find(same(a));
    const fresh = new Set(newProblems(b, a).map(key));
    return { id: a.id, before: b?.id ?? null, app: a.app, page: a.page, width: a.width, blank: a.blank, changed: a.changed, problems: a.problems.map((p) => ({ text: tell(p), isNew: fresh.has(key(p)) })) };
  });
}
export const picture = (id) => { const r = db.prepare('SELECT png FROM looks WHERE id = ?').get(Number(id)); return r ? Buffer.from(r.png) : null; };

/* ------------------------------- for the agents ------------------------------- */

/** The agents that work on what a person sees. */
export const LOOKERS = new Set(['ux', 'frontend']);

/** Whether a model can be shown a picture. Only on this machine: nobody can check what a picture says before it leaves. */
export function hasEyes(model) {
  const { remote, name } = placeOf(model);
  return !remote && !remoteHostOf(name) && classifyHost(ollama.host).destination === 'local' && !!(getDetected()?.models ?? []).find((m) => m.id === model || m.id === name)?.vision;
}

export function report(looks, before = []) {
  return looks.map((l) => {
    const fresh = new Set(newProblems(before.find(same(l)), l).map(key));
    const said = l.problems.map((p) => `- ${tell(p)}${fresh.has(key(p)) ? ' (NEW: it was not so before)' : ''}`);
    return `${l.page} at ${l.width} px${l.app === '.' ? '' : ` (${l.app})`}: ${l.blank ? 'THE PAGE IS EMPTY' : said.length ? '' : 'nothing wrong that can be measured'}\n${said.join('\n')}`.trim();
  }).join('\n\n');
}

export const LOOK_TOOL = {
  type: 'function',
  function: {
    name: 'look_at_page',
    description: 'Build the interface with your changes, open it in a real browser on a wide screen and on a phone, and get what the browser measures: a page wider than the screen, text that cannot be read, controls without a name or too small, errors. The server is not there, so data is missing. It takes up to a minute.',
    parameters: { type: 'object', properties: { page: { type: 'string', description: 'The page as it is in the address, for example /settings. Without it, the pages the project always looks at.' } } },
  },
};
/** @param {(pngs: Buffer[], said: string) => void} show  gives the pictures to a model that has eyes */
export function lookHandler(root, { signal, base = null, show = null, times = 3 } = {}) {
  let left = times;
  return async ({ page } = {}) => {
    if (!left--) return 'You have looked enough times. Finish with what you know.';
    const pages = page ? [`/${String(page).replace(/^[/\\]+/, '')}`] : undefined;
    const { looks, why, output } = await lookAt(root, { signal, pages });
    if (!looks.length) return `Could not look: ${why}${output ? `\n${output}` : ''}`;
    show?.(looks.slice(0, 2).map((l) => l.png), looks.slice(0, 2).map((l) => `${l.page} at ${l.width} px`).join(', then '));
    return report(looks, base ? await looksOfCommit(base, { build: false }) : []);
  };
}

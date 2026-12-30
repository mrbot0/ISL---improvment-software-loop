import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { compareIn, openBrowser } from '../src/core/browser.js';
import { measurePage, tell } from '../src/workbench/measurePage.js';

/**
 * The look of every component, before and after.
 *
 *   node tools/catalog.mjs --against origin/main [--out folder] [--strict]
 *
 * It builds the catalogue (dashboard/catalog) as it is now and as it was in another commit, photographs every state in
 * both themes with the browser of this machine, and writes a page with what changed: before, after and the difference.
 * No picture is kept in the repository: two computers draw letters in two ways, so both sides are drawn by the same one.
 * `--strict` ends with an error when something changed.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const THEMES = ['dark', 'light'];
const WIDTH = 900;

/** @param {string} dashboard the folder of the interface, whatever commit it comes from */
export function buildCatalogue(dashboard, out) {
  execFileSync(process.execPath, [path.join(ROOT, 'dashboard/node_modules/vite/bin/vite.js'), 'build', '--mode', 'catalog', '--logLevel', 'error', '--outDir', out, '--emptyOutDir'], { cwd: dashboard, stdio: ['ignore', 'ignore', 'pipe'] });
  return out;
}

async function served(folder, work) {
  const server = http.createServer((req, res) => {
    const file = path.join(folder, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    if (!file.startsWith(folder) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  try { return await work(`http://127.0.0.1:${server.address().port}`); } finally { server.closeAllConnections(); server.close(); }
}

/**
 * Wait, in the page, until nothing moves: a window opens a moment after what asks for it is drawn, and takes the focus
 * a moment after that. Only then the focus is let go, because a caret blinks.
 */
async function still() {
  const frame = () => new Promise((r) => { requestAnimationFrame(() => r()); });
  const begun = performance.now();
  let [since, frames] = [begun, 0];
  const moved = () => { since = performance.now(); frames = 0; };
  const watch = new MutationObserver(moved);
  watch.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  document.addEventListener('focusin', moved);
  // Frames too: a computer that is busy lets time go by without doing anything.
  while ((frames < 5 || performance.now() - since < 80) && performance.now() - begun < 3000) { await frame(); frames++; }
  watch.disconnect();
  document.removeEventListener('focusin', moved);
  document.activeElement?.blur();
  // Laid out from nothing: a line that has moved while the page was filling may be rounded to the pixel above or below.
  const page = document.documentElement;
  page.style.display = 'none';
  void page.offsetHeight;
  page.style.display = '';
  await frame();
  await frame();
}

/** The picture of a page that has finished drawing: the one that comes out the same twice. */
async function settled(page) {
  let png = await page.shot({ full: true });
  for (let n = 0; n < 6; n++) {
    const again = await page.shot({ full: true });
    if (again.equals(png)) break;
    png = again;
  }
  return png;
}

/**
 * Every state of a built catalogue, in one width and one theme.
 * @returns {Promise<Map<string, {png: Buffer|null, problems: string[]}>>} by `piece/state`
 */
export const look = (browser, folder, { theme = 'dark', width = WIDTH, phone = false, pictures = true } = {}) => served(folder, async (origin) => {
  const page = await browser.page({ width, height: 640, touch: phone, dark: theme === 'dark', allow: (u) => u.origin === origin });
  const out = new Map();
  try {
    await page.goto(`${origin}/catalog.html?theme=${theme}#none`);
    const pieces = await page.evaluate('window.PIECES');
    for (const { id, state } of pieces.flatMap((p) => p.states.map((s) => ({ id: p.id, state: s })))) {
      const name = `${id}/${state}`;
      page.errors.length = 0;
      await page.evaluate((h) => { window.letGo?.(); location.hash = h; }, `#${id}/${encodeURIComponent(state)}`);
      await page.until((n) => document.querySelector('main')?.dataset.state === n, { args: [name] });
      await page.evaluate(still);
      const m = await page.evaluate(measurePage, { phone });
      const nothing = await page.evaluate(() => !document.querySelector('main *, [role=dialog] *'));
      const errors = page.errors.filter((e) => !/view crashed|Cannot read the runs/.test(e)); // the piece that shows a crash has to crash
      out.set(name, { png: pictures ? await settled(page) : null, problems: [...m.problems.map(tell), ...errors, ...(nothing ? ['empty'] : [])] });
    }
  } finally { await page.close(); }
  return out;
});

/** What differs between two sets of pictures. @returns {Promise<{name, was, is, diff, share}[]>} */
export async function changes(browser, before, after) {
  const page = await browser.page({ width: 200, height: 200 });
  const out = [];
  for (const name of new Set([...before.keys(), ...after.keys()])) {
    const [was, is] = [before.get(name)?.png, after.get(name)?.png];
    if (was && is && was.equals(is)) continue;
    const { share = 1, diff = null } = was && is ? await compareIn(page, was, is) : {};
    if (share > 0) out.push({ name, was, is, diff, share });
  }
  await page.close();
  return out;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const img = (b, alt) => (b ? `<figure><figcaption>${alt}</figcaption><img alt="${alt}" src="data:image/png;base64,${typeof b === 'string' ? b : b.toString('base64')}"></figure>` : `<figure><figcaption>${alt}</figcaption>not there</figure>`);
export const report = (found, about) => `<!doctype html><meta charset="utf-8"><title>What changed in the look</title>
<style>body{font:14px system-ui;margin:24px;background:#777;color:#111}section{background:#fff;border-radius:8px;padding:12px;margin:12px 0}div{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}img{max-width:100%;border:1px solid #999}figure{margin:0}</style>
<h1>${found.length ? `${found.length} states look different` : 'Nothing looks different'}</h1><p>${esc(about)}</p>
${found.map((f) => `<section><h2>${esc(f.name)} · ${f.was ? (f.is ? `${(f.share * 100).toFixed(2)}%` : 'taken away') : 'new'}</h2><div>${img(f.was, 'before')}${img(f.is, 'after')}${img(f.diff, 'difference')}</div></section>`).join('\n')}`;

/** The interface of another commit, with the packages of this one. @returns {string|null} null when it had no catalogue */
function dashboardOf(ref, folder) {
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e9 });
  if (!git('ls-tree', '-r', '--name-only', ref, 'dashboard/catalog.html').toString().trim()) return null;
  const tar = path.join(folder, 'before.tar');
  fs.writeFileSync(tar, git('archive', '--format=tar', ref, 'dashboard', 'src'));
  execFileSync('tar', ['-xf', 'before.tar'], { cwd: folder });
  fs.symlinkSync(path.join(ROOT, 'dashboard/node_modules'), path.join(folder, 'dashboard/node_modules'), 'junction');
  return path.join(folder, 'dashboard');
}

async function main(args) {
  const option = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? null : args[i + 1]; };
  const ref = option('against') || 'origin/main';
  const out = path.resolve(option('out') || path.join(ROOT, 'dashboard/catalog-report'));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-catalogue-'));
  const browser = await openBrowser();
  try {
    const old = dashboardOf(ref, folder);
    if (!old) { console.log(`${ref} has no catalogue: there is nothing to compare with yet.`); return 0; }
    const [before, after] = [buildCatalogue(old, path.join(folder, 'before')), buildCatalogue(path.join(ROOT, 'dashboard'), path.join(folder, 'after'))];
    const found = (await Promise.all(THEMES.map(async (theme) => {
      const [a, b] = await Promise.all([look(browser, before, { theme }), look(browser, after, { theme })]);
      return (await changes(browser, a, b)).map((c) => ({ ...c, name: `${c.name} (${theme})` }));
    }))).flat();
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'index.html'), report(found, `Compared with ${ref}`));
    console.log(found.length ? found.map((f) => `${f.name}: ${f.was ? (f.is ? `${(f.share * 100).toFixed(2)}% changed` : 'taken away') : 'new'}`).join('\n') : 'Nothing looks different.');
    console.log(`The pictures are in ${path.join(out, 'index.html')}`);
    return found.length && args.includes('--strict') ? 1 : 0;
  } finally {
    await browser.close();
    fs.rmSync(path.join(folder, 'dashboard/node_modules'), { force: true }); // the link, before the folder it is in
    fs.rmSync(folder, { recursive: true, force: true });
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));

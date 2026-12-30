import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openBrowser } from '../src/core/browser.js';
import { buildCatalogue, look } from './catalog.mjs';
import { busyData, comparePages, LOOKS, startOf } from './pages.mjs';
import { changes, report } from './pictures.mjs';

/**
 * How every component and every page looks, before and after.
 *
 *   node tools/look.mjs --against origin/main [--out folder] [--only pieces|pages] [--strict]
 *
 * The components come from the catalogue (dashboard/catalog), in both themes. The pages come from the whole ISL, server and
 * interface, as it is now and as it was in another commit: on a desk in the light and in the dark, and on a phone. Then a page is
 * written with what changed: before, after and the difference. No picture is kept in the repository: two computers draw letters in
 * two ways, so both sides are drawn by the same one.
 *
 * What changed is only shown, and `--strict` makes it an error. A page that is empty, that breaks or that never stops loading is an
 * error in any case, unless it was like that before.
 */
const ROOT = path.resolve(import.meta.dirname, '..');

/** The files of another commit, with the packages of this one. */
function filesOf(ref, folder) {
  const root = path.join(folder, 'was');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(folder, 'was.tar'), execFileSync('git', ['archive', '--format=tar', ref], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1e9 }));
  execFileSync('tar', ['-xf', '../was.tar'], { cwd: root });
  const links = ['node_modules', 'dashboard/node_modules'].map((f) => path.join(root, f));
  for (const link of links) fs.symlinkSync(path.join(ROOT, path.relative(root, link)), link, 'junction');
  return { root, unlink: () => links.forEach((l) => fs.rmSync(l, { force: true })) };
}

async function pieces(browser, was, folder) {
  if (!fs.existsSync(path.join(was, 'dashboard/catalog.html'))) return [];
  const [before, after] = [buildCatalogue(path.join(was, 'dashboard'), path.join(folder, 'pieces-was')), buildCatalogue(path.join(ROOT, 'dashboard'), path.join(folder, 'pieces-is'))];
  return (await Promise.all(['dark', 'light'].map(async (theme) => {
    const [a, b] = await Promise.all([look(browser, before, { theme }), look(browser, after, { theme })]);
    return (await changes(browser, a, b)).map((c) => ({ ...c, name: `${c.name} (${theme})` }));
  }))).flat();
}

async function pages(browser, was, folder) {
  const data = await busyData(was, path.join(folder, 'data'));
  const now = Date.now();
  const started = await Promise.allSettled([startOf(was, path.join(folder, 'pages-was'), data), startOf(ROOT, path.join(folder, 'pages-is'), data)]);
  const servers = started.map((s) => s.value);
  try {
    for (const s of started) if (s.reason) throw s.reason;
    const looked = await Promise.all(LOOKS.map((one) => comparePages(browser, servers, one, { now })));
    return { found: looked.flatMap((l) => l.found), broken: looked.flatMap((l) => l.broken) };
  } finally { await Promise.all(servers.map((s) => s?.stop())); }
}

async function main(args) {
  const option = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? null : args[i + 1]; };
  const ref = option('against') || 'origin/main';
  const only = option('only');
  const out = path.resolve(option('out') || path.join(ROOT, 'dashboard/catalog-report'));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-look-'));
  let was; let browser;
  try {
    was = filesOf(ref, folder);
    browser = await openBrowser();
    const small = only === 'pages' ? [] : await pieces(browser, was.root, folder);
    const { found: whole, broken } = only === 'pieces' ? { found: [], broken: [] } : await pages(browser, was.root, folder);
    const found = [...whole, ...small];
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'index.html'), report(found, `Compared with ${ref}`));
    console.log(found.length ? found.map((f) => `${f.name}: ${f.was ? (f.is ? `${(f.share * 100).toFixed(2)}% changed` : 'taken away') : 'new'}`).join('\n') : 'Nothing looks different.');
    console.log(`The pictures are in ${path.join(out, 'index.html')}`);
    if (broken.length) console.error(`These pages do not open as they should:\n${broken.join('\n')}`);
    return broken.length || (found.length && args.includes('--strict')) ? 1 : 0;
  } finally {
    await browser?.close();
    was?.unlink(); // the links, before the folder they are in
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
process.exitCode = await main(process.argv.slice(2));

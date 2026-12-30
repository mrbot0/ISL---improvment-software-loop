import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { changes, settled, still } from './pictures.mjs';

/**
 * The look of every page: a whole ISL of a commit, server and interface, over a project with a month of work in it. Two of them get a
 * copy of the same data and the same hour, so what differs in a picture is what somebody changed.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const run = promisify(execFile);
export const LOOKS = [
  { name: 'light', width: 1280, height: 1400 },
  { name: 'dark', width: 1280, height: 1400, dark: true },
  { name: 'phone', width: 390, height: 1600, touch: true },
];
const AT_ONCE = Math.min(3, Math.ceil(os.availableParallelism() / 6)); // pages open together, for each look and each ISL

/** The data both start from, as the code of `root` writes them. */
export async function busyData(root, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const env = { ...process.env, ISL_DATA_DIR: path.join(dir, 'data'), DEFAULT_PROJECT_PATH: path.join(dir, 'project'), DEFAULT_PROJECT_NAME: 'Shop' };
  await run(process.execPath, [path.join(root, 'test/helpers/busyProject.js'), dir], { cwd: root, env });
  return dir;
}

/** The ISL of a commit, with its own copy of the data. `root`: where its files are. */
export async function startOf(root, dir, data) {
  await run(process.execPath, [path.join(ROOT, 'dashboard/node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error', '--outDir', path.join(dir, 'dist'), '--emptyOutDir'], { cwd: path.join(root, 'dashboard') });
  fs.cpSync(path.join(data, 'data'), path.join(dir, 'data'), { recursive: true });
  const { realServer } = await import(pathToFileURL(path.join(root, 'test/helpers/realServer.js')));
  const { PAGES } = await import(pathToFileURL(path.join(root, 'dashboard/src/pages.js')));
  const server = await realServer(dir, path.join(data, 'project'), { ISL_DASHBOARD_DIST: path.join(dir, 'dist') });
  return { ...server, tabs: PAGES.flatMap((g) => g.pages).flatMap((p) => p.tabs.map((t) => t.id)) };
}

/** What is of this run of the server and not of its code: written the same for both. */
const OF_THE_RUN = { uptimeSec: 90, memoryMB: 150, answered: 100, longestStallMs: 20, slow: 0, activeSessions: 1, port: 7878 };
/** In the page, before it: the hour stands still, and an answer says nothing of when the server started. */
const theSame = (now, same) => `() => {
  const Real = Date, now = ${now}, same = ${JSON.stringify(same)};
  window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(now); } static now() { return now; } };
  const plain = Response.prototype.json;
  const put = (v) => {
    if (!v || typeof v !== 'object') return v;
    for (const k of Object.keys(v)) if (Array.isArray(v[k])) v[k] = v[k].filter((line) => !(line?.level && line.ts > now)); // the log of this start
    for (const k of Object.keys(v)) { if (Object.hasOwn(same, k) && typeof v[k] === 'number') v[k] = same[k]; else put(v[k]); }
    if (Array.isArray(v.routes) && 'longestStallMs' in v) v.routes = [];
    return v;
  };
  Response.prototype.json = async function () { return put(await plain.call(this)); };
}`;

/**
 * Every page of an ISL that is running, in one look.
 * @returns {Promise<Map<string, {png: Buffer, problems: string[]}>>} by the name of the page
 */
export async function lookOfPages(browser, server, look, { now, tabs = server.tabs }) {
  const out = new Map();
  const host = new URL(server.base).host;
  await Promise.all(Array.from({ length: AT_ONCE }, async (_, n) => {
    const page = await browser.page({ ...look, allow: (u) => u.host === host });
    try {
      await page.goto(`${server.base}/api/health`);
      // One at a time: many at the same door together are taken for somebody who is guessing the password.
      const status = await (server.door = (server.door ?? Promise.resolve()).then(() => page.evaluate(async (who) => {
        localStorage.setItem('isl.locale', 'en');
        return (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(who) })).status;
      }, server.admin)));
      if (status !== 200) throw new Error(`sign in: ${status}`);
      await page.before(theSame(now, OF_THE_RUN));
      await page.goto(`${server.base}/`);
      await page.until(() => !!document.querySelector('nav'));
      for (const tab of tabs.filter((_t, i) => i % AT_ONCE === n)) {
        const problems = [];
        page.errors.length = 0;
        await page.evaluate((id) => { location.hash = `#/${id}`; }, tab);
        await page.until((id) => location.hash.startsWith(`#/${id}`), { args: [tab] });
        await page.until(() => document.querySelector('main')?.innerText.trim() && !document.querySelector('main .skeleton'), { ms: 15_000 }).catch(() => problems.push('it goes on loading'));
        await page.settle(3000);
        await page.evaluate(still);
        if (await page.evaluate(() => !document.querySelector('main')?.innerText.trim())) problems.push('it is empty');
        out.set(tab, { png: await settled(page, false), problems: [...problems, ...page.errors] });
      }
    } finally { await page.close(); }
  }));
  return out;
}

/**
 * The pages of two ISL side by side, in one look.
 * @param {[object, object]} servers the one before and the one after, as `startOf` gives them
 * @returns {Promise<{found: object[], broken: string[]}>} what looks different, and the pages of the second that do not open as they should
 */
export async function comparePages(browser, servers, look, { now, tabs }) {
  const both = (only) => Promise.all(servers.map((s) => lookOfPages(browser, s, look, { now, tabs: s.tabs.filter((t) => !only || only.includes(t)) })));
  const [a, b] = await both(tabs);
  const differ = (await changes(browser, a, b)).filter((c) => c.was && c.is).map((c) => c.name);
  // Once more, only those: what does not come out the same twice was still arriving, and nobody changed it.
  if (differ.length) (await both(differ)).forEach((again, i) => again.forEach((v, k) => [a, b][i].set(k, v)));
  const broken = [...b].filter(([tab, { problems }]) => problems.length && !a.get(tab)?.problems.length).map(([tab, { problems }]) => `${tab} (${look.name}): ${problems.join(' · ')}`);
  return { broken, found: (await changes(browser, a, b)).map((c) => ({ ...c, name: `${c.name} (${look.name})` })) };
}

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser, openBrowser } from '../src/core/browser.js';
import { measurePage, tell } from '../src/workbench/measurePage.js';
import { PAGES } from '../dashboard/src/pages.js';
import { notSent, watchAnswers } from './helpers/readsOfAnswers.js';
import { realServer, smallProject } from './helpers/realServer.js';
import { tempDir } from './tempDir.js';

/**
 * The pages, in a real browser, on a real server, over a project with a month of work in it.
 *
 * The other tests of the dashboard have no screen: nothing there is wide, tall, on top of something else or out of
 * sight. This one opens every page as somebody at a desk and as somebody with a phone, and measures.
 *
 * `ISL_SHOTS=<folder>` keeps a picture of each.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const vite = path.join(ROOT, 'dashboard/node_modules/vite/bin/vite.js');
const skip = !findBrowser() ? 'no browser on this machine' : !fs.existsSync(vite) ? 'the packages of the dashboard are not installed' : false;
const TABS = PAGES.flatMap((g) => g.pages).flatMap((p) => p.tabs.map((t) => t.id));
let server; let browser; let second;

before(async () => {
  if (skip) return;
  if (process.env.ISL_SHOTS) fs.mkdirSync(process.env.ISL_SHOTS, { recursive: true });
  const dir = tempDir('pages');
  const env = { ...process.env, ISL_DATA_DIR: path.join(dir, 'data'), DEFAULT_PROJECT_PATH: path.join(dir, 'project'), DEFAULT_PROJECT_NAME: 'Shop' };
  execFileSync(process.execPath, [vite, 'build', '--logLevel', 'error', '--outDir', path.join(dir, 'dist'), '--emptyOutDir'], { cwd: path.join(ROOT, 'dashboard'), stdio: 'pipe' });
  execFileSync(process.execPath, [path.join(import.meta.dirname, 'helpers/busyProject.js'), dir], { cwd: ROOT, env, stdio: 'pipe' });
  fs.mkdirSync(path.join(dir, 'second'));
  second = smallProject(path.join(dir, 'second'));
  [server, browser] = await Promise.all([realServer(dir, path.join(dir, 'project'), { ISL_DASHBOARD_DIST: path.join(dir, 'dist') }), openBrowser()]);
});
after(async () => { await browser?.close(); await server?.stop(); });

/**
 * Somebody who is already in, and has seen the introduction. With an account of their own: the language is kept with it,
 * and of two people at work on the same one, whoever saves last chooses for both.
 */
let people = 0;
async function visitor({ language = 'en', ...options } = {}) {
  const who = { email: `visitor${++people}@example.test`, password: randomBytes(12).toString('hex') };
  const made = await fetch(`${server.base}/api/admin/users`, { method: 'POST', headers: { 'content-type': 'application/json', origin: server.base, cookie: server.cookie }, body: JSON.stringify({ ...who, name: 'Visitor', role: 'admin' }) });
  assert.ok(made.ok, `an account for a visitor: ${made.status}`);
  const page = await browser.page({ allow: (u) => u.host === new URL(server.base).host, ...options });
  await page.goto(`${server.base}/api/health`);
  const status = await page.evaluate(async (as, lang) => {
    localStorage.setItem('isl.locale', lang);
    return (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(as) })).status;
  }, who, language);
  assert.equal(status, 200);
  await page.before(watchAnswers);
  await page.goto(`${server.base}/`);
  await page.until(() => !!document.querySelector('nav'));
  return page;
}

test('somebody signs in with the keyboard alone', { skip }, async () => {
  const page = await browser.page({ allow: (u) => u.host === new URL(server.base).host });
  await page.goto(`${server.base}/`);
  await page.until(() => document.activeElement?.type === 'email');
  await page.type(server.admin.email);
  for (let i = 0; i < 3 && !(await page.evaluate(() => document.activeElement?.type === 'password')); i++) await page.key('Tab');
  await page.type(server.admin.password);
  await page.key('Enter');
  await page.until(() => !!document.querySelector('nav'));
  await page.close();
});

test('every page can be read and used on a wide screen and on a phone', { skip }, async () => {
  const wrong = [];
  const unsent = new Set();
  // Each page on both screens; in the light and in the dark, in English and in Italian, whose words are longer, by turns.
  const crowd = [{ width: 1280, language: 'it' }, { width: 1280, dark: true }, { width: 390, height: 844, touch: true, dark: true }, { width: 390, height: 844, touch: true, language: 'it' }];
  await Promise.all(crowd.map(async (options, n) => {
    const page = await visitor(options);
    for (const tab of TABS.filter((_, i) => i % 2 === n % 2)) {
      page.errors.length = 0;
      await page.evaluate((id) => { location.hash = `#/${id}`; }, tab);
      await page.until(() => !document.querySelector('main .skeleton'), { ms: 15_000 }).catch(() => wrong.push(`${tab}: it goes on loading`));
      await page.settle(3000);
      const m = await page.evaluate(measurePage, { phone: !!options.touch });
      if (process.env.ISL_SHOTS) fs.writeFileSync(path.join(process.env.ISL_SHOTS, `${tab}-${options.width}.png`), await page.shot());
      const at = `${tab} at ${options.width}`;
      if (m.blank) wrong.push(`${at}: empty`);
      wrong.push(...m.problems.map((p) => `${at}: ${tell(p)}`), ...page.errors.map((e) => `${at}: ${e}`));
    }
    for (const field of await page.evaluate(() => window.__unsent())) unsent.add(field);
    await page.close();
  }));
  assert.deepEqual(wrong.sort(), []);
  assert.deepEqual(notSent(unsent), [], 'the pages read what the server does not send: a field that changed its name on one side only?');
});

test('a field that the server no longer sends is noticed, and one it sends is not', { skip }, async () => {
  const page = await visitor();
  await page.evaluate(async () => { const { list } = await (await fetch('/api/projects')).json(); return [list[0].name, list[0].oldName, list.map((p) => p.id)]; });
  assert.deepEqual(notSent(await page.evaluate(() => window.__unsent())), ['/api/projects.list[].oldName']);
  await page.close();
});

test('a second project gets a team, is shown in a page of its own, and the team goes home', { skip }, async () => {
  const page = await visitor();
  const press = (name) => page.until((n) => { const b = [...document.querySelectorAll('main button')].find((x) => x.getAttribute('aria-label') === n && !x.disabled); b?.click(); return !!b; }, { args: [name], ms: 30_000 });
  assert.equal(await page.evaluate(async (codePath) => { const r = await fetch('/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Lamp', codePath }) }); return r.ok || r.text(); }, second), true);
  await page.goto(`${server.base}/api/health`); // the page is loaded again: what it had asked before does not know the new project
  await page.goto(`${server.base}/#/projects`);
  await press('Give it a team: Lamp');
  await press('Open: Lamp');
  await page.until(() => location.search === '?project=lamp' && document.title === 'Projects · Lamp · ISL', { ms: 15_000 });
  assert.equal(await page.evaluate(async () => (await (await fetch('/api/state', { headers: { 'x-isl-project': 'lamp' } })).json()).project), 'lamp');
  await press('Send the team home: Lamp');
  await page.until(() => !location.search && document.title === 'Projects · ISL', { ms: 15_000 });
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('the keyboard finds a page, moves inside it and closes what it has opened', { skip }, async () => {
  const page = await visitor();
  const CTRL = 2;
  await page.key('k', { code: 'KeyK', modifiers: CTRL });
  await page.until(() => !!document.activeElement?.closest('[role=dialog]'));
  await page.type('Agents');
  await page.until(() => !!document.querySelector('[role=dialog] [aria-selected=true]'));
  await page.key('Enter');
  await page.until(() => location.hash.startsWith('#/fleet') && !document.querySelector('[role=dialog]'));
  // The page itself scrolls, not the window: the bar and the menu stay where they are.
  await page.until(() => document.querySelectorAll('article').length > 10);
  await page.wheel(700, 500, 900);
  await page.until(() => document.querySelector('article').getBoundingClientRect().top < 0 && window.scrollY === 0);
  // A panel opened over the page takes the keyboard, and gives it back to the button it came from.
  await page.evaluate(() => { const b = [...document.querySelectorAll('article h3 button')].at(-1); b.scrollIntoView({ block: 'center' }); b.focus(); window.__from = b; return true; });
  await page.key('Enter');
  await page.until(() => document.querySelector('[role=dialog]')?.contains(document.activeElement));
  await page.key('Escape');
  await page.until(() => !document.querySelector('[role=dialog]') && document.activeElement === window.__from);
  await page.close();
});

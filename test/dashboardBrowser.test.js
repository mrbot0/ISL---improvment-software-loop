import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser, openBrowser } from '../src/core/browser.js';
import { measurePage, tell } from '../src/workbench/measurePage.js';
import { applyDashboardConfig } from '../dashboard/src/nav.js';
import { PAGES } from '../dashboard/src/pages.js';
import { fakeCompany } from './helpers/fakeCompany.js';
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
  // Each kept as soon as it is there: a browser that nobody closes, because the server did not start, holds the run open for ever.
  const [a, b] = await Promise.allSettled([realServer(dir, path.join(dir, 'project'), { ISL_DASHBOARD_DIST: path.join(dir, 'dist') }), openBrowser()]);
  [server, browser] = [a.value, b.value];
  if (a.reason || b.reason) throw a.reason || b.reason;
});
after(async () => { await browser?.close(); await server?.stop(); });

/**
 * Somebody who is already in, and has seen the introduction. With an account of their own: the language is kept with it,
 * and of two people at work on the same one, whoever saves last chooses for both.
 */
let people = 0;
const asAdmin = async (method, url, body) => {
  const r = await fetch(`${server.base}${url}`, { method, headers: { 'content-type': 'application/json', origin: server.base, cookie: server.cookie }, ...(body && { body: JSON.stringify(body) }) });
  assert.ok(r.ok, `${method} ${url}: ${r.status}`);
  return r.json();
};
const projectId = async () => (await asAdmin('GET', '/api/projects')).list.find((p) => p.name === 'Shop').id;
/** Runs in the page: what the server refuses to who is looking. */
function watchRefusals() {
  const real = window.fetch;
  window.__refused = [];
  window.fetch = async (...asked) => {
    const answer = await real(...asked);
    if (answer.status === 403) window.__refused.push(`${asked[1]?.method || 'GET'} ${String(asked[0]).split('?')[0]}`);
    return answer;
  };
}
async function visitor({ name = 'Visitor', language = 'en', role = 'admin', rights, inProject, lands = 'nav', ...options } = {}) {
  const who = { email: `visitor${++people}@example.test`, password: randomBytes(12).toString('hex') };
  const made = await fetch(`${server.base}/api/admin/users`, { method: 'POST', headers: { 'content-type': 'application/json', origin: server.base, cookie: server.cookie }, body: JSON.stringify({ ...who, name, role, rights }) });
  assert.ok(made.ok, `an account for a visitor: ${made.status}`);
  if (inProject) await asAdmin('PUT', `/api/admin/users/${(await made.json()).id}/roles/${await projectId()}`, { role: inProject });
  const page = await browser.page({ allow: (u) => u.host === new URL(server.base).host, ...options });
  await page.goto(`${server.base}/api/health`);
  const status = await page.evaluate(async (as, lang) => {
    localStorage.setItem('isl.locale', lang);
    return (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(as) })).status;
  }, who, language);
  assert.equal(status, 200);
  await page.before(watchAnswers);
  await page.before(watchRefusals);
  await page.goto(`${server.base}/`);
  await page.until((what) => !!document.querySelector(what), { args: [lands] });
  return Object.assign(page, { who });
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
      // What to do here is one thing: the others are lighter. The button of the top bar steps back by itself.
      const solid = await page.evaluate(() => {
        const brand = `rgb(${getComputedStyle(document.documentElement).getPropertyValue('--brand').trim().split(/\s+/).join(', ')})`;
        return [...document.querySelectorAll('.btn-primary')].filter((b) => b.checkVisibility() && getComputedStyle(b).backgroundColor === brand).map((b) => b.innerText.trim() || b.ariaLabel);
      });
      if (solid.length > 1) wrong.push(`${at}: ${solid.length} solid buttons, ${solid.join(' | ')}`);
      if (m.blank) wrong.push(`${at}: empty`);
      wrong.push(...m.problems.map((p) => `${at}: ${tell(p)}`), ...page.errors.map((e) => `${at}: ${e}`));
    }
    for (const field of await page.evaluate(() => window.__unsent())) unsent.add(field);
    await page.close();
  }));
  assert.deepEqual(wrong.sort(), []);
  assert.deepEqual(notSent(unsent), [], 'the pages read what the server does not send: a field that changed its name on one side only?');
});

/** In the page: sentences still in English although there is an Italian for them. `said` is what the pages say, English and Italian. */
function leftInEnglish(said) {
  const theirs = new Set(Object.values(said));
  const words = [...document.querySelectorAll('body *')].flatMap((e) => [
    ...[...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()), e.getAttribute('aria-label'), e.getAttribute('title'), e.getAttribute('placeholder'),
  ]);
  return [...new Set(words)].filter((w) => w && Object.hasOwn(said, w) && said[w] !== w && !theirs.has(w));
}

test('the Italian of a page arrives with the page, and before signing in only what is needed there', { skip }, async () => {
  const { default: { pages: said } } = await import('../dashboard/src/italian.js');
  // What has a name of its own keeps it: the managers, the sheets of the handbook, the agents of this project, the one who looks after it.
  const [{ briefs }, { pages: sheets }] = await Promise.all([asAdmin('GET', '/api/managers'), asAdmin('GET', '/api/handbook')]);
  const names = new Set([...briefs.map((b) => b.name), ...sheets.map((s) => s.title), 'quality', 'security', 'tests', 'models', 'Administrator']);
  const wrong = [];
  // Each page opened by itself, from nothing: the words of another one could hide what is missing.
  await Promise.all([0, 1, 2, 3].map(async (n) => {
    const page = await visitor({ language: 'it' });
    for (const tab of TABS.filter((_, i) => i % 4 === n)) {
      await page.goto(`${server.base}/?${tab}#/${tab}`);
      await page.until(() => document.querySelector('main')?.innerText.trim() && !document.querySelector('main .skeleton'), { ms: 15_000 }).catch(() => wrong.push(`${tab}: it goes on loading`));
      await page.settle(3000);
      wrong.push(...(await page.evaluate(leftInEnglish, said)).filter((w) => !names.has(w)).map((w) => `${tab}: ${w}`));
    }
    await page.close();
  }));
  assert.deepEqual(wrong.sort(), []);

  const page = await browser.page({ allow: (u) => u.host === new URL(server.base).host });
  await page.goto(`${server.base}/api/health`);
  await page.evaluate(() => localStorage.setItem('isl.locale', 'it'));
  await page.goto(`${server.base}/`);
  await page.until(() => !!document.querySelector('form'));
  await page.settle(3000);
  const { words, files } = await page.evaluate(() => ({ words: document.body.innerText, files: performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname).filter((f) => f.endsWith('.js')) }));
  assert.match(words, /Accedi/);
  assert.equal(files.length, 2, `the program and the words that are always there, and not ${files}`);
  // A wrong password brings what the server says, in Italian too.
  await page.type('nobody@example.test');
  await page.key('Tab');
  await page.type('not the password');
  await page.key('Enter');
  await page.until(() => document.body.innerText.includes('Email o password sbagliate'));
  assert.deepEqual(page.errors.filter((e) => !/401/.test(e)), []);
  await page.close();
});

test('the letters are the same on every computer: ISL sends them, and only those a page needs', { skip }, async () => {
  const page = await visitor();
  const letters = () => page.evaluate(async () => {
    await document.fonts.ready;
    return { files: performance.getEntriesByType('resource').map((r) => r.name).filter((f) => /\.woff2?$/.test(f)).sort(), ready: [...document.fonts].filter((f) => f.status === 'loaded').length };
  });
  const usual = await letters();
  assert.equal(usual.ready, 1);
  assert.match(usual.files.join(), new RegExp(`^${server.base}/assets/inter-latin-[\\w-]+\\.woff2$`), 'once, although the page asks for it before the styles do');
  const others = await page.evaluate(() => [...new Set([...document.querySelectorAll('body, body *')].map((e) => getComputedStyle(e).fontFamily))].filter((f) => !/^(Inter|ui-monospace),/.test(f)));
  assert.deepEqual(others, []);
  // The name of a colleague in Warsaw brings the other file.
  await page.evaluate(() => { document.querySelector('main').append('Łucja Żółć'); });
  await page.until(() => [...document.fonts].every((f) => f.status === 'loaded'));
  const { files } = await letters();
  assert.equal(files.length, 2);
  for (const file of files) {
    const r = await fetch(file);
    assert.deepEqual([r.status, r.headers.get('content-type'), /immutable/.test(r.headers.get('cache-control'))], [200, 'font/woff2', true]);
  }
  assert.match(await (await fetch(`${server.base}/licences/inter.txt`)).text(), /Inter Project Authors[^]*SIL OPEN FONT LICENSE Version 1\.1/);
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('what breaks in the page of one person is read by who looks after ISL', { skip }, async () => {
  const theirs = await visitor({ role: 'user', inProject: 'viewer' });
  await theirs.evaluate(() => { location.hash = '#/backlog?q=their-own-words'; setTimeout(() => { throw new Error('This broke by itself'); }, 0); });
  await theirs.until(() => location.hash.startsWith('#/backlog'));
  // What had not been said yet is said while the page is left.
  await theirs.evaluate(async () => { await new Promise((r) => { setTimeout(r, 200); }); Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await theirs.settle(3000);
  const { who } = theirs;
  await theirs.close();

  const page = await visitor({ language: 'it' });
  await page.goto(`${server.base}/#/system`);
  await page.until(() => document.body.innerText.includes('This broke by itself'));
  const shown = await page.evaluate(() => [...document.querySelectorAll('section')].find((s) => s.innerText.includes('Nei browser di chi usa ISL')).innerText);
  assert.match(shown, /Si è rotto qualcosa/);
  const { list } = await asAdmin('GET', '/api/admin/browser-reports');
  const broken = list.find((r) => r.what.includes('This broke by itself'));
  assert.deepEqual([broken.page, broken.times, broken.people], ['backlog', 1, 1]);
  assert.ok(!JSON.stringify(list).includes(who.email) && !JSON.stringify(list).includes('their-own-words'));
  await asAdmin('POST', '/api/admin/browser-reports/forget', { ids: [broken.id] });
  assert.deepEqual(page.errors, []);
  await page.close();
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
  await page.until(() => document.querySelectorAll('main tbody tr').length > 10);
  await page.wheel(700, 500, 900);
  await page.until(() => document.querySelector('main tbody tr').getBoundingClientRect().top < 0 && window.scrollY === 0);
  // A panel opened over the page takes the keyboard, and gives it back to the button it came from.
  await page.evaluate(() => { const b = [...document.querySelectorAll('main tbody th button')].at(-1); b.scrollIntoView({ block: 'center' }); b.focus(); window.__from = b; return true; });
  await page.key('Enter');
  await page.until(() => document.querySelector('[role=dialog]')?.contains(document.activeElement));
  await page.key('Escape');
  await page.until(() => !document.querySelector('[role=dialog]') && document.activeElement === window.__from);
  await page.close();
});

test('whatever the role, the menu holds only pages that answer, and the others say why not', { skip }, async () => {
  const wrong = [];
  const { id: reader } = await asAdmin('POST', '/api/admin/roles', { name: 'Reader', capabilities: ['project.read'] });
  await Promise.all(['viewer', 'operator', 'approver', 'auditor', reader].map(async (inProject) => {
    const page = await visitor({ role: 'user', inProject });
    const mine = await page.evaluate(async () => [...(await (await fetch('/api/projects')).json()).access.capabilities]);
    const menu = applyDashboardConfig(false, {}, (c) => mine.includes(c)).flatMap((g) => g.items).flatMap((p) => p.tabs);
    // Every run can be opened. Whoever does not read the code gets it without the change, and without the lines quoted from it.
    const runs = await page.evaluate(async () => Promise.all((await (await fetch('/api/iterations')).json()).map(async ({ id }) => JSON.stringify(await (await fetch(`/api/iterations/${id}`)).json()))));
    assert.ok(runs.length > 5);
    assert.equal(runs.some((r) => /diff --git|"quote":/.test(r)), mine.includes('code.read'), `${inProject}: the code of a run`);
    const closed = mine.includes('code.read') ? [] : [{ id: 'explorer', shut: true }, { id: 'logs', shut: true }];
    for (const { id, shut = false } of [...menu, ...closed]) {
      await page.evaluate((tab) => { window.__refused.length = 0; location.hash = `#/${tab}`; }, id);
      await page.until(() => !document.querySelector('main .skeleton'), { ms: 15_000 }).catch(() => wrong.push(`${inProject} on ${id}: it goes on loading`));
      await page.settle(3000);
      const seen = await page.evaluate(() => ({ refused: window.__refused, shut: document.querySelector('main').textContent.includes('Your role in this project does not open this page.') }));
      wrong.push(...new Set(seen.refused.map((r) => `${inProject} on ${id}: ${r}`)));
      if (seen.shut !== shut) wrong.push(`${inProject} on ${id}: ${seen.shut ? 'closed' : 'open'}`);
    }
    await page.close();
  }));
  assert.deepEqual(wrong.sort(), []);
});

test('each right opens its parts of the administration, on a phone too, and nothing that is refused', { skip }, async () => {
  const wrong = [];
  const { id: somebody } = await asAdmin('POST', '/api/admin/users', { email: 'somebody@example.test', name: 'Somebody with a rather long name', role: 'user' });
  const rights = { 'users.manage': ['users', 'groups', 'roles', `users&person=${somebody}`], 'projects.manage': ['projects'], 'company.rules': ['rules'], 'data.manage': ['backups'], 'platform.settings': ['look', 'notices', 'dashboard', 'languages'], 'audit.view': ['sessions', 'audit', 'system'] };
  await Promise.all(Object.entries(rights).map(async ([right, parts]) => {
    const page = await visitor({ role: 'user', rights: [right], language: 'it', width: 390, height: 844, touch: true });
    const mine = parts.filter((p) => !p.includes('&')).length;
    for (const part of parts) {
      await page.evaluate((show) => { window.__refused.length = 0; location.hash = `#/admin?show=${show}`; }, part);
      await page.until((n) => [...document.querySelectorAll('main label')].find((l) => l.textContent.startsWith('Sezioni'))?.querySelectorAll('option').length === n && !document.querySelector('main .skeleton'), { ms: 30_000, args: [mine] }).catch(() => wrong.push(`${right} on ${part}: not its ${mine} parts`));
      await page.settle(3000);
      const m = await page.evaluate(measurePage, { phone: true });
      if (process.env.ISL_SHOTS) fs.writeFileSync(path.join(process.env.ISL_SHOTS, `admin-${part.split('=')[0]}.png`), await page.shot({ full: true }));
      wrong.push(...m.problems.map((p) => `${right} on ${part}: ${tell(p)}`), ...(await page.evaluate(() => window.__refused)).map((r) => `${right} on ${part}: ${r}`));
    }
    await page.close();
  }));
  assert.deepEqual(wrong.sort(), []);
});

test('a dashboard is shared with everybody, fills the monitor of a wall, and its report goes on paper', { skip }, async () => {
  const page = await visitor();
  const board = await page.evaluate(async () => (await (await fetch('/api/boards', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'For the board', panels: [{ id: 'figures', wide: true }, { id: 'runs' }, { id: 'activity' }], shared: { everyone: true } }) })).json()).id);
  const other = await visitor({ role: 'user', inProject: 'viewer', width: 1600, height: 900 });
  await other.evaluate((id) => { location.hash = `#/boards?board=${id}&wall=1`; }, board);
  await other.until(() => document.querySelectorAll('[role=dialog][aria-label="For the board"] section').length === 3);
  await other.settle();
  // Nothing of the page is left around it, and it is read from further away.
  assert.deepEqual(await other.evaluate(() => { const r = document.querySelector('[role=dialog]').getBoundingClientRect(); return [r.top, r.left, r.width, r.height, getComputedStyle(document.documentElement).fontSize]; }), [0, 0, 1600, 900, '20px']);
  await other.key('Escape');
  await other.until(() => !document.querySelector('[role=dialog]') && !location.hash.includes('wall'));
  assert.equal(await other.evaluate(() => getComputedStyle(document.documentElement).fontSize), '16px');
  assert.deepEqual([await other.evaluate(() => window.__refused), other.errors], [[], []]);
  await other.close();

  await page.evaluate((id) => { location.hash = `#/report?of=${id}`; }, board);
  await page.until(() => document.querySelectorAll('article section').length === 3 && !document.querySelector('main .skeleton')); // two panels, and where the numbers come from
  await page.evaluate(() => {
    document.documentElement.dataset.theme = 'dark';
    window.addEventListener('beforeprint', () => { window.__paper = { theme: document.documentElement.dataset.theme, title: document.title }; });
  });
  const paper = await page.paper();
  assert.equal(paper.subarray(0, 5).toString(), '%PDF-');
  assert.deepEqual(await page.evaluate(() => [window.__paper.theme, window.__paper.title, document.documentElement.dataset.theme]), ['light', 'ISL - For the board - Last 30 days', 'dark']);
  // What is around the report stays off the paper, and the report is not cut where the window ended.
  const left = await page.onPaper(() => ({ seen: [...document.querySelectorAll('aside, header button, [role=tablist], main button, main select')].filter((e) => e.checkVisibility()).length, scrolls: [...document.querySelectorAll('main, main *')].filter((e) => e.checkVisibility() && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).length }));
  assert.deepEqual(left, { seen: 0, scrolls: 0 });
  assert.deepEqual(page.errors, []);
  await page.close();
});

test('two people on the same run see each other, talk about it, and one opens to the other a page that was closed', { skip }, async () => {
  const press = (page, words, inside = 'body') => page.evaluate((w, where) => [...document.querySelector(where).querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') || b.textContent).trim().startsWith(w)).click(), words, inside);
  const reads = (page, words, inside = 'body') => page.until((w, where) => [...document.querySelectorAll(where)].some((e) => e.textContent.includes(w)), { ms: 20_000, args: [words, inside] });
  const { id: passing } = await asAdmin('POST', '/api/admin/roles', { name: 'Passer-by', capabilities: ['project.read'] });
  const [ann, bob] = await Promise.all([visitor({ name: 'Ann' }), visitor({ name: 'Bob Marsh', role: 'user', inProject: passing, width: 390, height: 844, touch: true })]);
  const run = await ann.evaluate(async () => (await (await fetch('/api/iterations')).json())[0].id);
  for (const page of [ann, bob]) await page.evaluate((id) => { location.hash = `#/iterations/${id}`; }, run);
  await Promise.all([reads(ann, 'Bob Marsh is looking at this too', '[role=status]'), reads(bob, 'Ann is looking at this too', '[role=status]')]);

  // A name is offered after an @, and taken with the keyboard.
  await press(ann, 'Comments', 'main');
  await ann.until(() => !!document.querySelector('main textarea'));
  await ann.evaluate(() => document.querySelector('main textarea').focus());
  await ann.type('Is this the price of last year? @bo');
  await ann.until(() => document.querySelector('[role=listbox] [role=option]')?.textContent === 'Bob Marsh');
  await ann.key('Enter');
  await ann.type('can you look');
  await press(ann, 'Send', 'main');
  await reads(bob, '@Bob Marsh can you look', 'main li'); // without loading the page again
  assert.deepEqual((await bob.evaluate(measurePage, { phone: true })).problems.map(tell), []);
  await bob.evaluate(() => { location.hash = '#/notifications'; });
  await reads(bob, 'Ann named you in a comment');

  // A page that a role does not open is asked for, and opens by itself.
  await bob.evaluate(() => { location.hash = '#/explorer'; });
  await reads(bob, 'Your role in this project does not open this page.', 'main');
  await press(bob, 'Ask to open it', 'main');
  await bob.until(() => !!document.querySelector('main form'));
  await press(bob, 'Send the request', 'main');
  await reads(bob, 'Whoever can say yes has your request', 'main');
  await ann.evaluate(() => { location.hash = '#/inbox'; });
  await reads(ann, 'Bob Marsh asks to open a page', 'main');
  await press(ann, 'Answer it: Bob Marsh', 'main');
  await ann.until(() => !!document.querySelector('[role=dialog] input[type=radio]'));
  await ann.evaluate(() => document.querySelector('[role=dialog] input[type=radio]').click()); // the first is the one that allows least
  await press(ann, 'Give this role', '[role=dialog]');
  await bob.until(() => !document.querySelector('main').textContent.includes('Your role in this project') && !document.querySelector('main .skeleton'), { ms: 20_000 });
  assert.equal(await ann.evaluate(() => document.querySelector('main').textContent.includes('Bob Marsh asks')), false);
  assert.deepEqual([ann.errors, bob.errors], [[], []]);
  await Promise.all([ann.close(), bob.close()]);
});

test('what is being written is not lost: leaving asks first, and a session that ends comes back over the page', { skip }, async () => {
  const page = await visitor({ name: 'Ann' });
  const press = (words, inside = 'main') => page.evaluate((w, where) => [...document.querySelector(where).querySelectorAll('button')].find((b) => b.textContent.trim() === w).click(), words, inside);
  const reads = (words, inside = 'body') => page.until((w, where) => [...document.querySelectorAll(where)].some((e) => e.textContent.includes(w)), { ms: 20_000, args: [words, inside] });
  const go = (hash) => page.evaluate((h) => { location.hash = h; }, hash);
  const field = `[...document.querySelectorAll('main input[type=number]')].find((e) => e.closest('label')?.textContent.startsWith('Minimum score'))`;
  const score = () => page.evaluate(new Function(`return (${field})?.value ?? null`));
  const write = async (value) => {
    await page.until(new Function(`return !!${field}`));
    await page.evaluate(new Function(`const el = ${field}; el.focus(); el.select();`));
    await page.type(value);
  };
  await go('#/governance?show=checks');
  await write('83');
  await reads('83', 'main [aria-label="What changes when you save"]');
  assert.match(await page.evaluate(() => document.querySelector('[aria-label="What changes when you save"]').textContent), /^Minimum score: \d+.*83$/);

  await go('#/runs');
  await reads('Leave without saving?', '[role=dialog], [role=alertdialog]');
  await press('Stay here', '[role=dialog], [role=alertdialog]');
  assert.deepEqual([await page.evaluate(() => location.hash), await score()], ['#/governance?show=checks', '83']);

  // The session ends while they write: the page is covered, they sign in over it, and what they had asked is done.
  await page.evaluate(() => fetch('/api/auth/logout', { method: 'POST' }).then(() => null));
  await press('Save');
  await reads('Your session has ended', '[role=dialog], [role=alertdialog]');
  await page.until(() => document.activeElement?.type === 'password');
  await page.type(page.who.password);
  await page.key('Enter');
  await page.until(() => !document.querySelector('[role=dialog], [role=alertdialog]') && !document.querySelector('main [aria-label="What changes when you save"]'), { ms: 20_000 });
  assert.equal(await score(), '83');
  assert.equal((await asAdmin('GET', '/api/governance/gates')).minScore, 83);

  await write('84');
  await go('#/runs');
  await reads('Leave without saving?', '[role=dialog], [role=alertdialog]');
  await press('Leave and lose it', '[role=dialog], [role=alertdialog]');
  await page.until(() => location.hash.startsWith('#/runs') || location.hash.startsWith('#/iterations'));
  assert.equal((await asAdmin('GET', '/api/governance/gates')).minScore, 83);
  assert.deepEqual(page.errors.filter((e) => !/401/.test(e)), []); // the answer that said the session had ended
  await page.close();
});

test('what goes wrong in a panel is said above it, away from its buttons, and stays while it has a code to copy', { skip }, async () => {
  for (const [width, height] of [[1280, 860], [390, 844]]) {
    const page = await visitor({ role: 'admin', lands: 'main', width, height });
    await page.goto(`${server.base}/#/fleet`);
    const press = (words) => page.evaluate((w) => { [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === w).click(); }, words);
    await page.until(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'New agent'));
    await press('New agent');
    await page.until(() => document.querySelectorAll('[role=dialog] [required]').length === 3);
    await page.evaluate(() => {
      const real = window.fetch;
      window.fetch = async (u, o) => (o?.method === 'POST' ? new Response('{"error":"Something went wrong inside ISL. The log says what."}', { status: 500, headers: { 'x-isl-request': 'ABCD-2345' } }) : real(u, o));
    });
    for (const at of [0, 1, 2]) {
      await page.evaluate((i) => document.querySelectorAll('[role=dialog] [required]')[i].focus(), at);
      await page.type('Looks at how amounts are rounded, and at refunds without an order');
    }
    await press('Add the agent');
    await page.until(() => !!document.querySelector('.toasts [role=alert]'));
    await page.settle();
    const seen = await page.evaluate(() => {
      const [toast, add] = [document.querySelector('.toasts [role=alert]'), [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Add the agent')];
      const [t, b] = [toast, add].map((e) => e.getBoundingClientRect());
      return {
        onTop: toast.contains(document.elementFromPoint(t.x + t.width / 2, t.y + t.height / 2)),
        inside: t.x >= 0 && t.y >= 0 && t.right <= innerWidth && t.bottom <= innerHeight,
        overTheButton: !(t.right <= b.x || b.right <= t.x || t.bottom <= b.y || b.bottom <= t.y),
        code: toast.textContent.includes('ABCD-2345'),
      };
    });
    assert.deepEqual({ ...seen }, { onTop: true, inside: true, overTheButton: false, code: true }, `${width}px`);
    await page.close();
  }
});

test('a message of the company comes to every page by itself, and a role is tried on without changing anything', { skip }, async () => {
  const [page, phone] = await Promise.all([visitor({ name: 'Ann' }), visitor({ role: 'user', width: 390, height: 844, touch: true })]);
  const reads = (where, words, inside = 'body') => where.until((w, at) => [...document.querySelectorAll(at)].some((e) => e.textContent.includes(w)), { ms: 20_000, args: [words, inside] });
  const { list } = await asAdmin('POST', '/api/company-notices', { text: 'On Saturday ISL is off from eight to ten.', tone: 'warn' });
  try {
    await Promise.all([page, phone].map((p) => reads(p, 'On Saturday ISL is off', '[aria-label="Messages from the company"]')));
    assert.deepEqual((await phone.evaluate(measurePage, { phone: true })).problems.map(tell), []);
    await phone.evaluate(() => document.querySelector('[aria-label="Messages from the company"] button').click());
    await phone.until(() => !document.querySelector('[aria-label="Messages from the company"]'));

    await page.evaluate(() => { location.hash = '#/governance?show=roles'; });
    await reads(page, 'Look at ISL as this role', 'main button');
    const press = (words, inside) => page.evaluate((w, where) => [...document.querySelectorAll(`${where} button`)].find((b) => b.textContent.trim().startsWith(w)).click(), words, inside);
    await press('Can look', 'main');
    await press('Look at ISL as this role', 'main');
    await reads(page, 'You are looking at ISL as the role', '[role=status]');
    await page.until(() => !!document.querySelector('nav') && !document.querySelector('main .skeleton'));
    const menu = (words) => [...document.querySelectorAll('aside button, nav button')].some((b) => b.textContent.trim() === words);
    assert.deepEqual([await page.evaluate(menu, 'Overview'), await page.evaluate(menu, 'Admin')], [true, false], 'the menu is the one of that role');
    await press('Go back to being yourself', '[role=status]');
    await page.until(() => !document.body.textContent.includes('You are looking at ISL as the role'), { ms: 20_000 });
    await page.until(menu, { args: ['Admin'] });
    assert.deepEqual([page.errors, phone.errors], [[], []]);
  } finally {
    await asAdmin('DELETE', `/api/company-notices/${list[0].id}`);
    await Promise.all([page.close(), phone.close()]);
  }
});

test('the page to sign in on is the one of the company, and every page explains itself', { skip }, async () => {
  const size = [{ width: 1280, height: 800 }, { width: 390, height: 844, touch: true }];
  const drawing = (w, h, colour) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${colour}"/></svg>`).toString('base64')}`;
  await asAdmin('PUT', '/api/look', {
    color: '#0f766e', accent: '#f59e0b', logo: drawing(200, 48, '#0b2545'), logoDark: drawing(200, 48, '#ffffff'), picture: drawing(1200, 1400, '#0f766e'),
    text: 'Use the account of the company.', links: [{ label: 'Help desk', url: 'help@example.org' }],
  });
  try {
    for (const theme of ['light', 'dark']) for (const { width, height, touch } of size) {
      const page = await browser.page({ allow: (u) => u.host === new URL(server.base).host, width, height, touch });
      await page.goto(`${server.base}/api/health`);
      await page.evaluate((t) => localStorage.setItem('isl.theme', JSON.stringify(t)), theme);
      await page.goto(`${server.base}/`);
      await page.until(() => !!document.querySelector('form') && [...document.images].every((i) => i.complete || !i.offsetWidth));
      const seen = await page.evaluate(() => ({
        said: document.body.innerText.includes('Use the account of the company.'),
        desk: [...document.querySelectorAll('a')].find((a) => a.textContent === 'Help desk')?.getAttribute('href'),
        pictures: [...document.images].filter((i) => i.offsetWidth && i.naturalWidth).map((i) => new URL(i.src).pathname).sort(),
      }));
      const logo = theme === 'dark' ? '/api/look/logo-dark' : '/api/look/logo';
      assert.deepEqual(seen, { said: true, desk: 'mailto:help@example.org', pictures: touch ? [logo] : [logo, '/api/look/sign-in'] }, `${theme}, ${width} wide`);
      assert.deepEqual((await page.evaluate(measurePage, { phone: !!touch })).problems.map(tell), [], `${theme}, ${width} wide`);
      assert.deepEqual(page.errors, []);
      await page.close();
    }
  } finally {
    await asAdmin('PUT', '/api/look', { color: null, accent: null, logo: null, logoDark: null, picture: null, text: null, links: [] });
  }

  // With H at a desk; on a phone, where there is no question mark at the top, from the menu of one's account.
  for (const { width, height, touch } of size) {
    const page = await visitor({ role: 'user', inProject: 'viewer', width, height, touch });
    await page.evaluate(() => { location.hash = '#/review'; });
    await page.until(() => !!document.querySelector('main h1, main h2') && !document.querySelector('main .skeleton'));
    if (touch) {
      const press = (name) => page.until((n) => { const b = [...document.querySelectorAll('button')].find((x) => x.checkVisibility() && `${x.getAttribute('aria-label')} ${x.textContent}`.includes(n)); b?.click(); return !!b; }, { args: [name] });
      for (const name of ['Open menu', 'Your account', 'Help with this page']) await press(name);
    } else await page.key('h');
    await page.until(() => !!document.querySelector('[role=dialog][aria-label="Help with this page"] h3'));
    assert.deepEqual((await page.evaluate(measurePage, { phone: !!touch })).problems.map(tell), [], `${width} wide`);
    await page.evaluate(() => document.querySelector('[role=dialog][aria-label="Help with this page"] a[href="#/governance"]').click());
    await page.until(() => location.hash.startsWith('#/governance') && !document.querySelector('[role=dialog]'));
    assert.deepEqual([page.errors, await page.evaluate(() => window.__refused)], [[], []]);
    await page.close();
  }
});

test('a closed project does not show itself to who has no role in it', { skip }, async () => {
  const id = await projectId();
  await asAdmin('PUT', `/api/projects/${id}/closed`, { closed: true });
  try {
    const page = await visitor({ role: 'user', lands: 'main' });
    await page.until(() => document.querySelector('main')?.textContent.includes('The open project is not for everybody'));
    assert.equal(await page.evaluate(() => document.body.textContent.includes('Shop')), false);
    await page.evaluate(() => { fetch('/api/health').then((r) => r.json()).then((d) => { window.__health = Object.keys(d).sort(); }); });
    await page.until(() => window.__health);
    assert.deepEqual([...await page.evaluate(() => window.__health)], ['ok', 'ollama'], 'where its code is, its branch and its loop are of the project too');
    await page.close();
  } finally {
    await asAdmin('PUT', `/api/projects/${id}/closed`, { closed: false });
  }
});

test('somebody gets in with the account of the company, to the page they had asked for, with the role of their group', { skip }, async () => {
  const firm = await fakeCompany({ people: [{ sub: 'lia', email: 'lia@example.test', name: 'Lia', groups: ['grp-shop'] }] });
  try {
    await asAdmin('PUT', '/api/admin/sso', { on: true, name: 'Acme', issuer: firm.issuer, clientId: firm.clientId, secret: firm.secret, address: server.base, domains: ['example.test'], create: 'viewer', groupsClaim: 'groups' });
    const { groups } = await asAdmin('POST', '/api/admin/groups', { name: 'Shop keepers', externalId: 'grp-shop' });
    await asAdmin('PUT', `/api/admin/groups/${groups.find((g) => g.name === 'Shop keepers').id}/roles/${await projectId()}`, { role: 'approver' });

    const page = await browser.page({ allow: (u) => [new URL(server.base).host, new URL(firm.issuer).host].includes(u.host) });
    await page.goto(`${server.base}/#/review`);
    const press = (words) => page.evaluate((w) => [...document.querySelectorAll('button, a')].find((b) => b.textContent.includes(w)).click(), words);
    const reads = (words) => page.until((w) => document.body.textContent.includes(w), { args: [words] });
    await reads('Acme');
    await press('Acme');
    await reads('Who are you?');
    await press('lia');
    await page.until(() => !!document.querySelector('nav'));
    assert.match(await page.evaluate(() => location.hash), /^#\/review/);
    await page.evaluate(() => { fetch('/api/governance/roles').then((r) => r.json()).then((d) => { window.__role = d.you.role; }); });
    await page.until(() => window.__role);
    assert.equal(await page.evaluate(() => window.__role), 'approver');
    await page.close();
  } finally {
    await asAdmin('PUT', '/api/admin/sso', { on: false });
    await firm.close();
  }
});

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { startFakeModel } from './helpers/fakeModel.js';

/** The pages of a project, opened in the browser of this machine. Without one there is nothing to try. */
const model = await startFakeModel();
const { tempDir } = await import('./tempDir.js');
await import('../src/db_iteration.js');
const { closeProjectDb, db, initCoreSchema, openProjectDb } = await import('../src/db.js');
const { startIteration } = await import('../src/db_iteration.js');
const config = await import('../src/config.js');
const { findBrowser, openBrowser } = await import('../src/core/browser.js');
const { detectModels } = await import('../src/core/models.js');
const { setIsolationRequired } = await import('../src/sandbox/container.js');
const { createSandbox, removeWorktree } = await import('../src/sandbox/worktree.js');
const { runTask } = await import('../src/iteration/implementer.js');
const L = await import('../src/workbench/looks.js');

const none = findBrowser() ? false : 'no browser on this machine';
const GOOD = '<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>x</title></head><body style="font:16px sans-serif;margin:16px"><h1>Welcome</h1><p>Everything is here.</p><button style="padding:12px">Go</button><script src="app.js"></script></body></html>';
let repo; let base; let sandbox;
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd: repo, encoding: 'utf8' }).trim();

before(() => {
  const dir = tempDir('looks');
  repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  fs.writeFileSync(path.join(repo, 'index.html'), GOOD);
  fs.writeFileSync(path.join(repo, 'app.js'), '');
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'first');
  base = git('rev-parse', 'HEAD');
  openProjectDb(path.join(dir, 'p.db')); initCoreSchema();
  config.ollama.embedModel = '';
  config.setActiveProjectConfig({ ...config.resolveProjectConfig({ id: 'one', codePath: repo, baseBranch: 'main' }), productWriteGlobs: ['**'], worktreeDir: path.join(dir, 'worktrees') });
});
after(async () => { if (sandbox) await removeWorktree(sandbox); closeProjectDb(); await model.close(); });
beforeEach(async () => { if (sandbox) await removeWorktree(sandbox); sandbox = await createSandbox([], base); });
const page = (html) => fs.writeFileSync(path.join(sandbox, 'index.html'), html);
const kinds = (l) => l.problems.map((p) => p.kind).sort();

test('a page reaches itself and nothing else, not even another program of this machine', { skip: none }, async () => {
  let visits = 0;
  const other = http.createServer((_q, r) => { visits++; r.end('secret'); });
  await new Promise((r) => { other.keepAliveTimeout = 0; other.listen(0, '127.0.0.1', r); });
  other.unref(); // when something here fails, the file still ends
  const at = `127.0.0.1:${other.address().port}`;
  fs.writeFileSync(path.join(path.dirname(repo), 'secret.txt'), 'out of the folder');
  page(`${GOOD.replace('</body>', '')}<img src="http://${at}/i"><iframe src="http://${at}/f"></iframe><script>
    const tried = [fetch('http://${at}/a').then((r) => r.text()), fetch('/../secret.txt').then((r) => (r.ok ? r.text() : 'no')), new Promise((ok) => { const w = new WebSocket('ws://${at}'); w.onopen = () => ok('open'); w.onerror = () => ok('no'); }), Promise.resolve(window.open('http://${at}/w') ? 'open' : 'no'), new Promise((ok) => { const w = new Worker(URL.createObjectURL(new Blob(["fetch('http://${at}/k', { mode: 'no-cors' }).then(() => postMessage('yes'), () => postMessage('no'))"]))); w.onmessage = (e) => ok(e.data); w.onerror = () => ok('no'); })];
    Promise.allSettled(tried).then((all) => { document.body.dataset.got = JSON.stringify(all.map((x) => x.value ?? 'no')); console.error('got ' + document.body.dataset.got); });
  </script></body></html>`);
  const { looks, why } = await L.lookAt(sandbox);
  assert.equal(why, null);
  // The gate alone, without the rules sent with the page: what the page starts is held too.
  const bare = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url === '/' ? `<p>x</p><script>window.open('http://${at}/w'); new Worker(URL.createObjectURL(new Blob(["fetch('http://${at}/k', { mode: 'no-cors' }).catch(() => {})"])));</script>` : ''); });
  await new Promise((r) => { bare.keepAliveTimeout = 0; bare.listen(0, '127.0.0.1', r); });
  bare.unref();
  const browser = await openBrowser();
  const tab = await browser.page({ allow: (u) => u.port === String(bare.address().port) });
  await tab.goto(`http://127.0.0.1:${bare.address().port}/`);
  await tab.settle(2000);
  await browser.close();
  bare.close();
  other.close();
  assert.equal(visits, 0);
  assert.ok(looks[0].problems.some((p) => p.where === 'got ["no","no","no","no","no"]'), JSON.stringify(looks[0].problems));
});

test('what a browser can measure is found, and a good page has nothing', { skip: none }, async () => {
  const good = await L.lookAt(sandbox);
  assert.deepEqual(good.looks.map((l) => [l.page, l.width, l.blank, kinds(l)]), [['/', 1280, false, []], ['/', 390, false, []]]);
  assert.equal(good.looks[0].png.subarray(1, 4).toString(), 'PNG');
  page(GOOD.replace('<button', '<p style="color:#bbb">Faint</p><div class="bar" style="width:700px">Long</div><img src="/no.png"><button style="width:14px;height:14px;padding:0"></button><button').replace('app.js', 'data:text/javascript,throw new Error("broken")'));
  const { looks: [wide, phone] } = await L.lookAt(sandbox);
  assert.deepEqual(kinds(wide), ['contrast', 'error', 'image', 'name']);
  assert.deepEqual(kinds(phone), ['contrast', 'error', 'image', 'name', 'small', 'wide']);
  assert.match(L.report([phone]), /wider than the screen, because of <div\.bar> "Long"/);
  assert.match(L.report([phone]), /<p> "Faint" is hard to read: its contrast is 1\.9 and has to be 4\.5 \(#bbbbbb on #ffffff\)/);
});

test('text under something painted over it is told, and what is behind an open box is not', { skip: none }, async () => {
  const over = (how) => GOOD.replace('</h1>', `</h1><div style="${how}"><div style="background:#fff;width:300px;height:200px;margin:0">A box</div></div>`);
  page(over('position:absolute;top:0;left:0'));
  assert.ok((await L.lookAt(sandbox)).looks.some((l) => kinds(l).includes('covered')));
  page(over('position:fixed;inset:0;background:#0008'));
  assert.ok((await L.lookAt(sandbox)).looks.every((l) => !kinds(l).includes('covered')));
});

test('a run that empties a page is refused, one that makes it worse is told, and the next one starts from there', { skip: none }, async () => {
  const id = startIteration('test');
  db.prepare('UPDATE iterations SET base_commit = ? WHERE id = ?').run(base, id);
  const check = (files = ['index.html']) => L.checkScreen(sandbox, { iterationId: id, baseCommit: base, files });
  assert.equal((await check(['server.py'])).skipped, true, 'nothing of the interface changed');
  page('<!doctype html><html><body><div id="root"></div></body></html>');
  const empty = await check();
  assert.deepEqual([empty.ok, empty.detail], [false, 'the page / is empty, and it was not before this change']);
  page(GOOD.replace('<p>', '<p style="color:#ccc">'));
  const worse = await check();
  assert.equal(worse.ok, true);
  assert.match(worse.output, /hard to read/);
  const seen = L.looksOfRun(id);
  assert.equal(seen.length, 2, 'the pictures of the earlier attempt are gone');
  assert.ok(seen[0].before && seen[0].changed > 0 && seen[0].changed < 0.1);
  assert.deepEqual(seen[0].problems.map((p) => p.isNew), [true]);
  assert.equal(L.picture(seen[0].id).subarray(1, 4).toString(), 'PNG');
  L.lookCommitted(id, 'f'.repeat(40));
  assert.equal((await L.looksOfCommit('f'.repeat(40), { build: false })).length, 2);
});

test('an agent of the interface looks at its work, and only a model of this machine that has eyes gets the picture', { skip: none }, async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => ({ ok: true, json: async () => (String(url).endsWith('/api/tags') ? { models: [{ name: 'eyes:8b', size: 5e9 }, { name: 'blind:8b', size: 5e9 }] } : String(url).endsWith('/api/ps') ? { models: [] } : { capabilities: ['completion', 'tools', ...(JSON.parse(init.body).model === 'eyes:8b' ? ['vision'] : [])], model_info: {} }) });
  await detectModels();
  globalThis.fetch = real;
  assert.deepEqual([L.hasEyes('eyes:8b'), L.hasEyes('blind:8b')], [true, false]);
  model.answer = (r) => {
    const n = r.messages.filter((m) => m.role === 'tool').length;
    return { toolCalls: [[{ name: 'write_file', args: { path: 'index.html', content: GOOD.replace('Welcome', 'Hello') } }], [{ name: 'look_at_page' }], [{ name: 'finish', args: { summary: 'done' } }]][Math.min(n, 2)] };
  };
  for (const [name, sees] of [['eyes:8b', true], ['blind:8b', false]]) {
    model.requests.length = 0;
    await runTask(sandbox, { ref: 'x', kind: 'improvement', title: 'A warmer title', agent: 'ux', area: 'web', files: ['index.html'], steps: [] }, { model: name });
    const last = model.requests.at(-1).messages;
    assert.match(last.find((m) => m.role === 'tool' && /1280 px/.test(m.content)).content, /nothing wrong that can be measured/);
    assert.equal(last.some((m) => m.images?.length === 2), sees, name);
  }
});

test('nothing is opened when the code of a change may run only in a container, or without a browser', async () => {
  setIsolationRequired(true);
  assert.match((await L.lookAt(sandbox)).why, /only in a container/);
  setIsolationRequired(false);
  process.env.ISL_BROWSER = '';
  assert.match((await L.lookAt(sandbox)).why, /no Edge, Chrome or Chromium/);
  await assert.rejects(openBrowser(), /no browser/);
  delete process.env.ISL_BROWSER;
  assert.deepEqual(L.setPagesToLookAt([' /a ', '/a', '/b?x=1']), ['/a', '/b?x=1']);
  for (const wrong of [['//evil.test/x'], ['/\\evil.test'], ['https://evil.test'], ['/1', '/2', '/3', '/4', '/5', '/6']]) assert.throws(() => L.setPagesToLookAt(wrong));
  assert.deepEqual(L.setPagesToLookAt([]), ['/']);
});

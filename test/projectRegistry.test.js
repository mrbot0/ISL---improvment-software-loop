import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import express from 'express';
import { DATA_DIR } from '../src/config.js';
import { closeProjectDb, initCoreSchema } from '../src/db.js';
import { attachUser } from '../src/platform/authMiddleware.js';
import { capabilityFor, enforceAccess, rejectForeignOrigin, requireSession } from '../src/platform/accessPolicy.js';
import { mountPlatformRoutes } from '../src/platform/routes.js';
import { activateProject, findFiles } from '../src/platform/activeProject.js';
import { browseFolders, createProject, getProject, updateProject } from '../src/platform/projects.js';
import { answerQuestion, listQuestions, replaceQuestions } from '../src/context/contextDb.js';
import { createSession, createUser } from '../src/platform/users.js';

/** The list of projects, choosing the folder of a new one, and finding a file in the open one. */
const root = fs.mkdtempSync(path.join(DATA_DIR, 'code-'));
const write = (rel, text = 'x\n') => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
for (const f of ['shop/lib/orders.py', 'shop/lib/deep/orders_report.py', 'shop/docs/readme.md', 'shop/.env', 'shop/node_modules/orders/index.js', 'blog/index.html', 'notes.txt', '.cache/x']) write(f);
const git = (...args) => execFileSync('git', ['-C', path.join(root, 'shop'), '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { stdio: 'pipe' });
git('init', '-b', 'main');
git('add', 'lib', 'docs');
git('commit', '-m', 'first');
git('checkout', '-q', '-b', 'agents/auto-improve');
write('shop/lib/orders_of_the_agents.py');
git('add', 'lib');
git('commit', '-m', 'second');
git('checkout', '-q', 'main');

const shop = createProject({ name: 'Shop', codePath: path.join(root, 'shop') });
const blog = createProject({ name: 'Blog', codePath: path.join(root, 'blog') });
activateProject(shop.id);
initCoreSchema();

const app = express();
app.use(rejectForeignOrigin, express.json(), attachUser, requireSession, enforceAccess);
mountPlatformRoutes(app, {});
let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => { server.once('listening', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); closeProjectDb(); try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* the next run empties it */ } });

let count = 0;
const cookieOf = (role) => `isl_session=${createSession(createUser({ email: `u${++count}@example.test`, role, password: randomBytes(9).toString('hex') }).id)}`;
const admin = cookieOf('admin');
const member = cookieOf('user');
const call = async (method, url, body, cookie = admin) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
};
const browse = (dir, cookie) => call('GET', `/api/projects/browse?${new URLSearchParams({ dir })}`, null, cookie);

test('a project cannot lose its name', async () => {
  for (const name of ['', '   ']) assert.equal((await call('PATCH', `/api/projects/${blog.id}`, { name })).status, 400);
  assert.equal(getProject(blog.id).name, 'Blog');
  assert.equal((await call('PATCH', `/api/projects/${blog.id}`, { name: '  Journal ' })).body.name, 'Journal');
  assert.equal(updateProject(blog.id, { description: 'kept' }).name, 'Journal');
  assert.equal((await call('PATCH', '/api/projects/nobody', { name: 'x' })).status, 404);
  assert.equal((await call('PATCH', `/api/projects/${blog.id}`, { codePath: path.join(root, 'notes.txt') })).status, 400, 'a file is not a folder');
});

test('the folder of a project is a full path, and its base a branch and not an option of git', async () => {
  for (const [method, url, body] of [
    ['POST', '/api/projects', { name: 'Half', codePath: 'src' }], ['POST', '/api/projects', { name: 'Dot', codePath: '.' }],
    ['PATCH', `/api/projects/${blog.id}`, { codePath: 'src' }], ['POST', `/api/projects/${blog.id}/source`, { codePath: 'src' }],
  ]) assert.deepEqual([(await call(method, url, body)).status, url], [400, url], 'it would depend on where ISL was started from');
  assert.equal(getProject(blog.id).codePath, path.join(root, 'blog'));
  // `git diff --output=x...work` writes a file called `x...work`.
  for (const baseBranch of ['--output=made', '-q', 'a b', 'main..dev', 'main:lib', 'main~1']) {
    assert.equal((await call('POST', '/api/projects', { name: 'Odd', codePath: path.join(root, 'blog'), baseBranch })).status, 400, baseBranch);
    assert.equal((await call('PATCH', `/api/projects/${blog.id}`, { baseBranch })).status, 400, baseBranch);
  }
  for (const baseBranch of ['release/2.x', 'develop', '', null]) assert.equal((await call('PATCH', `/api/projects/${blog.id}`, { baseBranch })).status, 200, String(baseBranch));
});

test('the open project cannot be archived, and an archived one cannot be opened', async () => {
  for (const [method, url, body] of [['POST', `/api/projects/${shop.id}/archive`], ['PATCH', `/api/projects/${shop.id}`, { archived: true }]]) {
    const r = await call(method, url, body);
    assert.equal(r.status, 409);
    assert.match(r.body.error, /open/i);
  }
  assert.equal(getProject(shop.id).archived, false);
  assert.equal((await call('POST', `/api/projects/${blog.id}/archive`)).body.archived, true);
  assert.equal((await call('POST', '/api/projects/active', { id: blog.id })).status, 409);
  assert.equal((await call('PATCH', `/api/projects/${blog.id}`, { archived: false })).body.archived, false);
});

test('answering a question that is gone says so', () => {
  replaceQuestions([{ question: 'Who uses it?', source: 'pending' }]);
  const [{ id }] = listQuestions();
  assert.equal(answerQuestion(id, 'Shops').answer, 'Shops');
  assert.throws(() => answerQuestion(id + 999, 'late'), { status: 404, message: /question/i });
  assert.throws(() => answerQuestion(Number.NaN, 'late'), { status: 404 });
});

test('folders are browsed one at a time: folders only, and nothing hidden', async () => {
  const { status, body } = await browse(root);
  assert.equal(status, 200);
  assert.deepEqual(body, { cwd: root, parent: path.dirname(root), dirs: ['blog', 'shop'], isRepo: false });
  assert.equal((await browse(path.join(root, 'shop'))).body.isRepo, true);
  assert.deepEqual((await browse(path.join(root, 'blog', '..', 'shop', 'lib'))).body.dirs, ['deep'], 'and the path comes back written plainly');
});

test('browsing starts from the top of the machine', async () => {
  const top = await browseFolders('');
  assert.equal(top.parent, null);
  assert.ok(top.dirs.length > 0);
  if (process.platform === 'win32') {
    assert.equal(top.cwd, '');
    const drive = path.parse(root).root;
    assert.ok(top.dirs.includes(drive), `${drive} is not in ${top.dirs}`);
    const inside = await browseFolders(drive);
    assert.equal(inside.parent, '', 'and back to the list of drives');
    assert.ok(!inside.dirs.some((d) => /^(\$|\.|Windows$|System Volume Information$|ProgramData$)/i.test(d)), String(inside.dirs));
  } else {
    assert.equal(top.cwd, '/');
    assert.ok(!top.dirs.some((d) => ['proc', 'sys', 'dev'].includes(d)));
  }
});

test('a folder that cannot be shown gives a plain reason', async () => {
  const said = async (dir) => { const r = await browse(dir); return [r.status, r.body.error]; };
  assert.deepEqual(await said('src/lib'), [400, 'Give the full path of the folder.']);
  assert.deepEqual(await said(path.join(root, 'nowhere')), [404, 'This folder does not exist.']);
  assert.deepEqual(await said(path.join(root, 'notes.txt')), [400, 'This is a file, not a folder.']);
  assert.equal((await browse(`${root}\0`)).status, 400);
});

test('a folder that does not answer is not waited for', { timeout: 5000 }, async (t) => {
  t.mock.method(fs.promises, 'readdir', () => new Promise(() => {}));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked = assert.rejects(browseFolders(root), { status: 504, message: /not answer/ });
  t.mock.timers.tick(60_000);
  await asked;
});

test('a page of another site cannot send ISL to look at a folder', async () => {
  // Opening `\\\\their-computer\\x` gives that computer the credentials of this one.
  const from = async (site) => (await fetch(`${base}/api/projects/browse?${new URLSearchParams({ dir: root })}`, { headers: { cookie: admin, 'sec-fetch-site': site } })).status;
  assert.deepEqual([await from('same-origin'), await from('none')], [200, 200]);
  assert.deepEqual([await from('same-site'), await from('cross-site')], [403, 403], 'the application under improvement is another port of localhost');
});

test('only an administrator looks at the folders of the machine', async () => {
  assert.equal((await browse(root, member)).status, 403);
  assert.equal(capabilityFor('GET', '/api/projects/browse'), 'governance.write');
  assert.equal(capabilityFor('GET', '/api/projects'), null, 'the list of projects stays open to who is signed in');
});

test('a file is found by a piece of its name, on the disk and on the branch of the agents', async () => {
  const names = async (...args) => (await findFiles(...args)).files;
  assert.deepEqual(await names('orders'), ['lib/orders.py', 'lib/deep/orders_report.py'], 'the closest name first, and nothing from node_modules');
  assert.deepEqual(await names('ORDERS report'), ['lib/deep/orders_report.py'], 'every word must be there');
  assert.deepEqual(await names('deep/'), ['lib/deep/orders_report.py'], 'with a slash it looks at the folders too');
  assert.deepEqual(await names('env'), [], 'never a file of secrets');
  assert.deepEqual(await names('agents', 'work'), ['lib/orders_of_the_agents.py']);
  assert.deepEqual(await names('agents'), []);
  assert.deepEqual(await findFiles('  '), { files: [], more: false, partial: false });
  for (let i = 0; i < 130; i++) write(`shop/many/f${i}.txt`);
  const many = await findFiles('.txt');
  assert.deepEqual([many.files.length, many.more], [100, true]);
  const r = await call('GET', '/api/files/search?q=orders&ref=main', null, member);
  assert.deepEqual([r.status, r.body.files[0]], [200, 'lib/orders.py']);
  assert.equal(capabilityFor('GET', '/api/files/search'), 'code.read');
});

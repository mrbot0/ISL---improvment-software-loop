import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { promptOf, startFakeModel } from './helpers/fakeModel.js';

/**
 * A project is a software that does not exist yet, or one to improve. What is answered when it is added has to reach who
 * plans, who writes and who judges; and a software that starts from nothing has to get to its first commit.
 */
const model = await startFakeModel(); // before anything that loads the configuration
const { tempDir } = await import('./tempDir.js');
const { closeProjectDb, db, getSetting } = await import('../src/db.js');
const { attachUser } = await import('../src/platform/authMiddleware.js');
const { enforceAccess, rejectForeignOrigin, requireSession } = await import('../src/platform/accessPolicy.js');
const { mountPlatformRoutes } = await import('../src/platform/routes.js');
const { activateProject } = await import('../src/platform/activeProject.js');
const { getProject } = await import('../src/platform/projects.js');
const { pdb } = await import('../src/platform/platformDb.js');
const { setProjectFolders } = await import('../src/platform/projectFolders.js');
const { createSession, createUser } = await import('../src/platform/users.js');
const { listQuestions, replaceQuestions } = await import('../src/context/contextDb.js');
const { briefingFor } = await import('../src/context/fleetBriefing.js');
const { projectContextBlurb } = await import('../src/context/contextManager.js');
const { listNotes } = await import('../src/research/notes.js');
const it = await import('../src/db_iteration.js');

const root = fs.realpathSync.native(tempDir('new-project')); // the folder of the temporary files can be written in a short way
const at = (...parts) => path.join(root, ...parts);
const git = (folder, ...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const app = express();
app.use(rejectForeignOrigin, express.json(), attachUser, requireSession, enforceAccess);
mountPlatformRoutes(app, {});
let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0; await new Promise((r) => { server.once('listening', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { server.close(); closeProjectDb(); await model.close(); });

const person = (email, role) => { const u = createUser({ email, role, password: randomBytes(9).toString('hex') }); return { ...u, cookie: `isl_session=${createSession(u.id)}` }; };
const admin = person('admin@example.test', 'admin');
const call = async (method, url, body, who = admin) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: who.cookie }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
};
const add = (body, who) => call('POST', '/api/projects', body, who);
const FLOWERS = {
  what: 'People order flowers and the shop delivers them.\nThe shop sees the orders of the day.', who: 'The customers of one shop', first: '- See the flowers\n2) Order a bunch\n\n* Pay it', form: 'A web application',
  never: 'An order that is paid and not delivered',
};

test('a software from nothing gets its folder, its history, and the work in the right order', async () => {
  const folder = at('flowers');
  const r = await add({ name: 'Flowers', codePath: folder, kind: 'new', brief: { answers: FLOWERS } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.kind, r.body.baseBranch, r.body.description, r.body.git.files], ['new', 'main', 'People order flowers and the shop delivers them.', 2]);
  assert.equal(git(folder, 'log', '--format=%s', 'main'), 'Flowers: what it has to do');
  assert.match(fs.readFileSync(path.join(folder, 'README.md'), 'utf8'), /# Flowers\n\nPeople order[\s\S]*- Order a bunch[\s\S]*paid and not delivered/);
  assert.match(git(folder, 'show', 'main:.gitignore'), /node_modules\/[\s\S]*\.env/);

  activateProject(r.body.id);
  const work = it.listFeatures({ limit: 50 });
  const foundations = work.find((f) => f.stage === 1);
  assert.match(foundations.title, /foundations of Flowers/);
  assert.match(foundations.description, /Nobody said which language/);
  assert.deepEqual(work.filter((f) => f.stage === 2).map((f) => f.title), ['See the flowers', 'Order a bunch', 'Pay it']);
  assert.deepEqual(it.pickFeatures(5).map((f) => f.id), [foundations.id], 'nothing else can start before');
  it.markFeatureDone(foundations.id, 1);
  assert.equal(it.pickFeatures(5).length, 3, 'then all of them');
  assert.match(getSetting('projectGoal', null).text, /^People order flowers/);

  // Opened again, nothing is done twice; and what they answered can be corrected without coming back.
  const said = listQuestions().length;
  assert.equal(pdb.prepare('SELECT brief FROM projects WHERE id = ?').get(r.body.id).brief, null);
  activateProject(r.body.id);
  assert.deepEqual([it.listFeatures({ limit: 50 }).length, listQuestions().length], [work.length, said]);
});

test('who plans, who writes and who judges know what was answered, before and after ISL reads the project', () => {
  for (const [who, text] of [['planner', briefingFor('planner')], ['surveyor', briefingFor('surveyor')], ['reviewer', briefingFor('reviewer')], ['security', briefingFor('security')], ['writer', projectContextBlurb()]]) {
    assert.match(text, /set by the operator:[\s\S]*What must never happen\? → An order that is paid and not delivered/, who);
    assert.equal(text.split('paid and not delivered').length, 2, `${who} is told once`);
  }
  replaceQuestions([{ question: 'Who are the suppliers?', source: 'pending' }]);
  assert.match(briefingFor('planner'), /paid and not delivered/, 'reading the project does not take it away');
});

test('the four who look online are asked only when it was wanted, and the answers leave without the name of the project', async () => {
  assert.equal(listNotes().length, 0);
  const r = await add({ name: 'Secret name', codePath: at('parcels'), kind: 'new', brief: { answers: { what: 'Couriers scan parcels and see the way to go', stack: 'Kotlin' }, look: true } });
  activateProject(r.body.id);
  const notes = listNotes();
  assert.equal(notes.length, 4);
  assert.match(notes[0].question, /Kotlin[\s\S]*Couriers scan parcels/);
  assert.ok(notes.every((n) => !n.question.includes('Secret name')));
  assert.equal(it.listFeatures({ limit: 50 }).filter((f) => f.stage === 2).length, 1, 'nobody said what comes first: the main thing it is for');
});

test('a software that exists: what is wrong and what is missing become work, and its files stay as they are', async (t) => {
  // As where a capital letter counts, on every system: there git does not see .ENV in a rule about .env.
  const before = { ...process.env };
  Object.assign(process.env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.ignorecase', GIT_CONFIG_VALUE_0: 'false' });
  t.after(() => { for (const k of ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0']) if (k in before) process.env[k] = before[k]; else delete process.env[k]; });
  const folder = at('shop');
  for (const [rel, text] of Object.entries({ 'src/index.js': 'export const a = 1;\n', '.env': 'KEY=1\n', 'deep/.ENV.local': 'KEY=2\n', 'deep/a [1] key/x.PEM': 'KEY=3\n', 'node_modules/x/index.js': 'x\n' })) {
    fs.mkdirSync(path.dirname(path.join(folder, rel)), { recursive: true });
    fs.writeFileSync(path.join(folder, rel), text);
  }
  assert.equal((await call('POST', '/api/projects/validate-path', { path: folder })).body.history, 'none');
  const brief = { answers: { better: 'It is slow on Mondays', wrong: 'The total is wrong with two discounts\nThe mail arrives twice', missing: 'An export of the orders', never: 'The addresses of the API' } };
  const r = await add({ name: 'Shop', codePath: folder, kind: 'existing', brief, startGit: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(git(folder, 'ls-files'), 'src/index.js', 'no secret and no dependency in the history');
  assert.ok(!fs.existsSync(path.join(folder, '.gitignore')) && !fs.existsSync(path.join(folder, 'README.md')));
  assert.equal(git(folder, 'status', '--porcelain'), '', 'and they are not in the way either');
  assert.equal((await call('POST', '/api/projects/validate-path', { path: folder })).body.history, 'ready');

  activateProject(r.body.id);
  assert.deepEqual(it.pickFeatures(5).map((f) => f.title), ['The total is wrong with two discounts', 'The mail arrives twice', 'An export of the orders']);
  assert.equal(getSetting('projectGoal', null).text, 'It is slow on Mondays');
  assert.equal(listNotes().length, 0);
});

test('what cannot be is said before a folder is made', async () => {
  const brief = { answers: { what: 'x' } };
  const cases = [
    [{ name: 'A', kind: 'new', codePath: at('a') }, 400, /needs an answer/],
    [{ name: 'A', kind: 'odd', codePath: at('a'), brief }, 400, /new software or one that exists/],
    [{ name: ' ', kind: 'new', codePath: at('a'), brief }, 400, /name is required/],
    [{ name: 'A', kind: 'new', codePath: at('a'), brief, baseBranch: '--output=x' }, 400, /name of a branch/],
    [{ name: 'A', kind: 'new', codePath: at('a'), brief: { answers: { what: 'x', form: 'a spaceship' } } }, 400, /Choose one/],
    [{ name: 'A', kind: 'new', codePath: at('a'), brief: { answers: { what: 'x'.repeat(1501) } } }, 400, /under 1500/],
    [{ name: 'A', kind: 'new', codePath: at('a'), brief: { answers: { what: 'x', first: 'one\n'.repeat(31) } } }, 400, /at most 30/],
    [{ name: 'A', kind: 'new', codePath: 'a', brief }, 400, /full path/],
    [{ name: 'A', kind: 'new', codePath: at('no', 'a'), brief }, 400, /goes in does not exist/],
    [{ name: 'A', kind: 'new', codePath: at('a:b'), brief }, 400, /name of a folder/],
    [{ name: 'A', kind: 'new', codePath: at('shop'), brief }, 409, /already something/],
    [{ name: 'A', kind: 'new', codePath: at('shop', 'a'), brief }, 409, /inside a git repository/],
    [{ name: 'A', kind: 'existing', codePath: at('a'), brief: { answers: { better: 'x' } } }, 400, /does not exist/],
  ];
  for (const [body, status, why] of cases) {
    const r = await add(body);
    assert.equal(r.status, status, JSON.stringify([body, r.body]).slice(0, 300));
    assert.match(r.body.error, why);
  }
  assert.ok(!fs.existsSync(at('a')));
  assert.equal((await call('POST', '/api/projects/validate-path', { path: at('a'), fresh: true })).body.fresh, true);
  assert.equal((await call('POST', '/api/projects/validate-path', { path: at('shop'), fresh: true })).status, 409);
});

test('an empty folder, or one git was started in, can be the one of a new software', async () => {
  fs.mkdirSync(at('empty')); fs.mkdirSync(at('begun'));
  git(at('begun'), 'init', '-q', '-b', 'trunk');
  for (const name of ['empty', 'begun']) {
    const r = await add({ name, codePath: at(name), kind: 'new', baseBranch: 'develop', brief: { answers: { what: 'x' } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(git(at(name), 'branch', '--show-current'), 'develop');
  }
});

test('who may add projects only in some folders makes new ones there, and nowhere else', async () => {
  fs.mkdirSync(at('named')); fs.mkdirSync(at('named', 'theirs')); fs.mkdirSync(at('other'));
  setProjectFolders([at('named')]);
  const ann = person('ann@example.test', 'user');
  pdb.prepare('UPDATE users SET rights = ? WHERE id = ?').run(JSON.stringify(['projects.manage']), ann.id);
  await add({ name: 'Theirs', codePath: at('named', 'theirs') });
  const brief = { answers: { what: 'x' } };
  const mine = await add({ name: 'Mine', codePath: at('named', 'mine'), kind: 'new', brief }, ann);
  assert.equal(mine.status, 200, JSON.stringify(mine.body));
  assert.equal(pdb.prepare('SELECT role FROM project_roles WHERE project_id = ? AND user_id = ?').get(mine.body.id, ann.id).role, 'owner');
  for (const place of [at('other', 'x'), at('named', '..', 'other', 'x'), at('named', 'theirs', 'x'), at('named', 'theirs'), at('nowhere', 'x')]) {
    const r = await add({ name: 'X', codePath: place, kind: 'new', brief }, ann);
    assert.equal(r.status, 403, `${place} ${JSON.stringify(r.body)}`);
  }
  // The place is right and what is there leads out of it: a link, and a repository kept elsewhere.
  fs.mkdirSync(at('other', 'target')); fs.symlinkSync(at('other', 'target'), at('named', 'link'), 'junction');
  fs.mkdirSync(at('other', 'kept')); git(at('other', 'kept'), 'init', '-q');
  fs.mkdirSync(at('named', 'pointer')); fs.writeFileSync(at('named', 'pointer', '.git'), `gitdir: ${at('other', 'kept', '.git')}\n`);
  for (const name of ['link', 'pointer']) assert.equal((await add({ name: 'X', codePath: at('named', name), kind: 'new', brief }, ann)).status, 403, name);
  assert.deepEqual(fs.readdirSync(at('other', 'target')), []);
  assert.ok(!fs.existsSync(at('other', 'x')) && !fs.existsSync(at('named', 'theirs', 'x')));
  assert.equal(getProject(mine.body.id).codePath, at('named', 'mine'));
});

/* ------------------------------ the first run ------------------------------ */

test('from an empty folder to the first commit of the agents', async () => {
  const { runIteration } = await import('../src/iteration/engine.js');
  const { listProjects } = await import('../src/platform/projects.js');
  activateProject(listProjects().find((p) => p.name === 'Flowers').id);
  it.setFeatureStatus(it.listFeatures({ limit: 50 }).find((f) => f.stage === 1).id, 'pending');
  const main = git(at('flowers'), 'rev-parse', 'main');
  const ref = () => `feat:${it.pickFeatures(1)[0].id}`;
  const FILES = {
    'package.json': '{ "name": "flowers", "type": "module", "scripts": { "test": "node --test" } }\n',
    'src/shop/flowers.js': "export const flowers = () => ['rose', 'tulip'];\n",
    'test/flowers.test.js': "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { flowers } from '../src/shop/flowers.js';\ntest('there are flowers', () => assert.equal(flowers().length, 2));\n",
  };
  const tool = (name, args = {}) => ({ toolCalls: [{ name, args }] });
  let planned = '', surveyed = 0;
  model.answer = (r) => {
    const p = r.format?.properties ?? {};
    if (r.tools?.length) {
      const steps = [...Object.entries(FILES).map(([file, content]) => tool('write_file', { path: file, content })), tool('run_tests'), tool('finish', { summary: 'it starts' })];
      return steps[Math.min(r.messages.filter((m) => m.role === 'assistant').length, steps.length - 1)];
    }
    if (p.tasks?.items?.properties?.agent) {
      planned = promptOf(r);
      return JSON.stringify({ title: 'Foundations', theme: 'quality', tasks: [{ ref: ref(), title: 'Lay the foundations', rationale: 'there is no code', agent: 'quality', files: Object.keys(FILES), dependsOn: [], steps: ['write them'], acceptance: 'the test passes', breaks: [], integration: '', defect: false, stages: [] }] });
    }
    if (p.tasks) return JSON.stringify({ tasks: [] });
    if (p.score) return JSON.stringify({ score: 92, reason: 'It does what it says.' });
    if (p.points) return JSON.stringify({ points: [] });
    if (p.items) { surveyed++; return JSON.stringify({ items: [] }); }
    return '{}';
  };
  const run = await runIteration({ trigger: 'manual' });
  assert.equal(run.status, 'committed', run.error);
  assert.match(git(at('flowers'), 'show', `${run.commitSha}:src/shop/flowers.js`), /tulip/, 'a folder nobody had made is not a wrong path');
  assert.equal(git(at('flowers'), 'rev-parse', 'main'), main);
  assert.match(planned, /NOTHING IS WRITTEN YET/);
  assert.match(planned, /paid and not delivered/);
  assert.deepEqual(JSON.parse(db.prepare('SELECT files FROM tasks').get().files).sort(), Object.keys(FILES).sort());
  assert.equal(surveyed, 0, 'nobody is asked to review nothing');
  assert.equal(it.pickFeatures(5).length, 3, 'and its features can start');
});

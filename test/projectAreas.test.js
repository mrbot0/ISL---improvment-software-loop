import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** The areas of a project are its own folders, for every part of ISL that asks. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-areas-'));
process.env.ISL_DATA_DIR = path.join(tmp, 'data');

const { resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { closeProjectDb, db, getSetting, initCoreSchema, openProjectDb, setSetting } = await import('../src/db.js');
const { addFeature, finishTask, listFeatures, startIteration, startTask, updateIteration } = await import('../src/db_iteration.js');
const { projectAreas, situationSnapshot } = await import('../src/context/contextAgent.js');
const { scanFiles, seedStructuralBacklog } = await import('../src/iteration/structuralScan.js');
const { seedCoverageBacklog } = await import('../src/iteration/coverageScan.js');
const { ideaArea, topicsFor, ideaPrompt } = await import('../src/iteration/researcher.js');
const { inGoalArea } = await import('../src/iteration/planner.js');
const { inferArea, prioritise, recordedArea } = await import('../src/core/decisionNetwork.js');
const { focusShare, getScope, setScope } = await import('../src/core/scope.js');
const { suspects } = await import('../src/workbench/workbenchAgent.js');
const { blastRadius, invalidateBlastGraph } = await import('../src/iteration/blastRadius.js');
const { genreOf, modelOutcomeLedger, outcomeFor, recordModelAttempt } = await import('../src/core/modelOutcomes.js');
const { mountFeatureRoutes } = await import('../src/platform/featureRoutes.js');
const { default: express } = await import('express');

openProjectDb(path.join(tmp, 'p.sqlite'));
initCoreSchema();
test.after(async () => { closeProjectDb(); (await import('../src/platform/platformDb.js')).pdb.close(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* somebody still holds it */ } });

function project(name, files) {
  const root = path.join(tmp, name);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  setActiveProjectConfig(resolveProjectConfig({ id: name, codePath: root, baseBranch: 'main' }));
  db.exec('DELETE FROM features');
  return root;
}
const many = (n, line = 'x();\n') => line.repeat(n);
const monorepo = () => project('mono', {
  'packages/core/package.json': '{}', 'packages/core/a.js': '', 'packages/core/b.js': '',
  'cmd/main.go': 'package main\n', 'docs/guide.md': '', 'tests/all.test.js': '', 'setup.py': '',
});

test('the areas are the folders and packages that hold code, the largest first', () => {
  monorepo();
  assert.deepEqual(projectAreas(), ['packages/core', 'cmd']);
  project('pair', { 'backend/app/main.py': '', 'backend/app/db.py': '', 'frontend/src/a.ts': '', 'mobile/lib/main.dart': '' });
  assert.deepEqual(projectAreas(), ['backend', 'frontend', 'mobile']);
  project('flat', { 'main.c': '' });
  assert.deepEqual(projectAreas(), []);
});

test('every language is scanned, and a test is a test wherever the project keeps it', () => {
  project('scan', { 'app/Main.kt': 'x', 'app/core.rs': 'x', 'app/__tests__/helper.js': 'x', 'tests/run.py': 'x', 'app/a.test.js': 'x', 'app/notes.md': 'x', 'target/debug/gen.rs': 'x' });
  assert.deepEqual(scanFiles().map((f) => [f.file, f.isTest]).sort(), [
    ['app/Main.kt', false], ['app/__tests__/helper.js', true], ['app/a.test.js', true], ['app/core.rs', false], ['tests/run.py', true],
  ]);
});

test('work found by reading the code is filed under the folder it is in', () => {
  project('seeds', { 'packages/core/go.mod': '', 'packages/core/big.go': many(600, 'if x { y() }\n'), 'cli/services_list.js': many(600, 'if (x) y();\n'),
    'packages/core/auth.js': 'export const a = 1;\n', 'cli/login.js': 'export const b = 1;\n' });
  seedStructuralBacklog();
  assert.deepEqual(Object.fromEntries(listFeatures().map((f) => [/\S+\.\w+/.exec(f.title)[0], f.area])), { 'packages/core/big.go': 'packages/core', 'cli/services_list.js': 'cli' });
  db.exec('DELETE FROM features');
  seedCoverageBacklog();
  assert.deepEqual([...new Set(listFeatures().map((f) => f.area))].sort(), ['cli', 'packages/core']);
});

test('research is asked for the areas the project has, and files an idea under one of them', () => {
  monorepo();
  const { system, user } = ideaPrompt({ count: 3 });
  assert.match(system, /"packages\/core"\|"cmd"\|"docs"/);
  // The first lines are the operator's own mix of themes.
  assert.doesNotMatch(system.slice(system.indexOf('You are')) + user, /backend|frontend|full-?stack/i);
  assert.equal(ideaArea({ area: 'cmd' }), 'cmd');
  assert.equal(ideaArea({ area: 'docs' }), 'docs');
  assert.equal(ideaArea({ area: 'backend', files: ['packages/core/a.js'] }), 'packages/core');
  const all = topicsFor({ whatItIs: 'A log parser' });
  const topics = all.slice(all.pinned); // the first ones are the operator's own
  assert.ok(!topics.some((t) => /\bUI\b|\bUX\b|frontend|web app/i.test(t)), topics.join('\n'));
  project('screens', { 'app/Home.vue': '' });
  const screens = topicsFor({ whatItIs: 'A shop' });
  assert.ok(screens.slice(screens.pinned).some((t) => /\bUX\b/.test(t)));
  assert.match(ideaPrompt({ count: 3 }).user, /interface/i);
});

test('an objective can be linked to any area of the project', async () => {
  monorepo();
  const app = express();
  app.use(express.json());
  mountFeatureRoutes(app);
  const server = http.createServer(app);
  await new Promise((ok) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', ok); });
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/goal`;
    const post = async (body) => (await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    const none = ({ text, area, areas, progress }) => assert.deepEqual({ text, area, areas, progress }, { text: '', area: '', areas: ['packages/core', 'cmd'], progress: null });
    none(await (await fetch(url)).json());
    const saved = await post({ text: 'Faster', area: 'cmd' });
    assert.deepEqual([saved.area, saved.areas], ['cmd', ['packages/core', 'cmd']]);
    assert.equal(getSetting('projectGoal').area, 'cmd');
    assert.equal(getSetting('projectGoal').areas, undefined);
    assert.equal((await post({ text: 'Faster', area: 'backend' })).area, '');
    assert.equal((await post({ text: 'Faster' })).area, '');
    // One set before stays, even if the project no longer has that area.
    setSetting('projectGoal', { text: 'Old', area: 'infra' });
    assert.equal((await post({ text: 'Old, reworded', area: 'infra' })).area, 'infra');
    none(await post({ text: '' }));
  } finally {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
  }
});

test('the plan prefers the work that is in the area of the objective', () => {
  project('goal', { 'backend/a.py': '', 'mobile/lib/a.dart': '' });
  const c = Object.fromEntries(prioritise([
    { ref: 'fn', file: 'mobile/lib/a.dart' }, { ref: 'other', file: 'backend/a.py' },
    { ref: 'feat', file: null, backlogArea: 'mobile' }, { ref: 'none', file: null, backlogArea: null },
  ]).map((x) => [x.ref, inGoalArea(x, 'mobile')]));
  assert.deepEqual(c, { fn: true, other: false, feat: true, none: false });
  assert.equal(inGoalArea({ area: 'backend' }, ''), false);
});

test('what was recorded as backend in a project without one still counts', () => {
  monorepo();
  const run = (area, files, model = 'small') => {
    const it = startIteration('loop', 'base');
    const taskId = startTask(it, { kind: 'improvement', title: 't', area, agent: 'quality', files });
    recordModelAttempt({ taskId, role: 'implement', model, paramsB: 7 });
    finishTask(taskId, 'done', '', files);
    updateIteration(it, { status: 'committed' });
  };
  run('backend', ['packages/core/a.js']);
  run('backend', ['packages/core/b.js']);
  run('packages/core', ['packages/core/a.js']);
  run('backend', ['cmd/main.go']);
  assert.equal(outcomeFor('small', 'implement', 'improvement/packages/core').landed, 3);
  assert.equal(outcomeFor('small', 'implement', 'improvement/cmd').landed, 1);
  assert.equal(outcomeFor('small', 'implement').landed, 4);
  assert.deepEqual(modelOutcomeLedger({ model: 'small' }).map((r) => [r.genre, r.trials, r.paramsB]), [['improvement/packages/core', 3, 7], ['improvement/cmd', 1, 7]]);
  assert.equal(modelOutcomeLedger({ model: 'small', limit: 1 }).length, 1);
  assert.equal(genreOf({ kind: 'improvement', area: 'backend', files: ['cmd/main.go'] }), 'improvement/cmd');
  assert.equal(genreOf({ kind: 'improvement', area: 'backend', files: '["cmd/main.go"]' }), 'improvement/cmd');
});

test('the agents are told what recently landed', () => {
  const it = startIteration('loop', 'base');
  updateIteration(it, { status: 'committed', commitSha: 'abcdef1234567', planTitle: 'Faster start' });
  const [last] = situationSnapshot().recentlyLanded;
  assert.deepEqual([last.sha, last.title], ['abcdef12', 'Faster start']);
});

test('in a project with a backend folder, the other folders keep their own name', () => {
  project('three', { 'backend/app/main.py': '', 'mobile/lib/main.dart': '', 'tools/run.py': '' });
  assert.deepEqual([['backend/app/main.py'], ['mobile/lib/main.dart'], ['tools/run.py'], ['compose.yml']].map((f) => inferArea(f)), ['backend', 'mobile', 'tools', 'project']);
  assert.equal(recordedArea('backend', '["mobile/lib/main.dart"]'), 'mobile', 'what was recorded before is read again from its files');
});

test('a project nobody looks at gives no share to the interface, until somebody asks for it', () => {
  setSetting('improvementScope', null);
  project('daemon', { 'cmd/main.go': 'package main\n', 'docs/index.html': '' });
  assert.deepEqual([getScope().focus.ux, getScope().focus.frontend, focusShare().ux], [0, 0, 0]);
  setScope({ focus: { ux: 30 } });
  assert.equal(getScope().focus.ux, 30);
  setSetting('improvementScope', null);
  project('site', { 'src/App.jsx': '' });
  assert.ok(getScope().focus.ux > 0 && getScope().focus.frontend > 0);
});

test('the start repair looks at the files the output names, in any language', () => {
  const root = project('api', { 'app/main.py': 'x', 'cmd/run/main.go': 'x', 'app/late.py': 'x', '.env': 'A=1', 'notes.md': 'x' });
  const output = `File "${path.join(root, 'app/main.py')}", line 3\n./cmd/run/main.go:9:2: undefined: x\nnode_modules/left/pad.js:1\nnotes.md app/gone.py v1.2.3 ../../etc/passwd.py`;
  assert.deepEqual(suspects({ build: { ok: false, output } }, ['app/late.py'], root), ['app/main.py', 'cmd/run/main.go', 'app/late.py']);
  const spaced = path.join(root, 'my shop (new)');
  fs.mkdirSync(path.join(spaced, 'app'), { recursive: true });
  fs.writeFileSync(path.join(spaced, 'app/main.py'), 'x');
  for (const named of [path.join(spaced, 'app', 'main.py'), pathToFileURL(path.join(spaced, 'app/main.py')).href]) {
    assert.deepEqual(suspects({ build: { ok: false, output: `at "${named}":3` } }, [], spaced), ['app/main.py'], named);
  }
});

test('the tests that use a file are known by the names of every language', () => {
  project('py', { 'app/__init__.py': '', 'app/money.py': 'def add(a, b):\n  return a + b\n', 'app/shop.py': 'from .money import add\n', 'app/test_money.py': 'from .money import add\n' });
  invalidateBlastGraph();
  const { tests, dependents } = blastRadius('app/money.py');
  assert.deepEqual({ tests, dependents }, { tests: ['app/test_money.py'], dependents: ['app/shop.py'] });
});

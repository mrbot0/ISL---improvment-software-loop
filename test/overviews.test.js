import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './tempDir.js';
import { projectDbPath, resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { closeProjectDb, db, initCoreSchema, openProjectDb } from '../src/db.js';
import { startIteration, updateIteration } from '../src/db_iteration.js';
import { recordUsage, setRates } from '../src/core/costMeter.js';
import { compareModels } from '../src/core/modelComparison.js';
import { recordModelAttempt } from '../src/core/modelOutcomes.js';
import '../src/core/modelAssignments.js';
import { dependencyGraph, folderGraph, partsOf, projectMap } from '../src/iteration/projectMap.js';
import { decisionsOf, managersOverTime, noteDecision, noteHistory } from '../src/managers/history.js';
import { createProject } from '../src/platform/projects.js';
import { projectsOverview } from '../src/platform/projectsOverview.js';
import { grantRole } from '../src/platform/rbac.js';

/** The pages that show many things at once: what they add up must be what is there. */
const DAY = 86_400_000;
const dir = tempDir('overviews');
const repo = path.join(dir, 'repo');
const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd: repo, stdio: 'pipe' });
const write = (files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), text); } };

write({
  'src/shop/cart.js': "import { price } from '../money/price.js';\nexport const total = (l) => l.map(price);\n",
  'src/money/price.js': 'export const price = (x) => x.price;\n',
  'src/pages/home.js': "import { total } from '../shop/cart.js';\nexport const home = () => total([]);\n",
  'src/pages/home.test.js': "import { home } from './home.js';\nhome();\n",
});
git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'first');
write({ 'src/money/price.js': 'export const price = (x) => x.price * 2;\n' });
git('add', '-A'); git('commit', '-qm', 'second');

setActiveProjectConfig({ ...resolveProjectConfig({ id: 'maps', codePath: repo, baseBranch: 'main' }), productDirs: ['src'] });
openProjectDb(path.join(dir, 'p.sqlite'));
initCoreSchema();
after(() => closeProjectDb());

test('the map knows how large, how used and how changed each file is', async () => {
  const m = await projectMap();
  const price = m.files.find((f) => f.file === 'src/money/price.js');
  assert.equal(m.files.length, 3, 'the tests are not on the map');
  assert.equal(price.changes, 2);
  assert.equal(price.dependents, 1);
  assert.equal(price.covered, null, 'nobody measured: it is not zero');
  assert.equal(m.files.find((f) => f.file === 'src/pages/home.js').tested, true);
});

test('without services, the parts are the folders, and who uses whom comes from the code', () => {
  const g = dependencyGraph();
  assert.equal(g.of, 'folders');
  assert.deepEqual(g.nodes.map((n) => n.id), ['src/money', 'src/pages', 'src/shop']);
  assert.deepEqual(g.edges.map((e) => `${e.from}>${e.to}:${e.count}`).sort(), ['src/pages>src/shop:1', 'src/shop>src/money:1']);
});

test('the largest folder is opened until there is something to see, and never into too many boxes', () => {
  const files = (dir, n) => Array.from({ length: n }, (_, i) => `${dir}/f${i}.js`);
  const all = [...files('app/users', 5), ...files('app/orders', 5), ...files('lib', 3), 'main.js'];
  assert.deepEqual(partsOf(all).map((p) => p.dir).sort(), ['', 'app/orders', 'app/users', 'lib']);
  assert.equal(partsOf(all).reduce((n, p) => n + p.files.length, 0), all.length, 'every file is in one part');
  const wide = Array.from({ length: 40 }, (_, i) => `mods/m${i}/a.js`);
  assert.deepEqual(partsOf(wide).map((p) => p.dir), ['mods'], 'forty boxes say nothing');
  assert.deepEqual(folderGraph(all, (f) => (f === 'lib/f0.js' ? ['main.js', 'lib/f1.js'] : [])).edges, [{ from: '.', to: 'lib', count: 1 }]);
});

test('models are compared on the same kind of work, and what is not known is not a zero', () => {
  setRates({ models: { big: { inPer1k: 1, outPer1k: 1 } } });
  recordUsage({ purpose: 'implement', model: 'big', promptTokens: 1000, evalTokens: 1000, ms: 4000 });
  recordUsage({ purpose: 'implement', model: 'big', ms: 60_000, failed: true });
  recordUsage({ purpose: 'review', model: 'small', evalTokens: 100, ms: 1000 });
  const it = startIteration('test');
  const task = db.prepare("INSERT INTO tasks (iteration_id, agent, title, kind, area, status, started_at) VALUES (?, 'backend', 't', 'improvement', 'shop', 'done', 1)").run(it).lastInsertRowid;
  recordModelAttempt({ taskId: Number(task), role: 'implement', model: 'big' });
  updateIteration(it, { status: 'committed' });

  const { tasks } = compareModels({ days: 7 });
  const big = tasks.find((t) => t.purpose === 'implement').models[0];
  assert.deepEqual([big.calls, big.failed, big.msPerCall, big.tokensPerSecond, big.costPerCall], [2, 1, 4000, 250, 1], 'a call that failed says nothing of how fast it is');
  assert.deepEqual(big.quality, { landed: 1, decided: 1, rate: 100 });
  assert.equal(big.genres[0].genre, 'improvement/shop');
  const small = tasks.find((t) => t.purpose === 'review').models[0];
  assert.equal(small.quality, null);
  assert.equal(small.costPerCall, null, 'no price was set');
});

test('what a manager did stays, and doing it again the same day is not another decision', () => {
  const now = Date.now();
  noteDecision('Risk', 'The gate blocked a change', now - 3 * DAY);
  noteDecision('Risk', 'The gate blocked a change', now - 2000);
  noteDecision('Risk', 'The gate blocked a change', now - 1000);
  db.prepare("INSERT INTO model_assignment_log (ts, agent, decided_by, model, kind, reason) VALUES (?, 'security', 'Risk', 'big', 'escalated', 'it kept failing')").run(now - DAY);
  assert.deepEqual(decisionsOf('Risk').map((d) => d.times ?? d.model), [2, 'big', 1]);
});

test('the time spent in each state is what the manager said, one after the other', () => {
  const now = Date.now();
  const say = (status, days) => noteHistory('Quality', { status, headline: `${status} ${'x'.repeat(days)}` }, now - days * DAY);
  say('alert', 20); say('watching', 5); say('alert', 1);
  const [quality, risk] = managersOverTime(['Quality', 'Insights'], { days: 10, until: now });
  assert.deepEqual(quality.spans.map((s) => [s.status, Math.round((s.to - s.from) / DAY)]), [['alert', 5], ['watching', 4], ['alert', 1]]);
  assert.equal(quality.alertShare, 60);
  assert.deepEqual([risk.spans, risk.alertShare], [[], null], 'it has not said anything yet');
});

test('the other projects are read without opening them, and only by who may see them', () => {
  const other = createProject({ name: 'Other', codePath: repo });
  const boss = { id: 'a', role: 'admin' };
  assert.deepEqual(projectsOverview(boss).find((p) => p.id === other.id), { id: other.id, started: false });

  closeProjectDb();
  fs.mkdirSync(path.dirname(projectDbPath(other.id)), { recursive: true });
  openProjectDb(projectDbPath(other.id));
  updateIteration(startIteration('test'), { status: 'committed' });
  startIteration('test'); // closed half way through
  closeProjectDb();
  openProjectDb(path.join(dir, 'p.sqlite'));

  const p = projectsOverview(boss, { working: [other.id] }).find((x) => x.id === other.id);
  assert.deepEqual(p.runs, { total: 2, landed: 1, failed: 0 });
  assert.equal(p.working, true, 'it has a team of its own at work');
  assert.equal(projectsOverview(boss).find((x) => x.id === other.id).working, false);
  assert.equal(p.backlog, 0);
  assert.equal(p.health, null);
  grantRole(other.id, 'u', 'auditor');
  assert.ok(projectsOverview({ id: 'u', role: 'user' }).some((x) => x.id === other.id));
});

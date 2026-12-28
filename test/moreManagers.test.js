import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * COSTS, SECURITY, REVIEWS, KNOWLEDGE, DATA.
 *
 * Each of them says something before it hurts: the budget before it ends, a secret with the file it is in and never
 * what it is, a change nobody has the right to decide on, two lessons that say the opposite, two migrations that both
 * think they are the next one.
 */
process.env.OLLAMA_HOST = 'http://127.0.0.1:9';
const { tempDir } = await import('./tempDir.js');
const dir = tempDir('moremanagers');
await import('../src/db_iteration.js');
const { closeProjectDb, db, initCoreSchema, openProjectDb } = await import('../src/db.js');
const config = await import('../src/config.js');
const { pdb } = await import('../src/platform/platformDb.js');
const cost = await import('../src/core/costMeter.js');
const { listMemory, remember, pinMemory } = await import('../src/memory/memoryDb.js');
const { startManagers, stopManagers } = await import('../src/managers/index.js');
const { lookAtMemory, joinDoubled } = await import('../src/managers/knowledge.js');
const { lookAtMigrations, changedAfterwards } = await import('../src/managers/data.js');
const { whoCanDecide } = await import('../src/platform/reviewDuty.js');
const { NAMES } = await import('../src/managers/policy.js');
const { OWNERS } = await import('../src/core/modelAssignments.js');
const { QUESTIONS, stopsWithout } = await import('../src/managers/duties.js');
const { blocksOf } = await import('../src/managers/details.js');
const { createUser } = await import('../src/platform/users.js');
const { grantRole } = await import('../src/platform/rbac.js');
const { listNotifications } = await import('../src/db_iteration.js');

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const root = path.join(dir, 'app');
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: root, stdio: 'ignore' });
const KEY = ['AKIA', 'ABCDEFGHIJKLMNOP'].join(''); // in two pieces, or a scan of this repository would find it here
let m;

before(() => {
  write('src/a.js', 'export const a = 1;\n');
  write('src/keys.js', `export const k = '${KEY}';\n`);
  write('db/migrations/001_users.sql', 'CREATE TABLE users (id INT);\n');
  write('db/migrations/002_orders.sql', 'CREATE TABLE orders (id INT);\n');
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'x');
  config.setActiveProjectConfig({ ...config.resolveProjectConfig({ id: 'more', codePath: root, baseBranch: 'main' }), productDirs: ['.'], codeDirs: ['.'], productWriteGlobs: ['**'] });
});
let n = 0;
beforeEach(() => {
  stopManagers();
  openProjectDb(path.join(dir, `p${n++}.db`));
  initCoreSchema();
  pdb.exec('DELETE FROM model_usage; DELETE FROM egress_ledger; DELETE FROM project_roles;');
  cost.setBudget({ period: 'day', softTokens: null, hardTokens: null, softCost: null, hardCost: null });
  cost.setRates({ models: {} });
  m = startManagers().byName;
});
after(() => { stopManagers(); closeProjectDb(); });

const used = (tokens, ago = 0, model = 'big') => pdb.prepare("INSERT INTO model_usage (ts, project_id, purpose, provider, model, prompt_tokens, eval_tokens) VALUES (?, 'more', 'implement', 'ollama', ?, ?, 0)").run(Date.now() - ago, model, tokens);

test('every manager has its place, its questions, and something that stops without it', () => {
  assert.equal(NAMES.length, 18);
  assert.deepEqual([...NAMES].sort(), Object.keys(m).sort());
  for (const owner of Object.keys(OWNERS)) assert.ok(NAMES.includes(owner), owner);
  for (const name of ['Costs', 'Security', 'Reviews', 'Knowledge', 'Data']) {
    for (const q of Object.keys(QUESTIONS[name])) assert.equal(typeof m[name].answers[q], 'function', `${name} cannot answer ${q}`);
    assert.ok(stopsWithout(name).length >= 2);
  }
});

test('Costs speaks before the budget ends, not after', () => {
  cost.setBudget({ hardTokens: 1_000_000 });
  used(100_000);
  m.Costs.analyze();
  assert.equal(m.Costs.brief.stats.budgetPct, 10);
  used(500_000); used(250_000);
  m.Costs.analyze();
  assert.equal(m.Costs.brief.status, 'alert');
  assert.match(m.Costs.brief.headline, /85%|this day ends in/);
  assert.ok(listNotifications().some((x) => x.title === 'The budget is about to end'));
  m.Costs.analyze();
  assert.equal(listNotifications().filter((x) => x.title === 'The budget is about to end').length, 1, 'told twice');
  assert.match(m.Costs.answerTo('what_costs_most').summary, /implement/);
  used(200_000);
  m.Costs.analyze();
  assert.match(m.Costs.brief.headline, /is finished/);
});

test('the end of the budget is worked out from the last hours', () => {
  cost.setBudget({ hardTokens: 1_000_000 });
  assert.equal(cost.budgetOutlook().endsIn, null, 'nothing is being used, so it never ends');
  used(500_000);
  const o = cost.budgetOutlook();
  assert.ok(o.endsIn > 0 && o.endsIn <= 3 * HOUR + 1000, String(o.endsIn));
  assert.equal(o.usual, null, 'one day says nothing about what is usual');
  for (const d of [2, 3, 4]) used(d * 1000, d * DAY);
  assert.equal(cost.budgetOutlook().usual, 3000);
});

test('Costs says when the prices do not cover everything', () => {
  cost.setRates({ currency: 'EUR', models: { big: { inPer1k: 1, outPer1k: 1 } } });
  used(1000); used(1000, 0, 'unknown');
  m.Costs.analyze();
  const texts = m.Costs.brief.recommendations.join('\n');
  assert.match(texts, /no limit/);
  assert.match(texts, /1 call\(s\) went to models without a price/);
});

test('Security names the file of a secret and never the secret', async () => {
  assert.match(m.Security.brief.headline, /first time|Initializing/);
  await m.Security.look();
  const said = JSON.stringify(m.Security.brief);
  assert.equal(m.Security.brief.status, 'alert');
  assert.match(m.Security.brief.recommendations[0], /src\/keys\.js, line 1/);
  assert.ok(!said.includes(KEY) && !said.includes(KEY.slice(4)));
  const [table] = blocksOf('Security', m.Security.brief);
  assert.deepEqual(table.rows[0].slice(0, 2), ['src/keys.js', 1]);
  assert.match(m.Security.answerTo('what_left_this_machine').summary, /nothing has left/);
});

function change(title, { ago = 0, author = null, approvals = 1, risk = 'low' } = {}) {
  db.prepare(`INSERT INTO review_queue (title, risk, decision, status, created_at, authored_by, policy_json, reasons) VALUES (?,?,'review','pending',?,?,?,'[]')`)
    .run(title, risk, Date.now() - ago, author, approvals > 1 ? JSON.stringify({ approvals }) : null);
}

test('Reviews says who can decide, and when nobody can', () => {
  pdb.exec("DELETE FROM users");
  const ann = createUser({ email: 'ann@example.com', name: 'Ann', password: 'Throwaway-1234567' });
  const bob = createUser({ email: 'bob@example.com', name: 'Bob', password: 'Throwaway-1234567' });
  grantRole('more', ann.id, 'approver');
  grantRole('more', bob.id, 'viewer');
  change('By the loop', { ago: 5 * DAY });
  m.Reviews.analyze();
  assert.equal(m.Reviews.brief.stats.oldestDays, 5);
  assert.match(m.Reviews.answerTo('who_can_decide').summary, /Ann/);
  assert.doesNotMatch(m.Reviews.answerTo('who_can_decide').summary, /Bob/, 'a viewer cannot decide');
  assert.match(m.Reviews.brief.recommendations.join('\n'), /has waited 5 days/);
  assert.ok(listNotifications().some((x) => /waiting for a review for days/.test(x.title)));

  change('By Ann herself', { author: 'ann@example.com' });
  m.Reviews.analyze();
  assert.equal(m.Reviews.brief.status, 'alert');
  assert.equal(m.Reviews.brief.stats.nobodyCanDecide, 1);
  grantRole('more', bob.id, 'approver');
  m.Reviews.analyze();
  assert.equal(m.Reviews.brief.stats.nobodyCanDecide, 0);
  assert.deepEqual(whoCanDecide({ authoredBy: 'ann@example.com', approvals: { given: [] } }).map((u) => u.name), ['Bob']);
  change('Two have to agree', { author: 'ann@example.com', approvals: 2 });
  m.Reviews.analyze();
  assert.equal(m.Reviews.brief.stats.nobodyCanDecide, 1, 'one person left, two approvals needed');
});

test('Knowledge finds what is said twice and what says the opposite', () => {
  const add = (title, content, scope = 'agent:tests') => db.prepare("INSERT INTO memory (scope, kind, title, content, uses, created_at, updated_at) VALUES (?, 'lesson', ?, ?, 1, ?, ?)")
    .run(scope, title, content, Date.now(), Date.now()).lastInsertRowid;
  add('Mock the payment gateway in checkout tests', 'The sandbox of the gateway is slow and fails at night.', 'global');
  add('Mock the payment gateway in checkout tests always', 'The sandbox of the gateway is slow and fails at night.');
  add('Never mock the payment gateway in checkout tests', 'The sandbox of the gateway is slow and fails at night.', 'agent:quality');
  add('Read src/gone/old.js before the parser', 'It holds the grammar of the parser.');
  add('Read src/a.js before the exporter', 'It holds the constants of the exporter.');
  const found = lookAtMemory();
  assert.equal(found.doubled.length, 1);
  assert.equal(found.doubled[0][0].scope, 'global', 'the one that everybody reads stays');
  assert.ok(found.opposite.length >= 1);
  assert.deepEqual(found.lost.map((l) => l.title), ['Read src/gone/old.js before the parser']);
  m.Knowledge.analyze();
  assert.match(m.Knowledge.brief.recommendations.join('\n'), /may say the opposite/);
  const { joined, putBack } = joinDoubled();
  assert.equal(joined, 1);
  assert.equal(listMemory().find((x) => x.title === 'Mock the payment gateway in checkout tests').uses, 2);
  assert.equal(lookAtMemory().doubled.length, 0);
  putBack();
  assert.equal(listMemory().length, 5);
});

test('what a person wrote or pinned is never put together with something else', () => {
  remember({ scope: 'global', kind: 'lesson', title: 'Close the file handles of the importer', content: 'Windows keeps them locked.', source: 'operator' });
  db.prepare("INSERT INTO memory (scope, kind, title, content, uses, pinned, created_at, updated_at) VALUES ('agent:docs', 'lesson', 'Close the file handles of the importer', 'Windows keeps them locked.', 9, 0, 1, 1)").run();
  const pinned = listMemory().find((x) => x.scope === 'agent:docs');
  pinMemory(pinned.id);
  assert.equal(lookAtMemory().doubled.length, 0);
});

test('two migrations with the same number, and one changed after it was written', async () => {
  assert.deepEqual(lookAtMigrations(['db/migrations/001_a.sql', 'db/migrations/002_b.up.sql', 'db/migrations/002_b.down.sql']).sameNumber, [], 'the way back is not another one');
  const m2 = lookAtMigrations(['db/migrations/003_a.sql', 'db/migrations/003_b.sql', 'prisma/migrations/20240101000000_init/migration.sql', 'prisma/migrations/migration_lock.toml']);
  assert.equal(m2.total, 3);
  assert.deepEqual(m2.sameNumber, [{ folder: 'db/migrations', number: '003', names: ['003_a.sql', '003_b.sql'] }]);
  assert.equal(m2.last, '20240101000000_init');

  await m.Data.look();
  assert.equal(m.Data.brief.status, 'watching');
  write('db/migrations/001_users.sql', 'CREATE TABLE users (id INT, name TEXT);\n');
  write('db/migrations/002_invoices.sql', 'CREATE TABLE invoices (id INT);\n');
  git('add', '-A'); git('commit', '-qm', 'y');
  assert.deepEqual(await changedAfterwards(root), ['db/migrations/001_users.sql']);
  await m.Data.look();
  assert.equal(m.Data.brief.status, 'alert');
  assert.match(m.Data.brief.headline, /002_invoices\.sql, 002_orders\.sql/);
  assert.match(m.Data.brief.recommendations.join('\n'), /001_users\.sql was changed after/);
  assert.equal(blocksOf('Data', m.Data.brief).length, 2);
});

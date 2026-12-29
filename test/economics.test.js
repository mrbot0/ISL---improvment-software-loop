import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
await import('../src/core/reviewQueue.js');
const { db, openProjectDb, closeProjectDb } = await import('../src/db.js');
const { projectDbPath, resolveProjectConfig, setActiveProjectConfig } = await import('../src/config.js');
const { createProject } = await import('../src/platform/projects.js');
const { pdb } = await import('../src/platform/platformDb.js');
const { closeProject, grantRole } = await import('../src/platform/rbac.js');
const { createUser } = await import('../src/platform/users.js');
const { setRates } = await import('../src/core/costMeter.js');
const { companyFigures, setCompanyFigures } = await import('../src/core/companyFigures.js');
const { hoursOf, portfolio } = await import('../src/platform/economics.js');
const { debtToBacklog, letterOf, recordDebt, technicalDebt } = await import('../src/iteration/debt.js');
const { recordHealthSnapshot } = await import('../src/iteration/healthIndex.js');

const DAY = 86_400_000;
const now = Date.now();
const during = (days) => ({ since: now - days * DAY, until: now });
const code = tempDir('economics-code');
fs.mkdirSync(path.join(code, 'shop'));
fs.mkdirSync(path.join(code, 'lib'));
fs.writeFileSync(path.join(code, 'shop', 'pay.js'), `${'let a = 1;\n'.repeat(760)}`);
fs.writeFileSync(path.join(code, 'lib', 'small.js'), 'export const a = 1;\n');
const open = (name, folder = code) => {
  const project = createProject({ name, codePath: folder });
  closeProjectDb();
  setActiveProjectConfig(resolveProjectConfig(project));
  openProjectDb(projectDbPath(project.id));
  return project;
};
after(() => closeProjectDb());
const run = (status, additions, daysAgo, undone = 0) => db.prepare('INSERT INTO iterations (status, additions, rolled_back, started_at, finished_at) VALUES (?, ?, ?, ?, ?)').run(status, additions, undone, now - daysAgo * DAY, now - daysAgo * DAY);
const spent = (project, provider, model, tokens, ms = 0) => pdb.prepare('INSERT INTO model_usage (ts, project_id, purpose, provider, model, prompt_tokens, eval_tokens, ms) VALUES (?, ?, ?, ?, ?, ?, 0, ?)').run(now - DAY, project, 'implement', provider, model, tokens, ms);

test('what a project gave back is worked out from the figures of the company, and an undone change gives nothing', () => {
  const boss = createUser({ email: 'boss@example.test', name: 'Boss', password: 'a long pass phrase 1', role: 'admin' });
  const guest = createUser({ email: 'guest@example.test', name: 'Guest', password: 'a long pass phrase 1', role: 'user' });
  const shop = open('Shop');
  run('committed', 80, 2); run('promoted', 4000, 3); run('committed', 500, 4, 1); run('rolled_back', 900, 4); run('committed', 10, 60);
  db.prepare("INSERT INTO review_queue (title, risk, decision, status, created_at, decided_at) VALUES ('a', 'low', 'review', 'approved', ?, ?)").run(now - 2 * DAY, now - 2 * DAY);
  db.prepare("INSERT INTO review_queue (title, risk, decision, status, created_at, decided_at) VALUES ('b', 'low', 'auto', 'auto', ?, NULL)").run(now - 2 * DAY);
  db.prepare('INSERT INTO health_snapshots (ts, score, components) VALUES (?, 60, ?), (?, 72, ?)').run(now - 40 * DAY, '{}', now - DAY, '{}');
  const till = open('Till', tempDir('economics-till'));
  run('committed', 0, 1);

  setRates({ currency: 'EUR', models: { 'big-model': { inPer1k: 2, outPer1k: 0 } } }, 'boss');
  setCompanyFigures({ hourly: 100, minutesPerChange: 60, linesPerHour: 40, mostHours: 8, reviewMinutes: 30, machineHourly: 1 }, 'boss');
  spent(shop.id, 'openai-compatible', 'big-model', 10_000);
  spent(shop.id, 'openai-compatible', 'no-price', 10_000);
  spent(shop.id, 'ollama', 'llama3', 10_000, 3_600_000);

  const all = portfolio(boss, during(30));
  const s = all.projects.find((p) => p.id === shop.id);
  // 80 lines: 1 h + 2 h. 4000 lines: never more than 8. Half an hour went in the review a person made.
  assert.deepEqual([s.landed, s.undone, s.saved, s.reviewed, s.hours, s.value], [2, 1, 11, 0.5, 10.5, 1050]);
  // 20 for the model with a price, 1 for the hour of this machine. The model nobody priced is said, not guessed.
  assert.deepEqual([s.cost, s.unpriced, s.costPerChange, s.back, s.undoneShare], [21, 1, 10.5, 50, 33]);
  assert.deepEqual([s.health, s.healthBefore], [72, 60]);
  assert.deepEqual([all.totals.landed, all.totals.hours, all.totals.runs], [3, 11.5, 5]);
  assert.equal(all.over.reduce((n, x) => n + x.landed, 0), 3, 'every change is in one stretch of time');
  assert.equal(all.projects.find((p) => p.id === till.id).back, null, 'nothing spent is not an infinite return');
  assert.equal(all.figures.chosen, true);

  closeProject(shop.id, boss, true);
  assert.deepEqual(portfolio(guest, during(7)).projects.map((p) => p.id), [till.id], 'a closed project is not even named');
  grantRole(shop.id, guest.id, 'viewer', 'boss');
  assert.equal(portfolio(guest, during(7)).projects.length, 2);
  createProject({ name: 'Never opened', codePath: code });
  assert.deepEqual(portfolio(boss, during(7)).unread.map((p) => p.name), ['Never opened']);
});

test('a figure that makes no sense is refused, and so is one nobody knows', () => {
  for (const wrong of [{ hourly: -1 }, { hourly: 'a lot' }, { linesPerHour: 0 }, { linesPerHour: '' }, { mostHours: Infinity }, { bonus: 3 }]) assert.throws(() => setCompanyFigures(wrong), /must be a number|unknown figure/);
  assert.equal(companyFigures().hourly, 100);
  assert.equal(hoursOf(0, companyFigures()), 1);
});

test('a project whose functions were never listed gets no grade', () => {
  open('Debt');
  const d = technicalDebt();
  assert.ok(d.unknown.includes('tangled'));
  assert.equal(d.letter, null);
});

test('the debt has a time for each thing that was found, by part of the project, and says what was never measured', () => {
  open('Debt');
  const fn = db.prepare('INSERT INTO functions (path, name, loc, complexity, todos, updated_at) VALUES (?, ?, ?, ?, ?, 0)');
  fn.run('shop/pay.js', 'charge', 120, 25, 2); fn.run('lib/small.js', 'a', 10, 3, 0); fn.run('shop/pay.test.js', 'long test', 900, 90, 9);
  db.prepare("INSERT INTO compliance_findings (ts, language, rel_path, severity, title, message) VALUES (0, 'javascript', 'lib/small.js', 'high', 't', 'm')").run();
  const d = technicalDebt();
  // 5 + 10 for the branches, 10 + 2 x 5 for the length, 2 x 10 for the notes, 60 + 2 x 30 for 760 lines in a file.
  assert.deepEqual(d.kinds, { tangled: 15, long: 20, todo: 20, bigFile: 120, practice: 30 });
  assert.deepEqual(d.areas.map((a) => [a.area, a.minutes]), [['shop', 175], ['lib', 30]]);
  assert.deepEqual([d.minutes, d.money, d.lines], [205, Math.round((205 / 60) * 100), 761]);
  assert.deepEqual(d.areas[0].files[0].why.map((w) => w.kind), ['bigFile', 'long', 'todo', 'tangled']);
  assert.deepEqual(d.unknown, ['untested', 'vulnerability', 'practice']);
  assert.deepEqual([letterOf(5, 10, 10), letterOf(6, 10, 10), letterOf(60, 10, 10), letterOf(0, 0, 10)], ['A', 'B', 'E', null]);

  recordHealthSnapshot({ commitSha: 'abc' });
  recordDebt();
  assert.deepEqual(technicalDebt().trend.map((t) => t.minutes), [205, 205]);

  assert.deepEqual(debtToBacklog({ area: 'shop' }), { added: 1 });
  assert.deepEqual(debtToBacklog({ area: 'shop' }), { added: 0 }, 'it is there already');
  const entry = db.prepare('SELECT * FROM features').get();
  assert.match(entry.description, /charge has about 25 branches[^]*Target file: shop\/pay\.js/);
  assert.deepEqual([entry.area, entry.source], ['shop', 'structural']);
  db.prepare("UPDATE features SET status = 'done'").run();
  assert.deepEqual(debtToBacklog({ area: 'shop' }), { added: 1 }, 'done once, and there is more by now');
  assert.throws(() => debtToBacklog({ area: 'nowhere' }), /nothing is owed/);
});

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import express from 'express';
import { tempDir } from './tempDir.js';
await import('../src/db_iteration.js');
const { openProjectDb, closeProjectDb } = await import('../src/db.js');
const config = await import('../src/config.js');
const { resolveProjectConfig, setActiveProjectConfig } = config;
const { attachUser } = await import('../src/platform/authMiddleware.js');
const { enforceAccess, eventFor, requireFreshPassword, requireSession } = await import('../src/platform/accessPolicy.js');
const { mountPlatformRoutes } = await import('../src/platform/routes.js');
const { mountFeatureRoutes } = await import('../src/platform/featureRoutes.js');
const { createProject } = await import('../src/platform/projects.js');
const { listAudit, pdb } = await import('../src/platform/platformDb.js');
const { createGroup, setMember } = await import('../src/platform/groups.js');
const users = await import('../src/platform/users.js');
const { grantRole } = await import('../src/platform/rbac.js');
const gov = await import('../src/core/governance.js');
const policy = await import('../src/core/policy.js');
const coverage = await import('../src/iteration/changedLineCoverage.js');
const promote = await import('../src/deploy/autoPromote.js');
const { setCompanyRules } = await import('../src/platform/companyRulesAdmin.js');
const { setApprovedModels, isApproved, mustBeApproved } = await import('../src/core/modelCatalogue.js');
const limits = await import('../src/core/spendingLimits.js');
const cost = await import('../src/core/costMeter.js');
const { asPerson, asNobody, whoAsks } = await import('../src/core/whoAsks.js');
const models = await import('../src/core/models.js');
const { classify } = await import('../src/core/failure.js');
const { refuseOverBudget } = await import('../src/iteration/engine.js');
const { exportSettings } = await import('../src/core/settingsFile.js');
const { bus } = await import('../src/bus.js');

/** What the company decides for every project: the least each has to ask, the models, and how much may be used. */
const app = express();
app.use(express.json(), attachUser, (req, _res, next) => asPerson(req.user?.id, next), requireSession, enforceAccess, requireFreshPassword);
mountPlatformRoutes(app, {});
mountFeatureRoutes(app, {});
let server, base;
before(async () => {
  setActiveProjectConfig(resolveProjectConfig(createProject({ name: 'Shop', codePath: tempDir('shop') })));
  openProjectDb(path.join(tempDir('rules-db'), 'project.db'));
  server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0;
  await new Promise((r) => { server.once('listening', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections(); closeProjectDb(); });

let n = 0;
function person(more = {}) {
  const u = users.createUser({ email: `r${++n}@example.test`, name: `Person ${n}`, password: `${randomBytes(9).toString('hex')}Aa1`, ...more });
  return { ...u, cookie: `isl_session=${users.createSession(u.id)}` };
}
const call = async (as, method, url, body) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', cookie: as.cookie }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
};

test('a project can ask for more than the company, never for less', async () => {
  const boss = person({ role: 'admin' });
  gov.setQualityGates({ minScore: 50, maxRisk: 'medium', requireTests: false, blockOnHighCve: true });
  coverage.setCoverageGateMode('advisory');
  coverage.setCoverageGateFloor(80);
  gov.setProtectedPaths(['infra/**']);
  const put = await call(boss, 'PUT', '/api/admin/company-rules', { gates: { minScore: 70, maxRisk: 'low', requireTests: true }, coverage: { mode: 'enforce', minPct: 60 }, protectedPaths: ['**/payments/**', ' '] });
  assert.equal(put.status, 200);

  const now = gov.getQualityGates();
  assert.deepEqual([now.minScore, now.maxRisk, now.requireTests, now.blockOnHighCve], [70, 'low', true, true]);
  assert.deepEqual([gov.ownQualityGates().minScore, gov.ownQualityGates().maxRisk], [50, 'medium'], 'what the project chose stays its own');
  assert.equal(gov.scoreBar(40).min, 70);
  assert.match(gov.scoreBar(40).because, /company/);
  assert.equal(gov.scoreBar(90).min, 90);
  assert.deepEqual([coverage.coverageGateMode(), coverage.coverageGateFloor(), coverage.ownCoverageMode()], ['enforce', 80, 'advisory']);
  assert.deepEqual(gov.forbiddenPaths(['src/payments/pay.js', 'infra/main.tf', 'src/a.js']).map((v) => v.rule), ['**/payments/**', 'infra/**']);
  gov.setProtectedPaths(null);
  assert.deepEqual(gov.forbiddenPaths(['src/payments/pay.js', 'infra/main.tf']).map((v) => v.file), ['src/payments/pay.js'], 'the list of the company holds without one of the project');

  // The pages of the project show its own values, and next to them what the company asks.
  const gates = (await call(boss, 'GET', '/api/governance/gates')).body;
  assert.deepEqual([gates.minScore, gates.company.minScore], [50, 70]);
  assert.equal((await call(boss, 'POST', '/api/governance/gates', { ...gates, minScore: 55 })).body.minScore, 55);
  assert.equal(gov.getQualityGates().minScore, 70);
  const cov = (await call(boss, 'GET', '/api/coverage-gate')).body;
  assert.deepEqual([cov.mode, cov.company.mode], ['advisory', 'enforce']);
  assert.deepEqual((await call(boss, 'GET', '/api/governance/protected')).body.company, ['**/payments/**']);
  assert.match(JSON.stringify(exportSettings().settings), /"minScore":55/, 'and what is exported is what the project chose');
});

test('the rules of the company on approvals are read with the ones of the project', () => {
  const facts = { risk: 'low', sensitive: false, filesChanged: 1, additions: 1, files: ['src/pay/x.js'] };
  policy.setPolicy({ enabled: false, rules: [{ id: 'mine', when: { risk: ['low'] }, then: 'review' }] }, 'a');
  assert.equal(policy.applyPolicy({ decision: 'auto', reasons: [] }, facts).decision, 'auto');
  setCompanyRules({ rules: [{ id: 'pay', when: { paths: ['src/pay/**'] }, then: 'review', approvals: 2 }] }, 'boss');
  let r = policy.applyPolicy({ decision: 'auto', reasons: [] }, facts);
  assert.equal(r.decision, 'review');
  assert.deepEqual(policy.evaluatePolicy(facts).matched.map((m) => m.id ?? m), ['company/pay'], 'the ones of a project that are off stay off');
  policy.setPolicy({ enabled: true, rules: [{ id: 'mine', when: { risk: ['low'] }, then: 'allow' }] }, 'a');
  r = policy.applyPolicy({ decision: 'auto', reasons: [] }, facts);
  assert.equal(r.decision, 'review', 'and one that allows does not undo them');
  assert.equal(policy.getPolicy().rules.length, 1);
  assert.equal(setCompanyRules({ rules: [{ id: 'company/pay', when: { paths: ['src/pay/**'] }, then: 'review' }] }, 'boss').rules[0].id, 'company/pay', 'saved twice, named once');
  setCompanyRules({ rules: [] }, 'boss');
});

test('with a company that wants a person nothing is released by itself, and the choice of the project comes back after', () => {
  promote.setAutoPromoteEnabled(true);
  assert.equal(promote.isAutoPromoteEnabled(), true);
  setCompanyRules({ personReleases: true }, 'boss');
  assert.deepEqual([promote.isAutoPromoteEnabled(), promote.ownAutoPromote()], [false, true]);
  assert.match(promote.runAutoPromote().reason, /company wants a person/);
  setCompanyRules({ personReleases: false }, 'boss');
  assert.equal(promote.isAutoPromoteEnabled(), true);
  promote.setAutoPromoteEnabled(false);
});

test('rules that make no sense are refused, and every change of them is written down', async () => {
  const boss = person({ role: 'admin' });
  const before = (await call(boss, 'GET', '/api/admin/company-rules')).body.rules.version;
  for (const no of [{ gates: { minScore: 101 } }, { gates: { maxRisk: 'high' } }, { coverage: { mode: 'sometimes' } }, { protectedPaths: 'x' }, { rules: [{ id: 'a' }] }]) assert.equal((await call(boss, 'PUT', '/api/admin/company-rules', no)).status, 400, JSON.stringify(no));
  assert.equal((await call(boss, 'GET', '/api/admin/company-rules')).body.rules.version, before);
  await call(boss, 'PUT', '/api/admin/company-rules', { gates: { minScore: null, maxRisk: null, requireTests: false }, coverage: { mode: 'off', minPct: null }, protectedPaths: [] });
  assert.deepEqual([listAudit(1)[0].action, listAudit(1)[0].actor], ['company.rules_changed', boss.email]);
  const helper = person({ rights: ['company.rules'] });
  for (const url of ['company-rules', 'approved-models', 'limits']) {
    assert.equal((await call(helper, 'GET', `/api/admin/${url}`)).status, 200);
    assert.equal((await call(person({ rights: ['users.manage'] }), 'GET', `/api/admin/${url}`)).status, 403);
  }
});

/* ---------------------------------- models ---------------------------------- */

test('only the models the company approved are used, whoever chose them', async () => {
  const boss = person({ role: 'admin' });
  assert.equal(isApproved('anything:7b'), true, 'nobody made a list yet');
  assert.equal((await call(boss, 'PUT', '/api/admin/approved-models', { on: true, models: [] })).status, 400);
  const r = await call(boss, 'PUT', '/api/admin/approved-models', { on: true, models: ['Qwen3-Coder:*', 'nomic-embed-text:latest'] });
  assert.deepEqual(r.body.models, ['qwen3-coder:*', 'nomic-embed-text']);
  assert.deepEqual(['qwen3-coder:30b', 'remote:qwen3-coder:480b', 'nomic-embed-text', 'NOMIC-embed-text:latest', 'llama3:8b', 'xqwen3-coder:1b', ''].map((m) => isApproved(m)), [true, true, true, true, false, false, false]);
  assert.throws(() => mustBeApproved('llama3:8b'), { name: 'ModelNotApproved' });
  assert.throws(() => models.setModelConfig({ default: 'llama3:8b' }), { name: 'ModelNotApproved' });
  assert.equal((await call(boss, 'POST', '/api/models/config', { default: 'llama3:8b' })).status, 409);
  models.setModelConfig({ default: 'qwen3-coder:30b' });
  refuseOverBudget();
  setApprovedModels({ models: ['other'] }, 'boss');
  assert.ok(models.modelsInUse().some((m) => m.model === 'qwen3-coder:30b' && !m.approved));
  assert.throws(() => refuseOverBudget(), { name: 'ModelNotApproved' }, 'the loop waits instead of failing one call after the other');
  assert.equal(classify(Object.assign(new Error('the company has not approved the model x'), { name: 'ModelNotApproved' })).kind, 'interruption');
  for (const no of [['a b'], ['*a*b*'], ['x'.repeat(201)]]) assert.throws(() => setApprovedModels({ models: no }), { status: 400 });
  setApprovedModels({ on: false }, 'boss');
  models.setModelConfig({ default: '' });
});

/* ---------------------------------- limits ---------------------------------- */

const use = (who, tokens, model = 'm') => asPerson(who, () => cost.recordUsage({ purpose: 'chat', model, promptTokens: tokens }));

test('a limit is of a person, of a group or of a project, and each stops only what is its own', async () => {
  const boss = person({ role: 'admin' });
  const [anna, luca, eva] = [person(), person(), person()];
  const team = createGroup(boss, { name: 'Shop team' }).id;
  for (const p of [anna, luca]) setMember(boss, team, p.id, true);
  const told = [];
  const listen = (e) => { if (e.type === 'budget.reached') told.push(e); };
  bus.on('event', listen);
  const set = (list) => call(boss, 'PUT', '/api/admin/limits', { limits: list });
  assert.equal((await set([{ of: 'person', who: anna.id, period: 'day', tokens: 100 }, { of: 'group', who: team, period: 'month', tokens: 500 }])).status, 200);

  use(anna.id, 99);
  asPerson(anna.id, () => cost.withinBudget('chat'));
  use(anna.id, 1);
  assert.throws(() => asPerson(anna.id, () => cost.withinBudget('chat')), /the limit of Person \d+ for today is reached/, 'also for a question to the assistant');
  assert.throws(() => asPerson(anna.id, () => refuseOverBudget()), /budget stop/);
  asPerson(luca.id, () => cost.withinBudget('implement'));
  asNobody(() => { cost.withinBudget('implement'); refuseOverBudget(); });
  assert.deepEqual([told.at(-1).forUser, eventFor(luca, told.at(-1)), eventFor(anna, told.at(-1))?.type], [anna.id, null, 'budget.reached'], 'and only they are told');

  use(luca.id, 400);
  assert.throws(() => asPerson(luca.id, () => cost.withinBudget('chat')), /Shop team for this month/, 'the total of the group');
  asPerson(eva.id, () => cost.withinBudget('chat'));
  const mine = (await call(luca, 'GET', '/api/governance/cost')).body.limits;
  assert.deepEqual([mine.yours.length, mine.yours[0].used.tokens, mine.yours[0].reached], [1, 500, true]);
  const seen = (await call(boss, 'GET', '/api/admin/limits')).body;
  assert.equal(seen.usedBy.day.find((u) => u.person === luca.id).tokens, 400);

  await set([{ of: 'project', who: config.ACTIVE_PROJECT_ID, period: 'day', tokens: 100 }]);
  asPerson(anna.id, () => cost.withinBudget('chat'));
  assert.throws(() => asNobody(() => cost.withinBudget('implement')), /the limit of Shop for today/, 'the one of the project is about the work, not about questions');
  await set([{ of: 'person', who: eva.id, period: 'day', cost: 1 }]);
  cost.setRates({ models: { dear: { inPer1k: 1, outPer1k: 1 } } });
  use(eva.id, 999, 'dear');
  asPerson(eva.id, () => cost.withinBudget('chat'));
  use(eva.id, 1, 'dear');
  assert.throws(() => asPerson(eva.id, () => cost.withinBudget('chat')), /limit of/);
  bus.off('event', listen);

  for (const no of [[{ of: 'planet', who: 'x', period: 'day', tokens: 1 }], [{ of: 'person', who: 'nobody', period: 'day', tokens: 1 }], [{ of: 'person', who: eva.id, period: 'week', tokens: 1 }], [{ of: 'person', who: eva.id, period: 'day' }],
    [{ of: 'person', who: eva.id, period: 'day', tokens: -1 }], [1, 2].map((tokens) => ({ of: 'person', who: eva.id, period: 'day', tokens })), 'x']) assert.equal((await set(no)).status, 400, JSON.stringify(no));
  await set([]);
  assert.deepEqual(limits.allLimits(), []);
});

test('who asked follows the work, and what goes on by itself is on nobody', async () => {
  assert.equal(whoAsks(), null);
  await asPerson('p1', async () => {
    await new Promise((r) => { setTimeout(r, 1); });
    assert.equal(whoAsks(), 'p1');
    asNobody(() => assert.equal(whoAsks(), null));
  });
  const row = pdb.prepare('SELECT person FROM model_usage ORDER BY id DESC LIMIT 1');
  asPerson('p1', () => cost.recordUsage({ purpose: 'x' }));
  assert.equal(row.get().person, 'p1');
  cost.recordUsage({ purpose: 'x' });
  assert.equal(row.get().person, null);
});

test('what is one for every project is not changed, nor read, with a role in one of them', async () => {
  const [boss, owner] = [person({ role: 'admin' }), person()];
  const its = person({ rights: ['company.rules'] });
  for (const u of [owner, its]) grantRole(config.ACTIVE_PROJECT_ID, u.id, 'owner');
  const egress = '/api/governance/egress';
  const kept = (await call(boss, 'GET', egress)).body.policy;
  assert.equal((await call(its, 'POST', egress, { alsoHide: ['Rossi Impianti'] })).body.alsoHide.length, 1);
  for (const patch of [{ maskPeople: false }, { alsoHide: [] }, { mode: 'any' }]) assert.equal((await call(owner, 'POST', egress, patch)).status, 403, JSON.stringify(patch));

  const seen = (await call(owner, 'GET', egress)).body;
  assert.deepEqual([seen.mayChange, seen.policy.alsoHide, seen.policy.hiddenNames, seen.policy.maskPeople], [false, [], 1, true]);
  const tried = async (as) => (await call(as, 'POST', `${egress}/preview`, { text: 'for Rossi Impianti, to anna@azienda.it' })).body;
  assert.deepEqual([(await tried(owner)).masked, (await tried(its)).masked], [1, 2], 'a name is not found by trying');
  assert.match((await tried(owner)).redacted, /^for Rossi Impianti, to MASKED_EMAIL_/);

  const rates = '/api/governance/cost/rates';
  const free = { currency: 'EUR', models: { dear: { inPer1k: 0, outPer1k: 0 } } };
  await call(boss, 'PUT', '/api/admin/limits', { limits: [{ of: 'person', who: owner.id, period: 'day', tokens: 5 }] });
  assert.equal((await call(owner, 'POST', rates, free)).status, 200, 'the prices decide nothing of the company yet');
  await call(boss, 'PUT', '/api/admin/limits', { limits: [{ of: 'person', who: owner.id, period: 'day', cost: 5 }] });
  assert.equal((await call(owner, 'GET', '/api/governance/cost')).body.mayChangeRates, false);
  assert.equal((await call(owner, 'POST', rates, free)).status, 403);
  assert.equal((await call(its, 'POST', rates, free)).status, 200);

  await call(boss, 'PUT', '/api/admin/limits', { limits: [] });
  assert.equal((await call(boss, 'POST', egress, { alsoHide: kept.alsoHide })).status, 200);
});

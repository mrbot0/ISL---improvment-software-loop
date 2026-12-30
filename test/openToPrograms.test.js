import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import '../src/db_iteration.js';
import { tempDir } from './tempDir.js';
import { getAgent, initCoreSchema, openProjectDb, setSetting } from '../src/db.js';
import { ACTIVE_PROJECT_ID, resolveProjectConfig, setActiveProjectConfig } from '../src/config.js';
import { startIteration, updateIteration } from '../src/db_iteration.js';
import { attachUser } from '../src/platform/authMiddleware.js';
import { enforceAccess, overrideOf, requireSession } from '../src/platform/accessPolicy.js';
import { makeKey, resolveKey } from '../src/platform/keys.js';
import { allowed } from '../src/platform/routes/managerRoutes.js';
import { mountPlatformRoutes } from '../src/platform/routes.js';
import { mountFeatureRoutes } from '../src/platform/featureRoutes.js';
import { apiRoutes } from '../src/platform/apiDescription.js';
import { listAudit, pdb } from '../src/platform/platformDb.js';
import { createProject } from '../src/platform/projects.js';
import { accessOf, can, grantRole } from '../src/platform/rbac.js';
import * as users from '../src/platform/users.js';
import { billOfMaterials, components, licenceInventory, licenceKind, purl } from '../src/core/licences.js';
import { exportSettings, importSettings, previewSettings } from '../src/core/settingsFile.js';
import { seedAgents } from '../src/agents/registry.js';

/** What other programs are given: keys, measures, the description of the API, the settings and the list of components. */
const dir = tempDir('programs');
openProjectDb(path.join(dir, 'p.db'));
initCoreSchema();
setActiveProjectConfig({ ...resolveProjectConfig({ id: 'shop', codePath: dir, baseBranch: 'main' }), productDirs: ['.'] });
seedAgents();

const app = express();
app.use(express.json(), attachUser, requireSession, enforceAccess);
mountPlatformRoutes(app, {});
mountFeatureRoutes(app, {});
app.post('/api/control/stop', (_req, res) => res.json({ stopped: true }));
let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0; await new Promise((r) => { server.once('listening', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(() => server.close());

const call = async (method, url, body, headers = {}) => {
  const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, body: json, text, type: res.headers.get('content-type'), cookie: res.headers.getSetCookie()[0]?.split(';')[0] };
};
let count = 0;
const person = (role, more = {}) => {
  const password = randomBytes(9).toString('hex');
  const p = { password, ...users.createUser({ email: `k${++count}@example.test`, password, ...more }) };
  if (role) grantRole(ACTIVE_PROJECT_ID, p.id, role);
  return p;
};
const signIn = async (p) => ({ cookie: (await call('POST', '/api/auth/login', { email: p.email, password: p.password })).cookie });
const newKey = async (p, more = {}) => {
  const r = await call('POST', '/api/auth/keys', { password: p.password, name: 'build', ...more }, await signIn(p));
  assert.equal(r.status, 200, r.text);
  return { ...r.body, as: { authorization: `Bearer ${r.body.key}` } };
};

/* --------------------------------- keys ---------------------------------- */

test('a key is given once, against the password, and only its fingerprint is kept', async () => {
  const p = person('operator');
  const cookie = await signIn(p);
  assert.equal((await call('POST', '/api/auth/keys', { name: 'x', password: 'not this one' }, cookie)).status, 400);
  for (const wrong of [{ name: '' }, { days: 0 }, { days: 366 }, { days: 1.5 }, { scope: 'constructor' }]) {
    assert.equal((await call('POST', '/api/auth/keys', { password: p.password, name: 'x', ...wrong }, cookie)).status, 400, JSON.stringify(wrong));
  }
  const key = await newKey(p);
  const listed = (await call('GET', '/api/auth/keys', null, cookie)).body.keys;
  assert.equal(listed.length, 1);
  assert.equal(listed[0].endsWith, key.key.slice(-4));
  assert.ok(!JSON.stringify(listed).includes(key.key));
  assert.ok(!JSON.stringify(pdb.prepare('SELECT * FROM api_keys').all()).includes(key.key.slice(4)));
  assert.ok(!JSON.stringify(listAudit(50)).includes(key.key.slice(4)));
});

test('a key reads, and does only what it was made for', async () => {
  const p = person('owner');
  const read = await newKey(p);
  assert.equal((await call('GET', '/api/auth/me', null, read.as)).body.user.id, p.id);
  assert.equal((await call('GET', '/api/governance/gates', null, read.as)).status, 200);
  assert.equal((await call('POST', '/api/control/stop', {}, read.as)).status, 403);
  const work = await newKey(p, { scope: 'work' });
  assert.equal((await call('POST', '/api/control/stop', {}, work.as)).status, 200);
  const release = await newKey(p, { scope: 'release' });
  for (const [method, url] of [
    ['PUT', '/api/governance/gates'], ['POST', '/api/governance/settings-file'], ['PUT', '/api/governance/roles'], ['POST', '/api/review-queue/1/decide'], ['POST', '/api/projects'],
    ['POST', '/api/projects/active'], ['POST', '/api/auth/password'], ['GET', '/api/auth/keys'], ['POST', '/api/auth/keys'], ['PUT', '/api/preferences'], ['GET', '/api/projects/browse'],
    // Same right as starting the loop, and none of a script's business: the assistant has tools of its own, a file is code nobody checked.
    ['POST', '/api/chat'], ['POST', '/api/files/write'], ['POST', '/api/runtime/down'], ['POST', '/api/models/pull'], ['POST', '/api/repair/run'], ['POST', '/api/managers/advice/1'], ['POST', '/api/models/config'], ['POST', '/api/tree/clean'],
  ]) assert.equal((await call(method, url, method === 'GET' ? null : {}, release.as)).status, 403, `${method} ${url}`);
});

test('a key never does more than the person behind it, and an administrator’s key does not administer', async () => {
  const weak = person('viewer');
  assert.equal((await call('POST', '/api/control/stop', {}, (await newKey(weak, { scope: 'release' })).as)).status, 403);
  const root = person(null, { role: 'admin' });
  const key = await newKey(root, { scope: 'release' });
  assert.equal((await call('GET', '/api/admin/overview', null, await signIn(root))).status, 200);
  assert.equal((await call('GET', '/api/admin/overview', null, key.as)).status, 403);
  assert.equal((await call('PUT', '/api/governance/webhooks/mail', { host: 'x' }, key.as)).status, 403);
});

test('what is asked further in, past the first door, is answered for the key as well', () => {
  const root = person(null, { role: 'admin' });
  const { user } = resolveKey(`Bearer ${makeKey(root, { name: 'ci', scope: 'release' }).key}`);
  assert.deepEqual(['code.read', 'loop.run', 'deploy.promote', 'scope.write', 'governance.write', 'review.decide', 'roles.write'].map((c) => can(ACTIVE_PROJECT_ID, user, c)), [true, true, true, false, false, false, false]);
  assert.throws(() => overrideOf({ user, body: { override: true } }), /against its rules/, 'a release that sets the rules aside is not for a key');
  assert.equal(allowed(user, { capability: 'loop.run', admin: true }), false);
  assert.deepEqual(accessOf(ACTIVE_PROJECT_ID, user).capabilities.filter((c) => c.endsWith('.write')), ['backlog.write', 'context.write']);
  assert.equal(can('another', resolveKey(`Bearer ${makeKey(root, { name: 'tied', scope: 'work', projectId: createProject({ name: 'Tied', codePath: dir }).id }).key}`).user, 'code.read'), false);
});

test('a key ends: by date, by removing it, with a new password and with the account', async () => {
  const works = async (k) => (await call('GET', '/api/auth/me', null, k.as)).status === 200;
  const p = person('operator');
  const old = await newKey(p);
  pdb.prepare('UPDATE api_keys SET expires_at = 1 WHERE id = ?').run(old.id);
  assert.equal(await works(old), false);
  const removed = await newKey(p);
  assert.equal(await works(removed), true);
  const other = person('operator');
  assert.equal((await call('DELETE', `/api/auth/keys/${removed.id}`, null, await signIn(other))).status, 404, 'not theirs');
  assert.equal((await call('DELETE', `/api/auth/keys/${removed.id}`, null, await signIn(p))).status, 200);
  assert.equal(await works(removed), false);
  const before = await newKey(p);
  users.updateUser(p.id, { password: randomBytes(9).toString('hex') });
  assert.equal(await works(before), false);
  const q = person('operator');
  const suspended = await newKey(q);
  users.updateUser(q.id, { status: 'disabled' });
  assert.equal(await works(suspended), false);
});

test('a key can be tied to one project', async () => {
  createProject({ name: 'Shop', codePath: dir });
  const p = person('operator');
  const key = await newKey(p, { onlyThisProject: true });
  assert.equal(key.project, 'Shop');
  assert.equal((await call('GET', '/api/auth/me', null, key.as)).status, 200);
  pdb.prepare("UPDATE api_keys SET project_id = 'another' WHERE id = ?").run(key.id);
  assert.equal((await call('GET', '/api/governance/gates', null, key.as)).status, 403);
});

/* ------------------------- measures and description ------------------------ */

test('the measures are readable by Prometheus, with a key and not without', async () => {
  updateIteration(startIteration('test'), { status: 'committed', finished_at: Date.now() });
  assert.equal((await call('GET', '/api/metrics/prometheus')).status, 401);
  const r = await call('GET', '/api/metrics/prometheus', null, (await newKey(person('auditor'))).as);
  assert.equal(r.status, 200);
  assert.match(r.type, /^text\/plain/);
  assert.match(r.text, /^isl_iterations_total\{.*status="committed"\} 1$/m);
  assert.match(r.text, /^isl_loop_running(\{.*\})? 0$/m);
  // The format: every line is a comment or `name{labels} number`, and every name is described once.
  for (const l of r.text.trimEnd().split('\n')) assert.match(l, /^(# (HELP|TYPE) \w+ .+|\w+(\{(\w+="(\\.|[^"\\])*",?)*\})? -?[\d.e+]+)$/, l);
  const types = [...r.text.matchAll(/^# TYPE (\w+)/gm)].map((m) => m[1]);
  assert.equal(new Set(types).size, types.length);
});

test('the description of the API names every route, what it needs and what it takes', async () => {
  const doc = (await call('GET', '/api/openapi.json', null, (await newKey(person('viewer'))).as)).body;
  assert.equal(doc.openapi, '3.1.0');
  const routes = apiRoutes();
  assert.ok(routes.length > 250);
  const ids = Object.values(doc.paths).flatMap((p) => Object.values(p).map((o) => o.operationId));
  assert.equal(new Set(ids).size, ids.length, 'every operation has a name of its own');
  assert.equal(doc.paths['/api/review-queue/{id}/decide'].post['x-isl-right'], 'review.decide');
  assert.equal(doc.paths['/api/admin/db/tables'].get['x-isl-right'], 'administrator');
  assert.equal(doc.paths['/api/admin/users'].get['x-isl-right'], 'users.manage');
  assert.deepEqual(doc.paths['/api/auth/login'].post.security, []);
  assert.ok(Object.keys(doc.paths['/api/auth/keys'].post.requestBody.content['application/json'].schema.properties).includes('days'));
  for (const r of routes) assert.doesNotMatch(r.about, /[═─]{3}|\*\/|eslint/, `${r.method} ${r.path}`);
});

/* ------------------------------ settings file ------------------------------ */

test('the settings go into a file and come back in another project, after showing what changes', () => {
  setSetting('qualityGates', null);
  const before = exportSettings({ project: 'Shop' });
  for (const [part, value] of Object.entries(before.settings)) if (value && typeof value === 'object') assert.ok(!Object.values(value).includes(undefined), `${part} names a setting that does not exist`);
  assert.equal(typeof before.settings.models.maxFiles, 'number');
  assert.ok(!/password|secret|token"|@example/i.test(JSON.stringify({ ...before.settings, agents: null })));
  const file = structuredClone(before);
  file.settings.checks.gates.minScore = 81;
  file.settings.schedule.startHour = 3;
  file.settings.approvals = { enabled: true, rules: [{ id: 'pay', when: { paths: ['pay/**'] }, then: 'review' }] };
  const shown = Object.fromEntries(previewSettings(JSON.stringify(file)).parts.map((p) => [p.name, p.changes]));
  assert.deepEqual(shown.checks, [{ what: 'gates.minScore', from: '60', to: '81' }]);
  assert.equal(shown.work.length, 0);
  assert.equal(exportSettings().settings.checks.gates.minScore, 60, 'a preview writes nothing');
  const done = importSettings(file, { parts: ['checks', 'approvals'], by: 'me' });
  assert.deepEqual(done.changed, ['checks', 'approvals']);
  const now = exportSettings().settings;
  assert.equal(now.checks.gates.minScore, 81);
  assert.equal(now.approvals.rules[0].id, 'pay');
  assert.equal(now.schedule.startHour, before.settings.schedule.startHour, 'a part that was not asked for');
  done.putBack();
  assert.deepEqual(exportSettings().settings, before.settings);
});

test('a file with one wrong value changes nothing', () => {
  const before = exportSettings().settings;
  const file = exportSettings();
  file.settings.checks.gates.minScore = 12;
  file.settings.approvals = { enabled: true, rules: [{ then: 'nonsense' }] };
  assert.throws(() => importSettings(file), /invalid policy/);
  assert.deepEqual(exportSettings().settings, before);
  for (const wrong of [null, 'x', {}, { format: 'isl-settings' }, { format: 'isl-settings', version: 9, settings: {} }, { format: 'isl-settings', version: 1, settings: [] }]) assert.throws(() => previewSettings(wrong), /settings file/);
});

test('the agents come with their instructions, also the ones somebody added', () => {
  const file = exportSettings();
  file.settings.agents.quality.enabled = false;
  file.settings.agents['price-lists'] = { enabled: true, maxProposals: 2, scope: { include: ['prices/**'], exclude: [] }, objective: 'x', instructions: 'Look at the price lists and keep them consistent with the catalogue, always with a test.', custom: { name: 'Price lists', description: 'Keeps the prices right', theme: 'backend', owner: null } };
  importSettings(file, { parts: ['agents'] });
  assert.equal(getAgent('quality').enabled, false);
  assert.equal(getAgent('price-lists').maxProposals, 2);
  assert.match(getAgent('price-lists').systemPrompt, /catalogue/);
});

test('how much of the handbook the agents read goes from one project to another', () => {
  const file = exportSettings();
  assert.equal(file.settings.handbook, 'usual');
  file.settings.handbook = 'little';
  importSettings(file, { parts: ['handbook'] });
  assert.equal(exportSettings().settings.handbook, 'little');
  assert.throws(() => importSettings({ ...file, settings: { handbook: 'all of it' } }), /handbook/);
});

/* -------------------------------- components ------------------------------- */

test('a licence is judged by what it lets you do, not by how it is written', () => {
  for (const [licence, kind] of [['MIT', 'permissive'], ['(MIT OR GPL-3.0)', 'permissive'], ['MIT AND GPL-3.0-only', 'copyleft'], ['Apache-2.0 WITH LLVM-exception', 'permissive'], ['MIT/Apache-2.0', 'permissive'],
    ['GNU General Public License v3 (GPLv3)', 'copyleft'], ['BSD License', 'permissive'], ['BUSL-1.1', 'unknown'], ['SEE LICENSE IN x', 'unknown'], ['CC-BY-SA-4.0', 'copyleft'], ['', 'unknown'], [null, 'unknown']]) assert.equal(licenceKind(licence), kind, String(licence));
});

test('the libraries of every language are listed, with the licence each package manager left on this computer', () => {
  const root = path.join(dir, 'mixed');
  const home = path.join(dir, 'home');
  const put = (at, text) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text); };
  put(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'x' }, 'node_modules/@a/b': { version: '1.0.0', license: 'MIT' }, 'node_modules/c': { version: '2.0.0' } } }));
  put(path.join(root, 'node_modules/c/package.json'), JSON.stringify({ name: 'c', version: '2.0.0', licenses: [{ type: 'GPL-3.0' }] }));
  put(path.join(root, 'api/requirements.txt'), 'Flask==3.0.0\nmissing==1.0\n');
  put(path.join(root, 'api/.venv/Lib/site-packages/flask-3.0.0.dist-info/METADATA'), 'Name: Flask\nLicense-Expression: BSD-3-Clause\n\nLicense: nonsense in the text');
  put(path.join(root, 'tool/Cargo.lock'), '[[package]]\nname = "serde"\nversion = "1.0.1"\nsource = "registry+x"\n');
  put(path.join(home, '.cargo/registry/src/index-1/serde-1.0.1/Cargo.toml'), '[package]\nname = "serde"\nlicense = "MIT OR Apache-2.0"\n');
  put(path.join(root, 'svc/go.mod'), 'module x\n\nrequire github.com/Foo/bar v1.2.0\n');
  put(path.join(home, 'go/pkg/mod/github.com/!foo/bar@v1.2.0/LICENSE'), 'Mozilla Public License Version 2.0\n');
  put(path.join(root, 'java/pom.xml'), '<project><dependencies><dependency><groupId>org.x</groupId><artifactId>y</artifactId><version>1.1</version></dependency></dependencies></project>');
  put(path.join(home, '.m2/repository/org/x/y/1.1/y-1.1.pom'), '<project><licenses><license><name>Eclipse Public License</name></license></licenses></project>');
  const got = Object.fromEntries(components({ root, home }).map((c) => [c.name, c.licence]));
  assert.deepEqual(got, { '@a/b': 'MIT', c: 'GPL-3.0', Flask: 'BSD-3-Clause', missing: null, serde: 'MIT OR Apache-2.0', 'github.com/Foo/bar': 'MPL-2.0', 'org.x:y': 'Eclipse Public License' });
  const inventory = licenceInventory({ root, home });
  assert.equal(inventory.packages, 7);
  assert.equal(inventory.unread, 1);
  assert.deepEqual(inventory.flagged.map((f) => f.name).sort(), ['c', 'github.com/Foo/bar', 'org.x:y']);
  const bom = billOfMaterials({ root, home, name: 'Shop', version: 'abc' });
  assert.equal(bom.bomFormat, 'CycloneDX');
  assert.deepEqual(bom.components.map((c) => c.purl).sort(), ['pkg:cargo/serde@1.0.1', 'pkg:golang/github.com/Foo/bar@v1.2.0', 'pkg:maven/org.x/y@1.1', 'pkg:npm/%40a/b@1.0.0', 'pkg:npm/c@2.0.0', 'pkg:pypi/flask@3.0.0', 'pkg:pypi/missing@1.0']);
  assert.deepEqual(bom.components.find((c) => c.name === 'serde').licenses, [{ expression: 'MIT OR Apache-2.0' }]);
  assert.equal(purl({ ecosystem: 'npm', name: 'x', version: '1.0.0+b' }), 'pkg:npm/x@1.0.0%2Bb');
});

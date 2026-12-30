import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import { API_SHAPES } from '../dashboard/src/test/shapes.js';
import { realServer, smallProject } from './helpers/realServer.js';

/**
 * The dashboard and the server agree on the answers.
 *
 * The tests of the dashboard work on invented answers. When an invented one has a field the server does not
 * send, the test is green and the page is blank: the first-run guide told people who had a project that they
 * had none, for as long as it existed. So this starts a real server on an empty project and compares.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const skip = fs.existsSync(path.join(ROOT, 'dashboard/node_modules/react')) ? false : 'the packages of the dashboard are not installed';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-contract-'));
let api, base, project, http, signIn, stop, admin;

before(async () => {
  if (skip) return;
  project = smallProject(dir);
  ({ base, signIn, http, stop, cookie: admin } = await realServer(dir, project, { ISL_TRUST_PROXY: 'loopback' }));
  globalThis.location = { origin: base, href: `${base}/`, protocol: 'http:', host: new URL(base).host };
  globalThis.fetch = (url, options = {}) => http(new URL(url, base), { ...options, headers: { ...options.headers, cookie: admin, origin: base } });
  ({ api } = await import(pathToFileURL(path.join(ROOT, 'dashboard/src/api.js')).href));
});

after(async () => {
  await stop?.();
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows may still hold the database */ }
});

const kind = (v) => (Array.isArray(v) ? 'array' : typeof v);

/** Every field of `fake` that `real` has not got. An empty answer says nothing about what it would contain. */
function invented(fake, real, at, out) {
  if (fake == null || real == null) return out;
  if (kind(fake) !== kind(real)) out.push(`${at} is ${kind(fake)}, the server sends ${kind(real)}`);
  else if (Array.isArray(fake)) invented(fake[0], real[0], `${at}[0]`, out);
  else if (typeof fake === 'object') {
    if (at.includes('.') && !Object.keys(real).length) return out;
    for (const k of Object.keys(fake)) {
      if (!(k in real)) out.push(`${at}.${k}`);
      else invented(fake[k], real[k], `${at}.${k}`, out);
    }
  }
  return out;
}

test('a quiet connection is kept for longer than the server can be busy', { skip }, async () => {
  assert.match((await http(`${base}/api/health`)).headers.get('keep-alive'), /timeout=75/);
});

test('a live connection ends with the session it was opened with', { skip }, async () => {
  const cookie = await signIn();
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie, origin: base } });
  await new Promise((ok, no) => { ws.once('message', ok); ws.once('error', no); });
  const closed = new Promise((ok) => ws.once('close', ok));
  assert.equal((await http(`${base}/api/auth/logout`, { method: 'POST', headers: { cookie, origin: base } })).status, 200);
  assert.equal(await closed, 4401);
});

test('behind a proxy with https a live connection is judged as a page is', { skip }, async () => {
  const token = /isl_session=([^;]+)/.exec(admin)[1];
  const first = (cookie) => new Promise((ok, no) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie, origin: base.replace('http', 'https'), 'x-forwarded-proto': 'https', 'x-forwarded-for': '192.0.2.7' } });
    ws.once('message', (m) => { ok(JSON.parse(m).type); ws.close(); }); ws.once('close', (code) => ok(code)); ws.once('error', no);
  });
  assert.deepEqual([await first(`__Host-isl_session=${token}`), await first(`isl_session=${token}`)], ['hello', 4401]);
});

test('every address the dashboard calls is one the server answers', () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const routes = new Set(fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => path.join('src', f))
    .flatMap((f) => [...read(f).matchAll(/\b(?:app|router|r)\.(get|post|put|patch|delete)\(\s*'(\/api\/[^']+)'/g)].map((m) => `${m[1]} ${m[2].replace(/:\w+(\([^)]*\))?/g, ':x')}`)));
  const called = [...read('dashboard/src/api.js').matchAll(/\b(get|post|put|patch|del)\(\s*['`](\/api\/[^'`?]+)/g)].map((m) => `${m[1] === 'del' ? 'delete' : m[1]} ${m[2].replace(/\$\{[^}]*\}/g, ':x')}`);
  assert.ok(called.length > 120, `only ${called.length} calls were found`);
  assert.deepEqual([...new Set(called)].filter((c) => !routes.has(c)), []);
});

test('the answers the dashboard is tested with are the ones the server sends', { skip }, async () => {
  const NEED_A_RUN = ['iteration', 'compareConfigs', 'conversation', 'inboxPeople']; // a run, an evaluation set or something that waits: an empty project has none
  const ARGUMENTS = {
    validatePath: [project], refactorPlan: ['src/index.js'], fileRead: ['src/index.js'], fileDiff: ['src/index.js'], filesTree: [''], filesSearch: ['index'], browseFolders: [''],
    agentPrompts: ['quality'], comments: ['agent:quality'], commentCounts: ['run'], history: ['rules'], historySince: ['rules', 60_000], agentInstructions: ['quality'], agentToCopy: ['quality'], conversations: [{ iteration: 1 }],
    similarChanges: ['add'], contractDiff: ['HEAD'], dbTables: ['platform'], dbRows: ['platform', 'users'], simulatePolicy: [API_SHAPES.policy.policy], digest: [{ days: 1 }],
    blastRadius: ['src/index.js'], compareModels: [{ days: 30 }], managersHistory: [{ days: 30 }],
    manager: ['Quality'], askManager: ['Quality', 'which_check_fails'], tryThreshold: ['passRate', 80], skillText: ['tdd-cycle'], handbookPage: ['python'], searchHandbook: ['asyncio'], setHandbook: [{ inFront: 'much' }], connectEditor: [{ challenge: 'x'.repeat(43), name: 'desk' }],
  };
  // Depend on what is on the machine, or are there only when there is something to say.
  ARGUMENTS.person = [(await api.users())[0].id];
  // The first event, or the first thing a manager did, can be of another kind than the invented one: on a slow machine there is one.
  const OPTIONAL = [/^(events|manager\.decisions)\[0\]\./, /^inbox\.items\[0\]\.(key|vars)$/, /^health\.ollama\.model$/, /\.by[A-Z]\w*\.\w+$/, /^managers\.briefs\[0\]\.(peerContext|models)$/, /^runEstimate\./];
  const wrong = [];
  let compared = 0;
  await Promise.all(Object.entries(API_SHAPES).filter(([name]) => !NEED_A_RUN.includes(name)).map(async ([name, fake]) => {
    if (typeof api[name] !== 'function') { wrong.push(`api.${name} does not exist`); return; }
    const real = await api[name](...(ARGUMENTS[name] || [])).catch((e) => { wrong.push(`${name}: ${e.message}`); return null; });
    if (real !== null) compared++;
    wrong.push(...invented(fake, real, name, []));
  }));
  assert.deepEqual(wrong.filter((w) => !OPTIONAL.some((re) => re.test(w))), []);
  assert.ok(compared > 80, `only ${compared} answers were compared`);
});

/** The events a person's pages receive while `during` runs. */
async function eventsOf(types, during) {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie: await signIn(), origin: base } });
  await new Promise((ok, no) => { ws.once('message', ok); ws.once('error', no); });
  const seen = [];
  ws.on('message', (m) => { const e = JSON.parse(m); if (types.includes(e.type)) seen.push(e); });
  await during(seen);
  await new Promise((r) => setTimeout(r, 300));
  ws.close();
  return seen;
}

test('a release the rules hold back goes ahead only with an explicit yes', { skip }, async () => {
  await api.setQualityGates({ blockOnHighCve: true });
  assert.equal((await (await fetch('/api/deploy')).json()).overrideNeeded.length, 1, 'nobody has looked at the dependencies yet');
  await assert.rejects(api.promote(null), /To release anyway/);
  const announced = await eventsOf(['deploy.promoted', 'docs.updated_check'], async () => {
    assert.equal((await api.promote(null, { override: true })).promoted, 1);
  });
  assert.deepEqual(announced.map((e) => e.type).sort(), ['deploy.promoted', 'docs.updated_check'], 'whoever passes the news on must not send it a second time');
  assert.equal((await api.auditTrail()).entries.some((e) => e.action === 'deploy.override'), true);
  assert.equal((await (await fetch('/api/deploy')).json()).ahead, 0, 'what was just released is no longer waiting');
});

test('what is saved is answered as it is read, or the page goes on thinking that it has to be saved', { skip }, async () => {
  assert.deepEqual(await api.setQualityGates({ minScore: 61 }), await api.qualityGates());
  const { automatic, hours } = (await api.reviewQueue()).duty;
  assert.deepEqual(await api.setReviewDuty({ hours }), { automatic, hours });
});

test('a rule that changes is announced to the other pages, a question about it is not', { skip }, async () => {
  const seen = await eventsOf(['config.changed'], async (sofar) => {
    await api.checkProtected(['src/index.js']);
    await assert.rejects(api.addWebhook({ url: 'ftp://nowhere' }));
    assert.deepEqual(sofar, []);
    await api.setQualityGates({ requireTests: true });
  });
  assert.deepEqual(seen.map((e) => e.what), ['rules']);
});

test('a project that is added or renamed is announced to the pages already open', { skip }, async () => {
  const codePath = path.join(dir, 'lamp');
  fs.mkdirSync(codePath);
  const seen = await eventsOf(['project.changed'], async () => {
    const { id } = await api.createProject({ name: 'Lamp', codePath });
    await api.updateProject(id, { name: 'Lamps' });
  });
  assert.equal(seen.length, 2);
});

test('only who can change a webhook reads its whole address', { skip }, async () => {
  await api.addWebhook({ url: 'https://hooks.example.test/services/T1/very-secret?key=1', events: ['health.dropped'] });
  await assert.rejects(api.addWebhook({ url: 'http://127.0.0.1:9/hook' }), /inside this network/);
  const viewer = { email: 'viewer@example.test', password: randomBytes(12).toString('hex') };
  await api.createUser({ ...viewer, name: 'V', role: 'viewer' });
  const cookie = await signIn(viewer);
  const seen = await (await http(`${base}/api/governance/webhooks`, { headers: { cookie } })).json();
  assert.equal(seen.hooks[0].url, 'https://hooks.example.test/…');
  assert.match((await api.webhooks()).hooks[0].url, /very-secret/);
});

test('ISL_HOST keeps the server on the address it names', { skip }, async (t) => {
  const outside = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal);
  if (!outside) return t.skip('this machine has no other address');
  await assert.rejects(http(`${base.replace('127.0.0.1', outside.address)}/api/health`));
});

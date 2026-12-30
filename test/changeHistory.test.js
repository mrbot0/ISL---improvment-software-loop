import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { realServer, smallProject } from './helpers/realServer.js';

/**
 * Each page that saves something leaves a before and an after, on the real server with its real routes: a list of the
 * routes that change something is the kind of list that a new route is not added to.
 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-history-'));
let s, other;
const call = async (method, url, body, cookie = s.cookie, more = {}) => {
  const r = await s.http(s.base + url, { method, headers: { 'content-type': 'application/json', origin: s.base, cookie, ...more }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json() };
};
const history = async (about, cookie) => (await call('GET', `/api/history?about=${encodeURIComponent(about)}`, null, cookie)).body;

before(async () => {
  s = await realServer(dir, smallProject(dir));
  // Somebody else, who can see the project but not its code.
  const made = await call('POST', '/api/admin/users', { email: 'reader@example.test', name: 'Reader', role: 'viewer' });
  assert.ok(made.status < 300, JSON.stringify(made.body));
  const project = (await call('GET', '/api/projects')).body.active.id;
  const uid = made.body.user?.id ?? made.body.id;
  assert.ok((await call('POST', '/api/governance/roles', { userId: uid, role: 'auditor' })).status < 300);
  const password = `${uid}Aa1!`; // chosen here, for an account that lives as long as this test
  other = { project, cookie: await s.signIn({ email: 'reader@example.test', password, inviteCode: made.body.inviteCode ?? made.body.user?.inviteCode }) };
});
after(async () => {
  await s?.stop();
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows may still hold the database */ }
});

test('every page that changes the rules leaves what was there before and what is there now', async () => {
  const PAGES = [
    ['checks', '/api/governance/gates', { minScore: 81 }],
    ['checks', '/api/coverage-gate', { mode: 'enforce' }],
    ['checks', '/api/scope-gate', { mode: 'enforce' }],
    ['checks', '/api/copied-code', { mode: 'enforce' }],
    ['checks', '/api/mutation-check', { mode: 'enforce' }],
    ['checks', '/api/attacks/mode', { runs: true }],
    ['checks', '/api/flaky/retries', { retries: 3 }],
    ['checks', '/api/change-budget', { softFiles: 7 }],
    ['protectedPaths', '/api/governance/protected', { paths: ['infra/**'] }],
    ['autonomy', '/api/autonomy', { guardDrop: 7 }],
    ['autonomy', '/api/dora/bake-window', { minutes: 44 }],
    ['autonomy', '/api/control/config', { applyMode: 'direct' }],
    ['schedule', '/api/schedule', { enabled: true }],
    ['work', '/api/scope', { focus: { ux: 9 } }],
    ['goal', '/api/goal', { text: 'Sell more' }],
    ['budget', '/api/governance/cost/budget', { softTokens: 1000 }],
    ['managers', '/api/managers/Quality/enabled', { enabled: false }],
    ['models', '/api/models/routing', { maxFiles: 5 }],
    ['models', '/api/models/assignments/auto', { on: false }],
    ['language', '/api/writing-language', { language: 'it' }],
  ];
  const silent = [];
  for (const [part, url, body] of PAGES) {
    const before = (await history(`rules:${part}`)).list.length;
    const r = await call('POST', url, body);
    const { list } = await history(`rules:${part}`);
    if (r.status >= 300 || list.length !== before + 1 || !list[0].changes.length) silent.push(`${url}: ${r.status} ${JSON.stringify(r.body).slice(0, 160)}`);
  }
  assert.deepEqual(silent, []);
  const [gate] = (await history('rules:checks')).list.filter((h) => h.changes.some((c) => c.what === 'gates.minScore'));
  assert.equal(gate.changes.find((c) => c.what === 'gates.minScore').to, '81');
  const all = await history('rules');
  assert.ok(all.list.length === 20 && all.list.every((h) => h.about.startsWith('rules:') && h.by), 'and all together, each with who did it');
});

test('an agent, a project and the company too; what failed or changed nothing leaves nothing', async () => {
  const about = 'agent:quality';
  assert.ok((await call('PATCH', '/api/agents/quality', { systemPrompt: 'You look after the quality of this shop, and of its tests above all.' })).status < 300);
  assert.ok((await call('PATCH', '/api/agents/quality', { enabled: false })).status < 300);
  assert.ok((await call('PATCH', '/api/agents/quality', { enabled: false })).status < 300);
  assert.ok((await call('PATCH', '/api/agents/nobody', { enabled: false })).status >= 400);
  const { list } = await history(about);
  assert.deepEqual(list.map((h) => h.changes.map((c) => c.what)), [['enabled'], ['instructions']]);
  assert.match(list[1].changes[0].to, /quality of this shop/);
  const seen = (await history(about, other.cookie)).list[1].changes[0];
  assert.deepEqual([seen.hidden, seen.from, seen.to], [true, null, null], 'the instructions quote the code');

  const id = other.project;
  assert.ok((await call('PATCH', `/api/projects/${id}`, { description: 'Sells shoes' })).status < 300);
  assert.deepEqual((await history(`project:${id}`)).list[0].changes.map((c) => [c.what, c.to]), [['description', 'Sells shoes']]);
  assert.equal((await call('GET', '/api/history?about=rules:company', null, other.cookie)).status, 403);
  // Written as a list it was not the same to who checked, and was the same to who read.
  for (const about of ['about[]=rules:company', 'about=rules:company&about=rules:company', 'about[x]=rules:company']) assert.equal((await call('GET', `/api/history?${about}`, null, other.cookie)).status, 400, about);
  assert.ok((await call('POST', '/api/governance/egress', { webSearch: false })).status < 300);
  assert.deepEqual((await history('rules:company')).list[0].changes.map((c) => c.what), ['whatLeaves.webSearch']);
  // The router takes these addresses too: what goes through them must not go by unseen.
  assert.ok((await call('POST', '/api/governance/egress/', { webSearch: true })).status < 300);
  assert.ok((await call('PATCH', '/api/agents/quality/', { enabled: true })).status < 300);
  assert.equal((await history('rules:company')).list.length, 2);
  assert.deepEqual((await history(about)).list[0].changes.map((c) => c.what), ['enabled']);
});

test('who saves over what somebody else has just changed is told first, with who and what', async () => {
  const mate = await call('POST', '/api/admin/users', { email: 'mate@example.test', name: 'Mate', role: 'admin' });
  const uid = mate.body.user?.id ?? mate.body.id;
  const cookie = await s.signIn({ email: 'mate@example.test', password: `${uid}Aa1!`, inviteCode: mate.body.inviteCode ?? mate.body.user?.inviteCode });
  await new Promise((r) => setTimeout(r, 60)); // what the tests before did is not of now
  const opened = Date.now();
  const writing = (about, ms = Date.now() - opened) => ({ 'x-isl-writing': `${about} ${ms}` }); // however slow the machine
  assert.ok((await call('POST', '/api/governance/gates', { minScore: 66 }, cookie)).status < 300);
  const refused = await call('POST', '/api/governance/gates', { minScore: 90 }, s.cookie, writing('rules:checks'));
  assert.equal(refused.status, 409);
  assert.deepEqual(refused.body.meanwhile.map((m) => [m.by, m.changes.map((c) => [c.what, c.to])]), [['Mate', [['gates.minScore', '66']]]]);
  assert.equal((await call('GET', '/api/governance/gates')).body.minScore, 66, 'nothing was saved');
  // The same, while one is still writing: only what the others did, and only since then.
  const meanwhile = async (since, who) => (await call('GET', `/api/history?about=rules:checks&since=${since}`, undefined, who)).body.list.map((m) => m.by);
  assert.deepEqual([await meanwhile(Date.now() - opened, s.cookie), await meanwhile(Date.now() - opened, cookie), await meanwhile(0, s.cookie)], [['Mate'], [], []]);
  // Their own change, another thing, and a page that has seen it already: none of them stops.
  assert.ok((await call('POST', '/api/governance/gates', { minScore: 67 }, cookie, writing('rules:checks'))).status < 300);
  assert.ok((await call('POST', '/api/governance/protected', { paths: ['ops/**'] }, s.cookie, writing('rules:protectedPaths'))).status < 300);
  assert.ok((await call('POST', '/api/governance/gates', { minScore: 90 }, s.cookie, writing('rules:checks', 0))).status < 300);
  assert.ok((await call('POST', '/api/governance/gates', { minScore: 91 }, s.cookie, writing('nonsense', 'x'))).status < 300);
  assert.ok((await call('POST', '/api/governance/gates', { minScore: 92 })).status < 300, 'saved all the same, when they say so');
});

test('a page that looks as another role hears on the live connection what that role would', async () => {
  const hello = (as) => new Promise((ok, no) => {
    const ws = new WebSocket(`${s.base.replace('http', 'ws')}/ws${as ? `?as=${as}` : ''}`, { headers: { cookie: s.cookie, origin: s.base } });
    ws.once('message', (m) => { ws.close(); ok(JSON.parse(m).type); });
    ws.once('close', (code) => ok(code));
    ws.once('error', no);
  });
  assert.deepEqual(await Promise.all([hello(), hello('viewer'), hello('nothing')]), ['hello', 'hello', 4401]);
});

test('who has the same thing open is told of the others, by name, and of nobody when they go', async () => {
  const page = async (cookie) => {
    const ws = new WebSocket(`${s.base.replace('http', 'ws')}/ws`, { headers: { cookie, origin: s.base } });
    await new Promise((ok, no) => { ws.once('message', ok); ws.once('error', no); });
    const heard = [];
    ws.on('message', (m) => { const e = JSON.parse(m); if (e.type === 'presence') heard.push([e.about, e.people.map((p) => p.name)]); });
    return { ws, heard, look: (about) => ws.send(JSON.stringify({ looking: about })) };
  };
  const until = async (is) => { for (let i = 0; i < 60 && !is(); i++) await new Promise((r) => setTimeout(r, 25)); };
  const [ann, bob, annAgain] = [await page(s.cookie), await page(other.cookie), await page(s.cookie)];
  ann.look('review:4');
  await until(() => ann.heard.length === 1);
  annAgain.look('review:4');
  await until(() => annAgain.heard.length === 1);
  assert.deepEqual(annAgain.heard, [['review:4', []]], 'the same person in two windows is not somebody else');
  bob.look('review:4');
  await until(() => ann.heard.at(-1)?.[1].length === 1);
  assert.deepEqual(ann.heard.at(-1), ['review:4', ['Reader']]);
  assert.equal(bob.heard.at(-1)[1].length, 1);
  bob.ws.send('not json');
  bob.look('<b>x</b>');
  await until(() => ann.heard.at(-1)[1].length === 0);
  assert.deepEqual(ann.heard.at(-1), ['review:4', []]);
  bob.look('review:4');
  await until(() => ann.heard.at(-1)[1].length === 1);
  bob.ws.close();
  await until(() => ann.heard.at(-1)[1].length === 0);
  assert.deepEqual(ann.heard.at(-1), ['review:4', []]);
  ann.ws.close(); annAgain.ws.close();
});

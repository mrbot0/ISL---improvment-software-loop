import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { asksForPassword, capabilityFor, enforceAccess, eventFor, hasRule, overrideOf, rejectForeignOrigin, rejectOtherProject, requireSession, sameOrigin } from '../src/platform/accessPolicy.js';
import { CAPABILITIES, ROLE_CAPS } from '../src/platform/capabilities.js';
import { CHAT_TOOLS, TOOL_CAPS } from '../src/chat.js';
import { ACTIVE_PROJECT_ID } from '../src/config.js';
import { grantRole } from '../src/platform/rbac.js';
import { createUser } from '../src/platform/users.js';

const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
const mutating = files('src').flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/app\.(post|put|patch|delete)\(\s*'(\/api\/[^']+)'/g)].map((m) => ({ method: m[1].toUpperCase(), path: m[2].replace(/:\w+/g, 'x') })));

/** Run the middleware as `role` and report the status it answered, or 200 if it let the request in. */
function as(user, method, url) {
  let status = 200;
  enforceAccess({ method, path: url, user }, { status(s) { status = s; return this; }, json() { return this; } }, () => {});
  return status;
}
const viewer = { id: 'v', email: 'viewer@test', role: 'viewer' };
const member = { id: 'm', email: 'member@test', role: 'user' };
const admin = { id: 'a', email: 'admin@test', role: 'admin' };

test('every route that changes something has a line in the access table', () => {
  assert.ok(mutating.length > 90, 'the scan must really be finding the routes');
  assert.deepEqual(mutating.filter((r) => !hasRule(r.path)).map((r) => `${r.method} ${r.path}`), []);
});

test('a viewer cannot operate, decide, promote or edit', () => {
  for (const p of ['/api/control/stop', '/api/files/write', '/api/deploy/promote', '/api/proposals/3/approve', '/api/models/config', '/api/models/assignments/security', '/api/runtime/up', '/api/chat']) {
    assert.equal(as(viewer, 'POST', p), 403, p);
  }
  assert.equal(as(viewer, 'PUT', '/api/preferences'), 200, 'but their own preferences are theirs');
});

test('a plain member operates the loop, and does not approve or change governance', () => {
  assert.equal(as(member, 'POST', '/api/control/start'), 200);
  assert.equal(as(member, 'POST', '/api/models/assignments/tests'), 200);
  assert.equal(as(member, 'POST', '/api/deploy/promote'), 403);
  assert.equal(as(member, 'POST', '/api/review-queue/1/decide'), 403);
  assert.equal(as(member, 'POST', '/api/governance/egress'), 403);
});

test('an administrator can do everything', () => {
  for (const r of mutating) assert.equal(as(admin, r.method, r.path), 200, r.path);
});

test('a route nobody listed needs the highest capability, not none', () => {
  assert.equal(capabilityFor('POST', '/api/something/new'), 'governance.write');
});

test('an auditor reads the record and never the code', () => {
  assert.ok(!ROLE_CAPS.auditor.includes('code.read'));
  for (const p of ['/api/files/read', '/api/iterations/4/diff', '/api/knowledge']) assert.equal(capabilityFor('GET', p), 'code.read');
  assert.equal(capabilityFor('GET', '/api/governance/audit'), 'audit.read');
  assert.equal(capabilityFor('GET', '/api/governance/evidence/4'), 'evidence.read');
  assert.equal(capabilityFor('GET', '/api/iterations/4'), 'project.read', 'the server takes the change out of it: dashboardBrowser.test.js');
  assert.equal(capabilityFor('GET', '/api/backlog'), 'project.read');
  assert.equal(capabilityFor('GET', '/api/governance/injections'), 'code.read', 'it quotes the files');
});

test('a write from another site is refused, also when that site is another port of localhost', () => {
  const from = (origin) => ({ host: 'localhost:7878', ...(origin ? { origin } : {}) });
  assert.equal(sameOrigin(from('http://localhost:7878')), true);
  assert.equal(sameOrigin(from('http://localhost:5173')), false, 'the application under improvement');
  assert.equal(sameOrigin(from('null')), false);
  assert.equal(sameOrigin(from(null)), true, 'a command-line client');
  const status = (method, origin) => { let s = 200; rejectForeignOrigin({ method, path: '/api/control/stop', headers: from(origin) }, { status(x) { s = x; return this; }, json() {} }, () => {}); return s; };
  assert.equal(status('POST', 'http://localhost:5173'), 403);
  assert.equal(status('GET', 'http://localhost:5173'), 200);
});

test('Alfred declares the permission of every tool that changes something', () => {
  const READS = /^(get_|list_|search_|recent_|ask_|open_handbook$)/;
  const missing = CHAT_TOOLS.map((t) => t.function.name).filter((n) => !READS.test(n) && !TOOL_CAPS[n]);
  assert.deepEqual(missing, []);
});

test('the guards and the router read the same path: no case, slash or doubling gets past them', async () => {
  const build = (user) => {
    const app = express(); // default routing on purpose: the guards must hold without the app setting
    app.use((req, _res, next) => { req.user = user; next(); });
    app.use(rejectForeignOrigin, requireSession, enforceAccess);
    app.all('*', (_req, res) => res.send('REACHED'));
    return app;
  };
  const ask = async (user, urls, headers) => {
    const server = build(user).listen(0);
    try {
      const at = `http://127.0.0.1:${server.address().port}`;
      return await Promise.all(urls.map(async (u) => (await fetch(at + u, { method: 'POST', headers })).status));
    } finally { server.close(); }
  };
  const variants = (p) => [p, `${p}/`, p.toUpperCase(), p.replace('/api/', '/Api/'), p.replace('/api/', '/api//')];
  assert.deepEqual(new Set(await ask(null, variants('/api/control/stop'))), new Set([401]), 'no session');
  assert.deepEqual(new Set(await ask(member, [...variants('/api/deploy/promote'), ...variants('/api/proposals/3/approve')])), new Set([403]), 'an operator still cannot approve');
  assert.deepEqual(new Set(await ask(admin, variants('/api/control/stop'), { origin: 'http://localhost:5173' })), new Set([403]), 'another site');
  assert.deepEqual(await ask(null, ['/api/auth/login', '/api/auth/login/']), [200, 200]);
});

test('a read that nobody declared harmless needs code.read', () => {
  for (const p of ['/api/runtime/schema', '/api/context/documents', '/api/deploy/recovery-patch', '/api/contract/diff', '/api/chat/messages', '/api/something/new']) {
    assert.equal(capabilityFor('GET', p), 'code.read', p);
  }
});

test('live events reach an auditor without their content', () => {
  const event = { id: 1, type: 'impl.tool', ts: 5, agentId: 'tests', args: { content: 'const secret = 1' } };
  assert.equal(eventFor(member, event), event);
  const person = createUser({ email: 'auditor@test.example', createdBy: 'test' });
  grantRole(ACTIVE_PROJECT_ID, person.id, 'auditor');
  assert.equal(eventFor(person, event).type, 'impl.tool');
  assert.ok(!('args' in eventFor(person, event)));
  assert.equal(eventFor(null, event), null);
});

test('to release against the rules takes the right to change them, and a name', () => {
  assert.deepEqual(overrideOf({ user: viewer, body: { stash: true } }), { override: false, by: 'viewer@test' });
  assert.deepEqual(overrideOf({ user: admin, body: { override: true } }), { override: true, by: 'admin@test' });
  assert.throws(() => overrideOf({ user: member, body: { override: true } }), (err) => err.status === 403);
});

test('a click on a page that shows another project changes nothing in the open one', () => {
  const answer = (method, path, project) => { let s = 200; rejectOtherProject({ method, path, headers: project ? { 'x-isl-project': project } : {} }, { status(x) { s = x; return this; }, json() {} }, () => {}); return s; };
  assert.equal(answer('POST', '/api/proposals/7/approve', 'the-one-before'), 409);
  assert.equal(answer('GET', '/api/proposals/7', 'the-one-before'), 200);
  assert.equal(answer('POST', '/api/proposals/7/approve'), 200, 'a script says nothing of a page');
  for (const path of ['/api/control/shutdown', '/api/control/stop', '/api/control/cancel', '/api/auth/logout', '/api/projects/active', '/api/models/pull']) assert.equal(answer('POST', path, 'the-one-before'), 200, `${path} is not about a project`);
  for (const path of ['/api/control/restart', '/api/files', '/api/deploy/promote', '/api/runs/3', '/api/dora/7/resolve', '/api/context/findings/2', '/api/flaky/release', '/api/something-new']) assert.equal(answer('POST', path, 'the-one-before'), 409, `${path} is about a project`);
});

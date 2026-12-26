import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { capabilityFor, enforceAccess, hasRule, rejectForeignOrigin, sameOrigin } from '../src/platform/accessPolicy.js';
import { ROLE_CAPS } from '../src/platform/rbac.js';
import { CHAT_TOOLS, TOOL_CAPS } from '../src/chat.js';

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
  for (const p of ['/api/files/read', '/api/iterations/4', '/api/knowledge']) assert.equal(capabilityFor('GET', p), 'code.read');
  assert.equal(capabilityFor('GET', '/api/governance/audit'), null);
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
  const READS = /^(get_|list_|search_|recent_)/;
  const missing = CHAT_TOOLS.map((t) => t.function.name).filter((n) => !READS.test(n) && !TOOL_CAPS[n]);
  assert.deepEqual(missing, []);
});

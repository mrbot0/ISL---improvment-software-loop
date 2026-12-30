import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import express from 'express';

await import('../src/platform/platformDb.js');
const { attachUser } = await import('../src/platform/authMiddleware.js');
const { enforceAccess, requireSession } = await import('../src/platform/accessPolicy.js');
const { nameOfHere, setCompanyLook } = await import('../src/platform/look.js');
const { mountLookRoutes } = await import('../src/platform/routes/lookRoutes.js');
const { startSecondFactor } = await import('../src/platform/secondFactor.js');
const { createSession, createUser } = await import('../src/platform/users.js');
const { compose } = await import('../src/connect/smtp.js');

const app = express();
app.use(express.json({ limit: '4mb' }), attachUser, requireSession, enforceAccess);
mountLookRoutes(app, { wrap: (fn) => async (req, res, next) => { try { await fn(req, res, next); } catch (e) { res.status(e.status || 500).json({ error: e.message }); } } });
let server, base;
const person = (role) => { const u = createUser({ email: `${randomBytes(4).toString('hex')}@example.test`, role, password: randomBytes(9).toString('hex') }); return { ...u, cookie: `isl_session=${createSession(u.id)}` }; };
const boss = person('admin'), other = person('user');
const call = (method, url, { as, body } = {}) => fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(as ? { cookie: as.cookie } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
const put = async (body, as = boss) => { const r = await call('PUT', '/api/look', { as, body }); return [r.status, await r.json()]; };
const picture = (type, bytes) => `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
const SVG = '<?xml version="1.0"?><!-- made by hand --><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';

before(async () => { server = app.listen(0, '127.0.0.1'); server.keepAliveTimeout = 0; await new Promise((r) => { server.once('listening', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(() => { server.close(); server.closeAllConnections(); });

test('it starts as ISL, everybody reads it and only who administers changes it', async () => {
  const first = await call('GET', '/api/look');
  assert.deepEqual([first.status, await first.json()], [200, { name: null, color: null, logo: null, plate: false, place: null }], 'also before signing in');
  assert.equal((await call('GET', '/api/look/logo')).status, 404);
  assert.equal((await put({ name: 'Mine' }, null))[0], 401);
  assert.equal((await put({ name: 'Mine' }, other))[0], 403);
  assert.deepEqual(await put({ name: '  Acme\r\nBcc: x@example.test\u202e ', color: '#1A73E8' }), [200, { name: 'Acme Bcc: x@example.test', color: '#1a73e8', logo: null, plate: false, place: null }]);
  assert.deepEqual((await put({ name: 'Acme' }))[1].color, '#1a73e8', 'what is not named stays');
});

test('a logo is a picture, and is served as one', async () => {
  const svg = (await put({ logo: picture('image/svg+xml', SVG), plate: true }))[1];
  assert.match(svg.logo, /^\/api\/look\/logo\?v=[0-9a-f]{12}$/);
  const got = await call('GET', svg.logo);
  assert.deepEqual([got.status, got.headers.get('content-type')], [200, 'image/svg+xml']);
  assert.match(got.headers.get('content-security-policy'), /default-src 'none'.*sandbox/, 'opened by itself it runs nothing');
  assert.equal(await got.text(), SVG);
  const png = (await put({ logo: picture('image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]) }))[1];
  assert.notEqual(png.logo, svg.logo, 'another picture has another address');
  for (const [logo, why] of [
    [picture('text/html', '<svg>'), /PNG, JPEG, WebP or SVG/], [picture('constructor', 'x'), /PNG, JPEG, WebP or SVG/], ['https://example.test/logo.png', /PNG, JPEG, WebP or SVG/], [7, /PNG, JPEG, WebP or SVG/],
    [picture('image/png', '<svg></svg>'), /not the picture it says/], [picture('image/svg+xml', '<html><svg></svg></html>'), /not the picture it says/],
    [picture('image/svg+xml', '<!---->'.repeat(40_000)), /not the picture it says/], [picture('image/svg+xml', '<!-- never closed <svg>'), /not the picture it says/],
    [picture('image/jpeg', Buffer.alloc(310 * 1024, 0xff)), /too heavy/],
  ]) { const [status, said] = await put({ logo }); assert.equal(status, 400); assert.match(said.error, why); }
  for (const color of ['red', '#12', '#12345g', '#fff;}', 7]) assert.equal((await put({ color }))[0], 400);
  assert.equal((await put({ name: 'x'.repeat(41) }))[0], 400);
  assert.deepEqual(await put({ logo: null }), [200, { name: 'Acme', color: '#1a73e8', logo: null, plate: false, place: null }]);
});

test('its name is on what leaves the pages', () => {
  assert.equal(nameOfHere(), 'Acme');
  assert.match(startSecondFactor(other.id).address, /^otpauth:\/\/totp\/Acme:.*issuer=Acme$/);
  const from = (name) => /^From: (.*)\r$/m.exec(compose({ from: 'isl@example.test', name, to: ['a@example.test'], subject: 's', text: 't' }))[1];
  assert.equal(from(undefined), 'ISL <isl@example.test>');
  assert.equal(from('Acme, "Inc."'), '"Acme, \\"Inc.\\"" <isl@example.test>');
  assert.equal(from('Società'), `=?UTF-8?B?${Buffer.from('Società').toString('base64')}?= <isl@example.test>`);
  assert.deepEqual(setCompanyLook({ name: null, color: null }, { by: boss.email }), { name: null, color: null, logo: null, plate: false, place: null });
  assert.equal(nameOfHere(), 'ISL');
});

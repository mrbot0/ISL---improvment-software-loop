import { tempDir } from './tempDir.js';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_PROJECT_ID } from '../src/config.js';
import { openProjectDb } from '../src/db.js';
import { notify } from '../src/db_iteration.js';
import { addDevice, changeDevice, devicesFor, encrypt, pushFor, pushNotice, pushServices, removeDevice, tryDevice, wirePush } from '../src/connect/push.js';
import { setInsideHosts } from '../src/core/outbound.js';
import { pdb, setUserPrefs } from '../src/platform/platformDb.js';
import { createUser, destroyUserSessions, updateUser } from '../src/platform/users.js';

/** The service of a browser maker, played by a small server, and a browser that can read what is for it. */
openProjectDb(path.join(tempDir('push'), 'p.db'));
const b64 = (b) => Buffer.from(b).toString('base64url');
const un64 = (s) => Buffer.from(s, 'base64url');
const hkdf = (salt, key, info, n) => Buffer.from(crypto.hkdfSync('sha256', key, salt, info, n));
const got = [];
let answers = 201;
const service = http.createServer((req, res) => {
  const parts = [];
  req.on('data', (d) => parts.push(d)).on('end', () => { got.push({ url: req.url, headers: req.headers, body: Buffer.concat(parts) }); res.writeHead(typeof answers === 'function' ? answers() : answers).end(); });
});
await new Promise((r) => { service.keepAliveTimeout = 0; service.listen(0, '127.0.0.1', r); });
const at = `127.0.0.1:${service.address().port}`;
setInsideHosts([at]);
const theirs = pushServices.accepts;
pushServices.accepts = (url) => url.host === at || theirs(url);
after(() => service.close());
beforeEach(() => { got.length = 0; answers = 201; });

function browser(name, extra = {}) {
  const ec = crypto.createECDH('prime256v1');
  ec.generateKeys();
  const auth = crypto.randomBytes(16);
  const read = (body) => {
    const [salt, from] = [body.subarray(0, 16), body.subarray(21, 21 + body[20])];
    const secret = hkdf(auth, ec.computeSecret(from), Buffer.concat([Buffer.from('WebPush: info\0'), ec.getPublicKey(), from]), 32);
    const d = crypto.createDecipheriv('aes-128-gcm', hkdf(salt, secret, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, secret, 'Content-Encoding: nonce\0', 12));
    const rest = body.subarray(21 + body[20]);
    d.setAuthTag(rest.subarray(-16));
    const text = Buffer.concat([d.update(rest.subarray(0, -16)), d.final()]);
    assert.equal(text.at(-1), 2, 'the mark that this is the last piece');
    return JSON.parse(text.subarray(0, -1));
  };
  return { read, ask: { endpoint: `http://${at}/${name}`, keys: { p256dh: b64(ec.getPublicKey()), auth: b64(auth) }, name, ...extra } };
}
const ada = createUser({ email: 'ada@test.local', password: 'a long enough one' });
const bob = createUser({ email: 'bob@test.local', password: 'a long enough one' });

test('a host opened for the webhooks is not a place where a device can be', () => {
  pushServices.accepts = theirs;
  try { assert.throws(() => addDevice(ada, browser('inside').ask), /not the address of a service/); } finally { pushServices.accepts = (url) => url.host === at || theirs(url); }
  for (const [address, ok] of [['https://fcm.googleapis.com/fcm/send/x', true], ['http://fcm.googleapis.com/x', false], ['https://fcm.googleapis.com:8443/x', false], ['https://fcm.googleapis.com.example.test/x', false]]) assert.equal(theirs(new URL(address)), ok, address);
});

test('the message is written as the standard says', () => {
  // The example of RFC 8291, Appendix A.
  const body = encrypt('When I grow up, I want to be a watermelon', { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, { own: un64('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'), salt: un64('DGv6ra1nlYgDCS1FRnbzlw') });
  assert.equal(b64(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('a warning reaches the browser, signed, and nobody in the middle can read it', async () => {
  const phone = browser('phone');
  const device = addDevice(ada, phone.ask);
  setUserPrefs(ada.id, { locale: 'it' });
  assert.equal(wirePush(), true);
  notify({ kind: 'system', severity: 'warn', title: 'The budget is about to end', link: 'iteration:12' });
  notify({ kind: 'system', severity: 'info', title: 'Something small' });
  for (let i = 0; i < 250 && !pushFor(ada).devices[0].lastAnswer; i++) await new Promise((r) => { setTimeout(r, 20); });
  assert.equal(got.length, 1, 'only what is worth a phone that rings');
  const [{ headers, body }] = got;
  assert.ok(!body.includes('budget'));
  const said = phone.read(body);
  assert.deepEqual([said.link, said.tag], ['/#/iterations/12', `${ACTIVE_PROJECT_ID}: The budget is about to end`]);
  assert.notEqual(said.title, 'The budget is about to end', 'in the language of the person');
  assert.equal(headers['content-encoding'], 'aes128gcm');
  assert.equal(headers.urgency, 'high');
  assert.match(headers.topic, /^[\w-]{32}$/);
  // The signature is the one of the key the browser was given.
  const [, claim, sign, k] = /^vapid t=([\w-]+\.[\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(headers.authorization);
  assert.equal(k, pushFor(ada).key);
  const point = un64(k);
  const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: b64(point.subarray(1, 33)), y: b64(point.subarray(33)) } });
  assert.ok(crypto.verify('sha256', Buffer.from(claim), { key, dsaEncoding: 'ieee-p1363' }, un64(sign)));
  const { aud, exp, sub } = JSON.parse(un64(claim.split('.')[1]));
  assert.equal(aud, `http://${at}`);
  assert.ok(exp * 1000 > Date.now() && exp * 1000 < Date.now() + 86_400_000);
  assert.ok(!sub.includes('test.local'), 'the address of the person is not told');
  assert.equal(pushFor(ada).devices[0].lastAnswer, 'sent');
  const kept = pdb.prepare('SELECT * FROM push_devices WHERE id = ?').get(device.id);
  assert.ok(!JSON.stringify(kept).includes('/phone'), 'the address is sealed in the database');
  removeDevice(ada, device.id);
});

test('each person is told what they asked for, when they want it, and only of a project they can see', () => {
  const d = addDevice(ada, browser('desk', { timeZone: 'Asia/Tokyo' }).ask);
  const night = new Date('2026-01-15T15:00:00Z'); // midnight in Tokyo
  const names = (n, o) => devicesFor(n, o).map((x) => x.name);
  const warn = { kind: 'security', severity: 'warn' };
  assert.deepEqual(names(warn, { now: night }), ['desk']);
  setUserPrefs(ada.id, { quiet: { kinds: [], from: '23:00', to: '07:00' } });
  assert.deepEqual(names(warn, { now: night }), []);
  assert.deepEqual(names(warn, { now: new Date('2026-01-15T03:00:00Z') }), ['desk']);
  setUserPrefs(ada.id, { quiet: { kinds: ['security'], from: null, to: null } });
  assert.deepEqual(names(warn), []);
  assert.deepEqual(names({ kind: 'system', severity: 'info' }), []);
  changeDevice(ada, d.id, { everything: true });
  assert.deepEqual(names({ kind: 'system', severity: 'info' }), ['desk']);
  updateUser(ada.id, { status: 'disabled' });
  assert.equal(pushFor(ada).devices.length, 0, 'who is suspended is not told any more');
  updateUser(ada.id, { status: 'active' });
});

test('an address that is not of a service is refused, a device belongs to one person, and signing out everywhere forgets it', async () => {
  const mine = browser('mine');
  for (const endpoint of ['https://example.com/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.example.com/x', 'https://fcm.googleapis.com:8443/x', 'http://127.0.0.1:1/x']) {
    assert.throws(() => addDevice(ada, { ...mine.ask, endpoint }), { status: 400 }, endpoint);
  }
  assert.throws(() => addDevice(ada, { ...mine.ask, keys: { p256dh: b64(Buffer.alloc(65, 4)), auth: mine.ask.keys.auth } }), /keys/);
  assert.ok(addDevice(ada, { ...mine.ask, endpoint: 'https://fcm.googleapis.com/fcm/send/abc' }).id);
  const { id } = addDevice(ada, mine.ask);
  assert.throws(() => removeDevice(bob, id), { status: 404 });
  await assert.rejects(tryDevice(bob, id), { status: 404 });
  addDevice(bob, mine.ask); // the same browser, with another person at it
  assert.deepEqual([pushFor(ada).devices.length, pushFor(bob).devices.length], [1, 1]);
  destroyUserSessions(ada.id);
  destroyUserSessions(bob.id);
  assert.equal(devicesFor({ kind: 'system', severity: 'error' }).length, 0);
});

test('a browser that said no is forgotten, and a service that is busy is asked again', async () => {
  const one = browser('one');
  addDevice(bob, one.ask);
  const codes = [503, 429, 201];
  answers = () => codes.shift();
  await pushNotice({ kind: 'system', severity: 'error', title: 'Broken' }, { wait: [5, 5] });
  for (let i = 0; i < 100 && got.length < 3; i++) await new Promise((r) => { setTimeout(r, 20); });
  await new Promise((r) => { setTimeout(r, 50); });
  assert.equal(got.length, 3);
  assert.equal(pushFor(bob).devices[0].lastAnswer, 'sent');
  answers = 410;
  assert.match(await tryDevice(bob, pushFor(bob).devices[0].id), /does not want/);
  assert.equal(pushFor(bob).devices.length, 0);
});

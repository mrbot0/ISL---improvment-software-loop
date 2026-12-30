import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { tempDir } from './tempDir.js';
import { builtFiles, smallAnswers } from '../src/platform/compression.js';
import { slowRequests, timeRequests } from '../src/platform/slowRequests.js';

let server, base;
const dist = tempDir('dist');
const code = `console.log(${JSON.stringify('x'.repeat(5000))});`;

before(async () => {
  fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dist, 'assets/index-abc.js'), code);
  fs.writeFileSync(path.join(dist, 'index.html'), '<p>first page</p>');
  fs.writeFileSync(path.join(dist, 'secret.js'), code);
  const app = express();
  app.use(timeRequests);
  app.use(smallAnswers);
  app.get('/api/list/:id', (req, res) => { setTimeout(() => res.json({ list: 'y'.repeat(4000) }), Number(req.query.wait) || 0); });
  app.get('/api/auth/me', (_req, res) => res.json({ list: 'y'.repeat(4000) }));
  app.get('/api/small', (_req, res) => res.json({ ok: true }));
  app.use(builtFiles(dist));
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  server = http.createServer(app);
  await new Promise((r) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', r); });
  base = server.address().port;
});
after(() => { server.closeAllConnections(); server.close(); });

/** As it travels: `fetch` would open the package by itself. */
const get = (url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  http.request({ port: base, host: '127.0.0.1', path: url, headers, method }, (res) => {
    const parts = [];
    res.on('data', (d) => parts.push(d)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
  }).on('error', reject).end();
});
const far = { 'x-forwarded-for': '10.0.0.7' };

test('the files of the dashboard travel compressed, and are kept', async () => {
  const br = await get('/assets/index-abc.js', { 'accept-encoding': 'gzip, br' });
  assert.equal(br.headers['content-encoding'], 'br');
  assert.match(br.headers['cache-control'], /immutable/);
  assert.match(br.headers['content-type'], /javascript/);
  assert.equal(br.headers.vary, 'Accept-Encoding');
  assert.equal(zlib.brotliDecompressSync(br.body).toString(), code);
  assert.ok(br.body.length < 200);

  const gz = await get('/assets/index-abc.js', { 'accept-encoding': 'gzip' });
  assert.equal(zlib.gunzipSync(gz.body).toString(), code);
  const plain = await get('/assets/index-abc.js');
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.body.toString(), code);
  const head = await get('/assets/index-abc.js', { 'accept-encoding': 'gzip' }, 'HEAD');
  assert.deepEqual([head.body.length, head.headers['content-length']], [0, String(gz.body.length)]);
});

test('a file of an older build is not the first page of the dashboard', async () => {
  assert.equal((await get('/assets/index-old.js')).status, 404);
  assert.match((await get('/runs')).body.toString(), /first page/);
  for (const p of ['/assets/..%2fsecret.js', '/assets/%2e%2e/secret.js']) assert.ok(!(await get(p, { 'accept-encoding': 'br' })).headers['content-encoding'], p);
});

test('an answer is compressed for who is on another machine only, and never at the sign-in', async () => {
  const all = { 'accept-encoding': 'gzip, br' };
  const away = await get('/api/list/1', { ...all, ...far });
  assert.equal(away.headers['content-encoding'], 'gzip');
  assert.equal(JSON.parse(zlib.gunzipSync(away.body)).list.length, 4000);
  for (const [url, headers] of [['/api/list/1', all], ['/api/list/1', far], ['/api/auth/me', { ...all, ...far }], ['/api/small', { ...all, ...far }]]) {
    const r = await get(url, headers);
    assert.equal(r.headers['content-encoding'], undefined, url);
    assert.ok(JSON.parse(r.body));
  }
});

test('what takes long is counted by address, without what was asked', async () => {
  await Promise.all([get('/api/list/7?wait=1050&q=private'), get('/api/list/8?wait=1100')]);
  await new Promise((r) => { setTimeout(r, 20); });
  const { routes, slow, answered } = slowRequests();
  assert.deepEqual(routes.map((r) => [r.method, r.route, r.times]), [['GET', '/api/list/:id', 2]]);
  assert.equal(slow, 2);
  assert.ok(answered > 2 && routes[0].slowestMs >= 1050);
  assert.ok(!JSON.stringify(slowRequests()).includes('private'));
});

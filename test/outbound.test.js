import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { get, kindOfAddress, mayCall, post, setInsideHosts } from '../src/core/outbound.js';
import { addWebhook, dispatchWebhook, listWebhooks } from '../src/connect/webhooks.js';
import { pageText } from '../src/core/pageText.js';
import { readPage } from '../src/iteration/websearch.js';
import { db, openProjectDb } from '../src/db.js';
import { tempDir } from './tempDir.js';

openProjectDb(path.join(tempDir('outbound'), 'project.db'));

/** ISL calls addresses that people and web pages give it. It must not become a way into the network it runs in. */
const serve = async (answer) => {
  const seen = [];
  const server = http.createServer((req, res) => { let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => { seen.push({ url: req.url, headers: req.headers, body }); answer(req, res); }); });
  await new Promise((r) => { server.keepAliveTimeout = 0; server.listen(0, '127.0.0.1', r); });
  return { seen, host: `127.0.0.1:${server.address().port}`, close: () => server.close() };
};

test('what is inside is recognised however it is written', () => {
  const inside = ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', '::', 'fc00::1', 'fe80::1', '::ffff:10.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', '2002:7f00:1::', '224.0.0.1', '255.255.255.255', '169.254.169.254', '::ffff:169.254.169.254'];
  for (const a of inside) assert.notEqual(kindOfAddress(a), 'public', a);
  for (const a of ['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700::1111', '::ffff:8.8.8.8']) assert.equal(kindOfAddress(a), 'public', a);
  for (const a of ['169.254.169.254', '::ffff:169.254.169.254', '100.100.100.200', 'fd00:ec2::254']) assert.equal(kindOfAddress(a), 'never', a);
});

test('an address inside is refused, also with another spelling of the number', async () => {
  for (const url of ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://localhost/']) {
    await assert.rejects(mayCall(url), { status: 400 }, url);
    await assert.rejects(post(url), /inside this network/, url);
    await assert.rejects(get(url), /inside this network/, url);
  }
  for (const url of ['file:///etc/passwd', 'ftp://example.test/', 'not an address']) await assert.rejects(mayCall(url), { status: 400 }, url);
});

test('an administrator opens one host, and never the one where a cloud keeps its keys', async (t) => {
  const s = await serve((_req, res) => res.end('ok'));
  t.after(() => { s.close(); setInsideHosts([]); });
  await assert.rejects(post(`http://${s.host}/`));
  setInsideHosts([s.host.toUpperCase(), '169.254.169.254']);
  assert.equal((await post(`http://${s.host}/`, { body: 'x' })).status, 200);
  assert.equal(s.seen.length, 1);
  await assert.rejects(post(`http://127.0.0.1:1/`), /inside this network/, 'another port is another service');
  await assert.rejects(post('http://169.254.169.254/latest/meta-data/'), /inside this network/);
  assert.throws(() => setInsideHosts(['http://x/']), { status: 400 });
});

test('a redirect does not lead inside, and a page that is too long is cut', async (t) => {
  const inner = await serve((_req, res) => res.end('the inner secret'));
  const outer = await serve((req, res) => {
    if (req.url === '/away') { res.writeHead(302, { location: `http://${inner.host}/` }); res.end(); } else if (req.url === '/loop') { res.writeHead(302, { location: '/loop' }); res.end(); } else { res.setHeader('content-type', 'text/html'); res.end(`<body>${'word '.repeat(5000)}</body>`); }
  });
  t.after(() => { inner.close(); outer.close(); setInsideHosts([]); });
  setInsideHosts([outer.host]);
  await assert.rejects(get(`http://${outer.host}/`), /inside this network/, 'a host is named to be told something: nobody reads its pages');
  const listed = { listed: true };
  await assert.rejects(get(`http://${outer.host}/away`, listed), /inside this network/);
  assert.equal(inner.seen.length, 0);
  await assert.rejects(get(`http://${outer.host}/loop`, listed), /redirects/);
  assert.equal((await get(`http://${outer.host}/`, { ...listed, maxBytes: 100 })).text.length, 100);
  assert.equal(await readPage(`http://${outer.host}/`), '');
  assert.equal(pageText('<html><head><title>x</title></head><body><script>1 < 2</script><p>word &amp;  word</p></body>'), 'word & word');
});

test('a webhook is signed, and its address and key are not readable in the database', async (t) => {
  const s = await serve((_req, res) => { res.statusCode = 204; res.end(); });
  t.after(() => { s.close(); setInsideHosts([]); });
  await assert.rejects(addWebhook({ url: `http://${s.host}/hook/very-secret` }), { status: 400 });
  setInsideHosts([s.host]);
  await addWebhook({ url: `http://${s.host}/hook/very-secret`, events: ['promotion'], secret: 'a signing key' });
  const row = db.prepare('SELECT * FROM webhooks').get();
  assert.doesNotMatch(JSON.stringify(row), /very-secret|a signing key/);
  assert.match(listWebhooks()[0].url, /very-secret$/);
  await dispatchWebhook('promotion', { sha: 'abc' });
  const { createHmac } = await import('node:crypto');
  const { headers, body } = s.seen[0];
  assert.ok(Object.values(headers).some((h) => String(h).includes(createHmac('sha256', 'a signing key').update(body).digest('hex'))));
  assert.match(String(listWebhooks()[0].lastStatus), /204/);
  setInsideHosts([]);
  await dispatchWebhook('promotion', { sha: 'abc' });
  assert.equal(s.seen.length, 1, 'taken off the list, it is not called any more');
});

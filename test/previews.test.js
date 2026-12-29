import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { tempDir } from './tempDir.js';

await import('../src/db_iteration.js');
const { closeProjectDb, initCoreSchema, openProjectDb } = await import('../src/db.js');
const config = await import('../src/config.js');
const { setIsolationRequired } = await import('../src/sandbox/container.js');
const { outsideAddress } = await import('../src/workbench/previewDoor.js');
const P = await import('../src/workbench/previews.js');
const { openToNetwork } = await import('../src/workbench/startServer.js');

const SERVER = `const http = require('node:http'); const crypto = require('node:crypto');
const s = http.createServer((req, res) => {
  if (req.url === '/api/stop') { res.end('bye'); setTimeout(() => process.exit(3), 50); return; }
  if (req.url === '/api/seen') { res.writeHead(200, { 'content-type': 'application/json', 'set-cookie': ['a=1; Domain=localhost; Path=/', 'b=2;\tDOMAIN =localhost; Secure', 'isl_session=mine; Path=/', 'isl-preview=mine'], 'strict-transport-security': 'max-age=9' }); res.end(JSON.stringify(req.headers)); return; }
  if (req.url === '/made-here') { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<p>by the server</p>'); return; }
  if (req.url === '/api/where') { res.end(s.address().address); return; }
  if (req.url === '/orders') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('[]'); return; }
  res.writeHead(req.url === '/health' ? 200 : 404).end();
});
s.on('upgrade', (req, socket) => { socket.write('HTTP/1.1 101 Switching Protocols\\r\\nupgrade: x\\r\\nset-cookie: c=3; domain=localhost; Path=/\\r\\nconnection: upgrade\\r\\n\\r\\n'); socket.on('data', (b) => socket.write('back ' + b)); });
s.listen(process.env.PORT, '0.0.0.0');
`;
let dir, repo, whole, broken, nothing, wantsData;
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd: repo, encoding: 'utf8' }).trim();
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true }); fs.writeFileSync(path.join(repo, rel), text); };
const commit = (title) => { git('add', '-A'); git('commit', '-qm', title); return git('rev-parse', 'HEAD'); };
const by = 'ann@example.test';
before(() => {
  dir = tempDir('previews');
  repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  write('README.md', 'x'); nothing = commit('nothing to start');
  write('server/package.json', '{ "name": "s", "main": "index.js" }'); write('server/index.js', SERVER);
  write('public/index.html', '<!doctype html><title>shop</title><script src="/app.js"></script>'); write('public/app.js', 'let shop = 1;');
  whole = commit('the shop');
  write('server/index.js', 'console.error("no database here"); process.exit(1);'); broken = commit('the server is gone');
  write('server/index.js', `if (!process.env.SKIP_DB_CONNECT) { console.error('no address for the database'); process.exit(1); }\n${SERVER}`); wantsData = commit('the server wants its data');
  openProjectDb(path.join(dir, 'p.db')); initCoreSchema();
  config.setActiveProjectConfig({ ...config.resolveProjectConfig({ id: 'one', codePath: repo, baseBranch: 'main' }), worktreeDir: path.join(dir, 'worktrees') });
});
after(async () => { await P.closePreviews(); closeProjectDb(); });
const ready = async (id) => { for (let i = 0; i < 300; i++) { const p = P.previewsNow().previews.find((x) => x.id === id); if (p?.state !== 'starting') return p; await new Promise((r) => { setTimeout(r, 100); }); } throw new Error('it never started'); };
/** As a browser would, which finds `*.localhost` on this computer by itself. */
const get = (url, headers = {}, raw = null) => new Promise((ok, no) => {
  const u = new URL(url);
  const req = http.request({ host: '127.0.0.1', port: u.port, path: raw ?? u.pathname + u.search, headers: { host: u.host, ...headers }, agent: false }, (r) => { let text = ''; r.on('data', (b) => { text += b; }); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, text })); });
  req.on('error', no); req.end();
});
const PAGE = { accept: 'text/html,*/*' };

test('a commit runs with its interface and its server, behind a link', async () => {
  const p = await ready((await P.openPreview({ commit: whole, by })).id);
  assert.deepEqual([p.state, p.parts, p.title, p.note], ['open', ['interface', 'server'], 'the shop', null], p.why);
  assert.equal((await P.openPreview({ commit: whole, by })).id, p.id, 'the same one, asked again');
  const link = new URL(p.url), at = (rest) => `${link.origin}${rest}`;
  assert.match(link.host, new RegExp(`^${p.id}\\.localhost:\\d+$`));

  assert.equal((await get(at('/'))).status, 403, 'the address alone is not enough');
  assert.equal((await get(`${at('/')}?isl-key=wrong`)).status, 403);
  assert.equal((await get(p.url.replace(p.id, 'p000000000000'))).status, 404);
  const first = await get(`${at('/some/page')}?a=1&isl-key=${link.searchParams.get('isl-key')}`);
  assert.deepEqual([first.status, first.headers.location], [302, '/some/page?a=1'], 'the key does not stay in the address');
  assert.equal((await get(at('/'), {}, `/.//elsewhere.example/?isl-key=${link.searchParams.get('isl-key')}`)).headers.location, '/elsewhere.example/');
  const cookie = first.headers['set-cookie'][0].split(';')[0];
  const as = { cookie: `mine=1; ${cookie}; isl_session=secret` };

  assert.match((await get(at('/'), as)).text, /<title>shop/);
  assert.equal((await get(at('/app.js'), as)).text, 'let shop = 1;');
  assert.match((await get(at('/a/place/of/the/page'), { ...as, ...PAGE })).text, /<title>shop/, 'the server does not know it, the interface does');
  assert.match((await get(at('/orders'), { ...as, ...PAGE })).text, /<title>shop/, 'data is not a page');
  assert.equal((await get(at('/orders'), as)).text, '[]');
  assert.match((await get(at('/made-here'), { ...as, ...PAGE })).text, /by the server/);

  const seen = await get(at('/api/seen'), as);
  const got = JSON.parse(seen.text);
  assert.deepEqual([got.cookie, got.host], ['mine=1', link.host], 'what is of ISL stays with ISL');
  assert.deepEqual(seen.headers['set-cookie'], ['a=1; Path=/', 'b=2; Secure']);
  assert.equal((await get(at('/api/where'), as)).text, '127.0.0.1', 'its code asks for the whole network');
  assert.match(String(seen.headers['content-security-policy']), /connect-src 'self'/);
  assert.equal(seen.headers['strict-transport-security'], undefined);

  const talk = (c) => new Promise((ok, no) => {
    const s = net.connect(Number(link.port), '127.0.0.1', () => s.write(`GET /live HTTP/1.1\r\nhost: ${link.host}\r\nconnection: Upgrade\r\nupgrade: x\r\ncookie: ${c}\r\n\r\n`));
    let text = ''; s.on('data', (b) => { text += b; if (/101/.test(text) && !/back/.test(text)) s.write('hello'); if (/back hello|403/.test(text)) { s.destroy(); ok(text); } }); s.on('error', no);
  });
  const opened = await talk(cookie);
  assert.match(opened, /back hello/);
  assert.match(opened, /set-cookie: c=3; Path=\/\r\n/);
  assert.match(await talk('none=1'), /403 Forbidden/);

  await get(at('/api/stop'), as);
  for (let i = 0; i < 50 && P.previewsNow().previews[0].state === 'open'; i++) await new Promise((r) => { setTimeout(r, 100); });
  const gone = P.previewsNow().previews[0];
  assert.deepEqual([gone.state, gone.url], ['failed', null]);
  assert.match(gone.why, /stopped by itself \(code 3\)/);
});

test('pages in the main folder do not take the project out with them', async () => {
  git('checkout', '-q', '--orphan', 'plain');
  git('rm', '-rqf', '.');
  for (const [rel, text] of Object.entries({ 'index.html': '<title>site</title>', 'style.css': 'a{}', 'notes.md': 'private', 'data.json': '{}', '.env.example': 'KEY=', 'tools/package.json': '{"name":"t"}', 'tools/make.js': 'secret()' })) write(rel, text);
  const p = await ready((await P.openPreview({ commit: commit('a site'), by })).id);
  const { origin } = new URL(p.url), cookie = (await get(p.url)).headers['set-cookie'][0].split(';')[0];
  const status = async (rel) => (await get(`${origin}${rel}`, { cookie })).status;
  assert.deepEqual(await Promise.all(['/', '/style.css', '/notes.md', '/data.json', '/.env.example', '/tools/make.js', '/x/..%2ftools/make.js', '/tools%5cmake.js', '/x%5c..%5ctools%5cmake.js', '/TOOLS/make.js', '/.ENV.example'].map(status)), [200, 200, ...Array(9).fill(404)]);
  await P.closePreview(p.id, { by });
  write('package.json', '{"name":"s","main":"server.js","scripts":{"start":"node server.js"}}'); write('server.js', 'process.exit(1); // private');
  const down = await ready((await P.openPreview({ commit: commit('its server is gone'), by })).id);
  assert.deepEqual([down.state, down.url], ['failed', null], 'without its server nobody says which files may be seen');
  assert.match(down.why, /exited on boot/);
  git('checkout', '-q', 'main');
});

test('what does not start says why, and an interface opens without its server', async () => {
  const p = await ready((await P.openPreview({ commit: broken, by })).id);
  assert.deepEqual([p.state, p.parts], ['open', ['interface']]);
  assert.match(p.note, /exited on boot/);
  assert.match(p.output, /no database here/);
  const poor = await ready((await P.openPreview({ commit: wantsData, by })).id);
  assert.deepEqual(poor.parts, ['interface', 'server']);
  assert.match(poor.note, /only the way the tests start it/);
  await P.closePreview(poor.id, { by });
  const none = await ready((await P.openPreview({ commit: nothing, by })).id);
  assert.match(none.why, /nothing here that ISL knows how to start/);
  await assert.rejects(P.openPreview({ commit: 'f'.repeat(40), by }), /not in the project/);
  await assert.rejects(P.openPreview({ commit: '--help', by }), /not in the project/);
  setIsolationRequired(true);
  try { await assert.rejects(P.openPreview({ commit: whole, by }), /only allows isolated runs/); } finally { setIsolationRequired(false); }
});

test('it goes when nobody uses it, and leaves nothing behind', async () => {
  const p = await ready((await P.openPreview({ commit: whole, by })).id);
  const { port } = new URL(p.url);
  await P.sweep(Date.now() + 29 * 60_000);
  assert.ok(P.previewsNow().previews.some((x) => x.id === p.id));
  await P.sweep(Date.now() + 31 * 60_000);
  assert.deepEqual(P.previewsNow().previews, []);
  await assert.rejects(get(`http://x.localhost:${port}/`), /ECONNREFUSED/, 'the door is closed too');
  assert.equal(git('worktree', 'list').split('\n').length, 1);
  await assert.rejects(P.closePreview(p.id, { by }), /closed already/);
  const soon = await P.openPreview({ commit: whole, by });
  await P.closePreview(soon.id, { by });
  assert.deepEqual(P.previewsNow().previews, [], 'closed before it was ready');
  await P.closePreviews(); // it waits for those that are putting things away
  assert.equal(git('worktree', 'list').split('\n').length, 1);
});

test('a server that others can reach too is noticed', async () => {
  const s = net.createServer().listen(0, '127.0.0.1');
  await new Promise((r) => { s.once('listening', r); });
  assert.deepEqual([await openToNetwork(s.address().port, ['127.0.0.1']), await openToNetwork(s.address().port, []), await openToNetwork(s.address().port)], [true, false, false]);
  s.close();
});

test('the name of the company has a place for the name of the preview', () => {
  assert.deepEqual(outsideAddress('https://*.preview.example.com/'), { scheme: 'https', name: 'preview.example.com' });
  assert.deepEqual(outsideAddress('http://*.lan.example:8080'), { scheme: 'http', name: 'lan.example:8080' });
  for (const wrong of ['https://preview.example.com', 'javascript://*.x', 'https://*.x/../y']) assert.equal(outsideAddress(wrong), null, wrong);
});

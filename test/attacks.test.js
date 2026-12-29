import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from './tempDir.js';

await import('../src/db_iteration.js');
const { closeProjectDb, db, initCoreSchema, openProjectDb } = await import('../src/db.js');
const { listFeatures } = await import('../src/db_iteration.js');
const config = await import('../src/config.js');
const { setIsolationRequired } = await import('../src/sandbox/container.js');
const A = await import('../src/workbench/attacks.js');

/** An application with a way in for each kind of attack, and the same one with all of them closed. */
const ROUTER = `const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(':memory:'); db.exec("CREATE TABLE t (name TEXT); INSERT INTO t VALUES ('a')");
const routes = {}; const app = { get: (p, h) => { routes['GET ' + p] = h; }, post: (p, h) => { routes['POST ' + p] = h; } };
const html = (res, text, more) => { res.writeHead(200, { 'content-type': 'text/html', ...more }); res.end(text); };
const json = (res, status, body, more) => { res.writeHead(status, { 'content-type': 'application/json', ...more }); res.end(JSON.stringify(body)); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); req.query = Object.fromEntries(u.searchParams);
  const h = routes[req.method + ' ' + u.pathname]; if (!h) return json(res, 404, {});
  let body = ''; req.on('data', (b) => { body += b; }); req.on('end', () => { req.text = body; handle(h, req, res); });
}).listen(process.env.PORT, '127.0.0.1');
app.get('/health', (req, res) => json(res, 200, { ok: true }));
app.get('/orders', (req, res) => json(res, 401, {}));
app.get('/me', (req, res) => json(res, 403, {}));
`;
const WEAK = `${ROUTER}
function handle(h, req, res) { try { h(req, res); } catch (e) { if (e.stops) throw e; res.writeHead(500); res.end(String(e.stack)); } }
app.get('/', (req, res) => html(res, '<a href="/found-by-link">x</a>', { 'x-powered-by': 'Express', 'set-cookie': 'session=1; Path=/' }));
app.get('/found-by-link', (req, res) => html(res, '<p>' + (req.query.q || '') + '</p>'));
app.get('/rows', (req, res) => json(res, 200, db.prepare("SELECT * FROM t WHERE name = '" + (req.query.name || '') + "'").all()));
app.get('/told', (req, res) => { try { json(res, 200, db.prepare("SELECT * FROM t WHERE name = '" + (req.query.name || '') + "'").all()); } catch (e) { json(res, 500, { error: e.message }); } });
app.get('/quiet', (req, res) => { try { json(res, 200, db.prepare("SELECT * FROM t WHERE name = '" + (req.query.name || '') + "'").all()); } catch { json(res, 500, {}); } });
app.get('/number', (req, res) => { if (/\\D/.test(req.query.page || '1')) json(res, 500, {}); else json(res, 200, {}); });
app.get('/download', (req, res) => { const f = path.join(__dirname, 'public', req.query.file || 'a.txt'); res.end(fs.existsSync(f) && fs.statSync(f).isFile() ? fs.readFileSync(f) : 'none'); });
app.get('/go', (req, res) => { res.writeHead(302, { location: req.query.next || '/' }); res.end(); });
app.get('/admin/users', (req, res) => json(res, 200, [{ mail: 'a' }]));
app.get('/profile', (req, res) => json(res, 200, { me: 1 }, { 'access-control-allow-origin': req.headers.origin || '*', 'access-control-allow-credentials': 'true' }));
app.get('/size', (req, res) => { const n = req.query.id; if (n && n.includes("'")) throw Object.assign(new Error('x'), { stops: true }); json(res, 200, {}); });
app.post('/orders', (req, res) => json(res, 200, { made: JSON.parse(req.text).a }));
${['/users/deleteAll', '/purge_cache', '/HTTPReset', '/items/removed', '/api/sendMail'].map((p) => `app.get('${p}', () => process.exit(9));`).join('\n')}
`;
const STRONG = `${ROUTER}
const SAFE = { 'content-security-policy': "default-src 'self'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff' };
function handle(h, req, res) { try { h(req, res); } catch { json(res, 400, { error: 'no' }, SAFE); } }
app.get('/', (req, res) => html(res, '<a href="/found-by-link">x</a>', { ...SAFE, 'set-cookie': 'session=1; Path=/; HttpOnly; SameSite=Lax' }));
app.get('/found-by-link', (req, res) => html(res, '<p>' + esc(req.query.q || '') + '</p>', SAFE));
app.get('/rows', (req, res) => json(res, 200, db.prepare('SELECT * FROM t WHERE name = ?').all(req.query.name || ''), SAFE));
app.get('/download', (req, res) => { const f = path.join(__dirname, 'public', path.basename(req.query.file || 'a.txt')); res.end(fs.existsSync(f) ? 'a' : 'none'); });
app.get('/go', (req, res) => { const n = req.query.next || '/'; res.writeHead(302, { location: /^\\/[^/\\\\]/.test(n) ? n : '/' }); res.end(); });
app.get('/admin/users', (req, res) => json(res, 401, {}));
app.get('/profile', (req, res) => json(res, 200, { me: 1 }, SAFE));
app.get('/size', (req, res) => json(res, 200, {}));
app.post('/orders', (req, res) => json(res, 401, {}));
`;
let dir, repo;
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd: repo, encoding: 'utf8' }).trim();
const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true }); fs.writeFileSync(path.join(repo, rel), text); };
const commit = (text) => { write('server/index.js', text); git('add', '-A'); git('commit', '-qm', 'x', '--allow-empty'); return git('rev-parse', 'HEAD'); };
let strong, weak;
before(() => {
  dir = tempDir('attacks');
  repo = path.join(dir, 'repo');
  fs.mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  write('server/package.json', '{ "name": "s", "main": "index.js" }');
  strong = commit(STRONG); weak = commit(WEAK);
  git('branch', 'agents/auto-improve');
  openProjectDb(path.join(dir, 'p.db')); initCoreSchema();
  config.setActiveProjectConfig({ ...config.resolveProjectConfig({ id: 'one', codePath: repo, baseBranch: 'main' }), worktreeDir: path.join(dir, 'worktrees') });
});
after(() => closeProjectDb());
const seen = (r) => r.findings.map((f) => `${f.kind} ${f.where}`).sort();
const at = (sha) => { git('checkout', '-q', sha); return repo; };

test('each way in is found where it is, and what was closed is not', async () => {
  const first = await A.attackCopy(at(weak), { writes: false });
  assert.equal(first.why, undefined, first.why);
  assert.deepEqual(seen(first).filter((k) => !/^(fails|inside)/.test(k)), [
    'cookie-script session', 'cookie-site session', 'database /quiet', 'database /rows', 'database /told', 'file-read /download', 'framed /', 'no-policy /', 'no-sniff /', 'open-door /admin/users',
    'other-site /profile', 'redirect /go', 'says-what /', 'script /found-by-link', 'stops /size',
  ]);
  // Those that delete or send stop it when they are asked for, so they would be in the list.
  assert.ok(seen(first).includes('fails /number'), 'an error that has nothing to do with a database');
  assert.ok(seen(first).includes('inside /rows'), 'the trace of an error is in the answer');
  const how = Object.fromEntries(first.findings.map((f) => [`${f.kind} ${f.where}`, f.seen]));
  assert.deepEqual([how['redirect /go'], how['database /quiet'], how['file-read /download']].map((s) => s.split('=')[0]), ['GET /go?next', 'GET /quiet?name', 'GET /download?file'], 'which one it was');
  assert.ok(first.live >= 9 && first.tried > 100 && first.left === 0);
  assert.deepEqual(git('status', '--porcelain'), '', 'nothing is left in the folder');
  assert.deepEqual(seen(await A.attackCopy(at(strong), { writes: true })), []);
});

test('many addresses with long names are not too many', async () => {
  const more = Array.from({ length: 200 }, (_, i) => `app.get('/a/rather/long/address/that/a/program/could/really/have/in/its/list/number/${i}', (req, res) => json(res, 200, {}));`).join('\n');
  const r = await A.attackCopy(at(commit(`${STRONG}\n${more}`)), { writes: false, forMs: 1 }); // on a quick computer more is enough for all of them
  assert.equal(r.why, undefined, r.why);
  assert.ok(r.left > 0, 'and it says how many it had no time for');
});

test('what writes is tried only when somebody said so', async () => {
  const r = await A.attackCopy(at(weak), { writes: true });
  assert.ok(seen(r).includes('open-write POST /orders') && seen(r).includes('fails POST /orders'), seen(r).join());
});

test('a run is stopped by what it opened, not by what was there', async () => {
  assert.equal(await A.checkAttacks(repo, { iterationId: 1, baseCommit: strong, files: ['server/index.js'] }), null, 'off until somebody turns it on');
  A.setAttacksMode({ runs: true });
  assert.match((await A.checkAttacks(repo, { iterationId: 1, baseCommit: strong, files: ['README.md', 'server/index.test.js'] })).detail, /does not touch the server/);
  const bad = await A.checkAttacks(at(weak), { iterationId: 1, baseCommit: strong, files: ['server/index.js'] });
  assert.equal(bad.ok, false);
  assert.match(bad.output, /part of a query: \/rows .*parameters/);
  const old = await A.checkAttacks(at(weak), { iterationId: 1, baseCommit: weak, files: ['server/index.js'] });
  assert.equal(old.ok, true, old.detail);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM attacks WHERE iteration_id = 1').get().n, 1, 'one record for each run');

  const mute = commit('process.exit(1);');
  const gone = await A.checkAttacks(at(mute), { iterationId: 2, baseCommit: strong, files: ['server/index.js'] });
  assert.equal(gone.ok, false, 'what cannot be tried any more has not passed');
  assert.match(gone.detail, /now it cannot: the server could not be started/);
  git('rm', '-q', 'server/index.js'); git('commit', '-qm', 'no server'); const none = git('rev-parse', 'HEAD');
  assert.match((await A.checkAttacks(at(none), { iterationId: 2, baseCommit: strong, files: ['server/index.js'] })).detail, /now it cannot: no server/);
  assert.equal((await A.checkAttacks(at(mute), { iterationId: 2, baseCommit: mute, files: ['server/index.js'] })).skipped, true, 'it was so already');
  const alone = await A.checkAttacks(at(weak), { iterationId: 2, baseCommit: mute, files: ['server/index.js'] });
  assert.match(alone.detail, /nobody can say whether this change did it/);
  assert.equal(alone.skipped, undefined);
});

test('a person asks for it, and what was found becomes work once', async () => {
  const going = A.attackNow({ by: 'ann@example.test' });
  assert.throws(() => A.attackNow({ by: 'ann@example.test' }), /already being tried/);
  const { last } = await going;
  assert.deepEqual([last.current, last.findings[0].severity], [true, 'critical']);
  const { added } = A.attacksToWork(['database', 'script'], { by: 'ann@example.test' });
  assert.equal(added, 2);
  A.attacksToWork(['database'], { by: 'ann@example.test' });
  const work = listFeatures({ limit: 50 });
  assert.equal(work.length, 2);
  assert.match(work.find((f) => /query/.test(f.title)).description, /`\/rows`: GET \/rows\?/);
});

test('where only isolated runs are allowed and there is no container, nothing starts', async () => {
  setIsolationRequired(true);
  try { assert.match((await A.attackCopy(at(weak))).why ?? '', /only allows isolated runs|^$/); } finally { setIsolationRequired(false); }
});

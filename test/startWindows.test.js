import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

/**
 * The double click on Windows. The script is the real one, in a folder that has only what it looks for: nothing to
 * install, nothing to build, and a supervisor that says it was started instead of starting ISL.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const windows = { skip: process.platform !== 'win32' && 'only on Windows' };

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl start '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  for (const d of ['node_modules', 'dashboard/node_modules', 'dashboard/dist', 'dashboard/src', 'src']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, 'dashboard/dist/index.html'), '');
  for (const [file, says] of [['supervisor.mjs', 'supervisor'], ['src/server.js', 'server alone']]) {
    fs.writeFileSync(path.join(dir, file), `import('node:fs').then((fs) => { fs.writeFileSync('started.txt', '${says} ' + process.env.PORT); process.exit(3); });`);
  }
  fs.copyFileSync(path.join(ROOT, 'start-dashboard.ps1'), path.join(dir, 'start-dashboard.ps1'));
  return dir;
}

async function start(dir, port) {
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(dir, 'start-dashboard.ps1'), '-NoOpen', '-Port', String(port)], { windowsHide: true });
  let said = '';
  for (const out of [child.stdout, child.stderr]) out.on('data', (d) => { said += d; });
  const code = await new Promise((r) => { child.once('close', r); });
  const file = path.join(dir, 'started.txt');
  return { code, said, started: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null };
}

async function listening(t, answer) {
  const s = http.createServer(answer);
  await new Promise((r) => { s.keepAliveTimeout = 0; s.listen(0, '127.0.0.1', r); });
  t.after(() => { s.closeAllConnections(); s.close(); });
  return s.address().port;
}

test('ISL is started by the supervisor, and how it ended is told to who clicked', windows, async (t) => {
  const free = http.createServer();
  await new Promise((r) => { free.keepAliveTimeout = 0; free.listen(0, '127.0.0.1', r); });
  const { port } = free.address();
  await new Promise((r) => { free.close(r); });
  const r = await start(folder(t), port);
  assert.equal(r.started, `supervisor ${port}`, r.said);
  assert.equal(r.code, 3);
});

test('a second click opens the ISL that is already on, and does not start another', windows, async (t) => {
  const port = await listening(t, (req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: req.url === '/api/health' })); });
  const r = await start(folder(t), port);
  assert.deepEqual([r.started, r.code], [null, 0], r.said);
});

test('a port another program is using is said, and not tried for ever', windows, async (t) => {
  const port = await listening(t, (_req, res) => { res.statusCode = 404; res.end('something else'); });
  const r = await start(folder(t), port);
  assert.deepEqual([r.started, r.code], [null, 1], r.said);
  assert.match(r.said, new RegExp(`${port}.*-Port`, 's'));
});

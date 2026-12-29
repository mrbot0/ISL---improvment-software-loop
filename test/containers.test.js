import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { freePort } from './helpers/realServer.js';

/**
 * THE IMAGE AND `compose.yaml`, as whoever installs ISL uses them: built, started with PostgreSQL, with a second machine beside.
 * It downloads what the image is made of, so it runs only when asked with `ISL_TEST_CONTAINERS=1`; GitHub does.
 */
const skip = process.env.ISL_TEST_CONTAINERS !== '1' && 'it builds an image: ISL_TEST_CONTAINERS=1';
const ROOT = path.resolve(import.meta.dirname, '..');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-containers-'));
const NAME = `isl-try-${randomBytes(3).toString('hex')}`;
const run = promisify(execFile);
const docker = async (...args) => { const { stdout, stderr } = await run('docker', args, { cwd: ROOT, maxBuffer: 64 << 20, env: { ...process.env, ISL_ENV_FILE: path.join(home, 'env') } }); return stdout + stderr; };
const compose = (...args) => docker('compose', '-p', NAME, '--env-file', path.join(home, 'env'), ...args);
const second = `${NAME}-second`;
after(async () => {
  if (!skip) {
    await docker('rm', '-f', '-v', second).catch(() => {});
    await compose('down', '-v', '-t', '5').catch(() => {});
  }
  try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* files of another person: the folder is temporary */ }
});
const ready = async (port, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
    if (await fetch(`http://127.0.0.1:${port}/api/ready`).then((r) => r.ok, () => false)) return true;
    await new Promise((r) => { setTimeout(r, 500); });
  }
  return false;
};

test('it is built, it starts, and the second machine goes on when the first one stops', { skip, timeout: 900_000 }, async () => {
  const shop = path.join(home, 'projects', 'shop');
  fs.mkdirSync(shop, { recursive: true });
  fs.writeFileSync(path.join(shop, 'index.js'), 'export const total = (a, b) => a + b;\n');
  const git = (...a) => execFileSync('git', ['-C', shop, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { stdio: 'pipe' });
  git('init', '-b', 'main'); git('add', '.'); git('commit', '-m', 'first');
  execFileSync('chmod', ['-R', 'a+rwX', path.join(home, 'projects')]); // whoever ISL is in the container is somebody else here
  const [port, port2] = [await freePort(), await freePort()];
  const word = () => randomBytes(16).toString('hex');
  const [key, password, databases] = [word(), word(), word()];
  fs.writeFileSync(path.join(home, 'env'), [`PORT=${port}`, `ISL_SECRET_KEY=${key}`, `ISL_DATABASE_KEY=${databases}`, `POSTGRES_PASSWORD=${password}`, 'ADMIN_EMAIL=admin@example.test', `ISL_PROJECTS=${path.join(home, 'projects')}`,
    'DEFAULT_PROJECT_PATH=/projects/shop', 'DEFAULT_PROJECT_NAME=Shop', 'ISL_MACHINE=first'].join('\n'));

  await compose('up', '-d', '--build', '--wait').catch(async (err) => { throw new Error(`${err.message.slice(-2000)}\n${await compose('logs', '--tail', '60', 'isl').catch(() => '')}`); });
  assert.ok(await ready(port, 90), await compose('logs', 'isl'));

  // What is in the image: the program, and nothing of whoever built it.
  const inside = (cmd) => compose('exec', '-T', 'isl', 'sh', '-c', cmd);
  assert.deepEqual((await inside('ls -A /isl')).trim().split(/\s+/).sort(), ['LICENSE', 'dashboard', 'editors', 'node_modules', 'package-lock.json', 'package.json', 'src', 'supervisor.mjs', 'tools']);
  assert.match(await inside('id -un; touch /isl/src/x 2>&1 || echo refused'), /^node\n[\s\S]*refused/, 'ISL cannot change itself');

  assert.doesNotMatch(await inside('head -c 15 /data/platform.db | tr -d "\\000"'), /SQLite format/, 'encrypted on the disk');

  const base = `http://127.0.0.1:${port}`;
  assert.match(await (await fetch(base)).text(), /<div id="root"/, 'the pages are there');
  const log = await compose('logs', 'isl');
  const code = /admin@example\.test\s+([A-Z0-9-]{10,})/.exec(log)?.[1];
  assert.ok(code, `the code for the first sign-in is in the log:\n${log}`);
  const admin = { email: 'admin@example.test', password: word() };
  const enter = async (at, body) => {
    const r = await fetch(`${at}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: at }, body: JSON.stringify(body) });
    assert.equal(r.status, 200, await r.clone().text());
    const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    return (where) => fetch(at + where, { headers: { cookie, origin: at } });
  };
  let ask = await enter(base, { ...admin, inviteCode: code });
  assert.match(await (await ask('/api/files/search?q=index')).text(), /index\.js/, 'the project outside is read');
  assert.equal((await ask('/api/editor/vscode.vsix')).status, 200, 'the extension is given out');

  await docker('run', '-d', '--name', second, '--network', `${NAME}_default`, '-p', `127.0.0.1:${port2}:7878`, '-v', `${path.join(home, 'projects')}:/projects`,
    '-e', `ISL_SECRET_KEY=${key}`, '-e', `ISL_DATABASE_KEY=${databases}`, '-e', `ISL_POSTGRES=postgres://isl:${password}@postgres/isl?sslmode=disable`, '-e', 'ISL_MACHINE=second', 'isl');
  let machines;
  for (let i = 0; i < 120 && !machines?.some((m) => m.name === 'second' && m.ready); i++) { await new Promise((r) => { setTimeout(r, 500); }); ({ machines } = await (await ask('/api/admin/machines')).json()); }
  assert.deepEqual(machines.map((m) => [m.name, m.atWork, m.ready]), [['first', true, false], ['second', false, true]]);

  // Asked to stop, it leaves by itself, before Docker stops it: the other one does not have to wait.
  const from = Date.now();
  await compose('stop', 'isl');
  const took = (Date.now() - from) / 1000;
  assert.ok(took < 40, `it took ${took} seconds to stop`);
  assert.match(await docker('inspect', '-f', '{{.State.ExitCode}}', `${NAME}-isl-1`), /^0\s/);
  assert.ok(await ready(port2, 30), await docker('logs', second));
  ask = await enter(`http://127.0.0.1:${port2}`, admin);
  assert.match(await (await ask('/api/files/search?q=index')).text(), /index\.js/);

  // The machine that falls: nobody asked it anything.
  await compose('start', 'isl');
  await docker('kill', second);
  assert.ok(await ready(port, 120), await compose('logs', 'isl'));
  await enter(base, admin);
});

import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { firstCode } from './firstSignIn.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
export const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

/** A small project with something its agents have done and nobody has released yet. */
export function smallProject(dir) {
  const project = path.join(dir, 'project');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.writeFileSync(path.join(project, 'package.json'), '{"name":"shop","scripts":{"test":"node --test"}}');
  fs.writeFileSync(path.join(project, 'README.md'), '# Shop\n');
  fs.writeFileSync(path.join(project, 'src/index.js'), 'export const add = (a, b) => a + b;\n');
  const git = (...args) => execFileSync('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { stdio: 'pipe' });
  git('init', '-b', 'main');
  git('add', '.');
  git('commit', '-m', 'first');
  git('checkout', '-q', '-b', 'agents/auto-improve');
  fs.writeFileSync(path.join(project, 'src/more.js'), 'export const sub = (a, b) => a - b;\n');
  git('add', '.');
  git('commit', '-m', 'second');
  git('checkout', '-q', 'main');
  return project;
}

/**
 * The real server, in a folder of its own, with its first administrator already in. `globalThis.fetch` may be
 * replaced by the tests, so the one of the start is used throughout.
 */
export async function realServer(dir, project, more = {}) {
  const http = globalThis.fetch;
  const data = path.join(dir, 'data');
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, ISL_DATA_DIR: data, PORT: String(port), DEFAULT_PROJECT_PATH: project, DEFAULT_PROJECT_NAME: 'Shop', ADMIN_EMAIL: 'admin@example.test', AUTOSTART_LOOP: 'false', ITERATION_AUTOSTART: 'false', ISL_HOST: '127.0.0.1', ...more };
  delete env.NODE_TEST_CONTEXT;
  const child = spawn(process.execPath, [path.join(ROOT, 'src/server.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  let asked = false;
  // One that stops by itself in the middle of a test must leave its last words: "connection refused" says nothing.
  child.once('exit', (code) => { if (!asked) console.error(`the server of the test stopped by itself (${code}):\n${output.slice(-2000)}`); });
  const stop = async () => {
    asked = true;
    if (child.exitCode !== null || child.signalCode !== null) return; // one that was stopped has a signal and no code
    const gone = new Promise((r) => { child.once('exit', r); });
    child.kill();
    await gone;
  };
  for (let i = 0; ; i++) {
    if (await http(`${base}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 450 || child.exitCode !== null) { await stop(); throw new Error(`the server did not start:\n${output.slice(-2000)}`); }
    await new Promise((r) => setTimeout(r, 200));
  }
  const admin = { email: 'admin@example.test', password: randomBytes(12).toString('hex') }; // chosen with the code the server wrote
  const signIn = async (as = admin) => {
    const login = await http(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(as) });
    if (login.status !== 200) throw new Error(`sign in: ${login.status}`);
    return login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  };
  const cookie = await signIn({ ...admin, inviteCode: firstCode(data) });
  return { base, port, data, admin, cookie, signIn, stop, http, said: () => output.slice(-4000) };
}

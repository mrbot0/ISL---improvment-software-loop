import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { API_SHAPES } from '../dashboard/src/test/shapes.js';

/**
 * The dashboard and the server agree on the answers.
 *
 * The tests of the dashboard work on invented answers. When an invented one has a field the server does not
 * send, the test is green and the page is blank: the first-run guide told people who had a project that they
 * had none, for as long as it existed. So this starts a real server on an empty project and compares.
 */
const ROOT = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-contract-'));
let child, api, base;

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

before(async () => {
  const project = path.join(dir, 'project');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.writeFileSync(path.join(project, 'package.json'), '{"name":"shop","scripts":{"test":"node --test"}}');
  fs.writeFileSync(path.join(project, 'README.md'), '# Shop\n');
  fs.writeFileSync(path.join(project, 'src/index.js'), 'export const add = (a, b) => a + b;\n');
  const git = (...args) => execFileSync('git', ['-C', project, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { stdio: 'pipe' });
  git('init', '-b', 'main');
  git('add', '.');
  git('commit', '-m', 'first');

  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, ISL_DATA_DIR: path.join(dir, 'data'), PORT: String(port), DEFAULT_PROJECT_PATH: project, DEFAULT_PROJECT_NAME: 'Shop', ADMIN_EMAIL: 'admin@example.test', AUTOSTART_LOOP: 'false', ITERATION_AUTOSTART: 'false' };
  delete env.NODE_TEST_CONTEXT;
  child = spawn(process.execPath, [path.join(ROOT, 'src/server.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });

  const http = globalThis.fetch;
  for (let i = 0; ; i++) {
    if (await http(`${base}/api/health`).then((r) => r.ok, () => false)) break;
    if (i > 150 || child.exitCode !== null) throw new Error(`the server did not start:\n${output.slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 200));
  }
  const login = await http(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ email: 'admin@example.test', password: randomBytes(12).toString('hex') }) });
  assert.equal(login.status, 200, 'the first login claims the account');
  const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  globalThis.location = { origin: base, href: `${base}/`, protocol: 'http:', host: `127.0.0.1:${port}` };
  globalThis.fetch = (url, options = {}) => http(new URL(url, base), { ...options, headers: { ...options.headers, cookie, origin: base } });
  ({ api } = await import(pathToFileURL(path.join(ROOT, 'dashboard/src/api.js')).href));
});

after(async () => {
  if (child && child.exitCode === null) { const gone = new Promise((r) => { child.once('exit', r); }); child.kill(); await gone; }
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows may still hold the database */ }
});

const kind = (v) => (Array.isArray(v) ? 'array' : typeof v);

/** Every field of `fake` that `real` has not got. An empty answer says nothing about what it would contain. */
function invented(fake, real, at, out) {
  if (fake == null || real == null) return out;
  if (kind(fake) !== kind(real)) out.push(`${at} is ${kind(fake)}, the server sends ${kind(real)}`);
  else if (Array.isArray(fake)) invented(fake[0], real[0], `${at}[0]`, out);
  else if (typeof fake === 'object') {
    if (at.includes('.') && !Object.keys(real).length) return out;
    for (const k of Object.keys(fake)) {
      if (!(k in real)) out.push(`${at}.${k}`);
      else invented(fake[k], real[k], `${at}.${k}`, out);
    }
  }
  return out;
}

test('every address the dashboard calls is one the server answers', () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const routes = new Set(fs.readdirSync(path.join(ROOT, 'src'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => path.join('src', f))
    .flatMap((f) => [...read(f).matchAll(/\b(?:app|router|r)\.(get|post|put|patch|delete)\(\s*'(\/api\/[^']+)'/g)].map((m) => `${m[1]} ${m[2].replace(/:\w+(\([^)]*\))?/g, ':x')}`)));
  const called = [...read('dashboard/src/api.js').matchAll(/\b(get|post|put|patch|del)\(\s*['`](\/api\/[^'`?]+)/g)].map((m) => `${m[1] === 'del' ? 'delete' : m[1]} ${m[2].replace(/\$\{[^}]*\}/g, ':x')}`);
  assert.ok(called.length > 120, `only ${called.length} calls were found`);
  assert.deepEqual([...new Set(called)].filter((c) => !routes.has(c)), []);
});

test('the answers the dashboard is tested with are the ones the server sends', async () => {
  // Need an id, or a file: they cannot be asked of an empty project.
  const NEED_ARGUMENT = ['iteration', 'refactorPlan'];
  // Depend on what is on the machine, or are there only when there is something to say.
  const OPTIONAL = [/^inbox\.items\[0\]\.(key|vars)$/, /^health\.ollama\.model$/, /\.by[A-Z]\w*\.\w+$/];
  const wrong = [];
  let compared = 0;
  await Promise.all(Object.entries(API_SHAPES).filter(([name]) => !NEED_ARGUMENT.includes(name)).map(async ([name, fake]) => {
    if (typeof api[name] !== 'function') { wrong.push(`api.${name} does not exist`); return; }
    const real = await api[name]().catch((e) => { wrong.push(`${name}: ${e.message}`); return null; });
    if (real !== null) compared++;
    wrong.push(...invented(fake, real, name, []));
  }));
  assert.deepEqual(wrong.filter((w) => !OPTIONAL.some((re) => re.test(w))), []);
  assert.ok(compared > 35, `only ${compared} answers were compared`);
});

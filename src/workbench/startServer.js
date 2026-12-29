import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { REPO_ROOT } from '../config.js';
import { projectRoots } from '../core/projectRoots.js';
import { projectEnv } from '../core/projectEnv.js';
import { discoverComposeFiles } from '../runtime/compose.js';
import { INSIDE_PORT } from './bootInside.js';

/**
 * HOW THE APPLICATION OF A PROJECT IS STARTED.
 *
 * What its own files say about it, and the start itself on this machine. Three ask for it: the check that a change did
 * not break it, the preview a person opens, and the trial attacks.
 */

/** A free port, asked of the OS rather than guessed. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Poll a URL until it answers or we run out of patience. */
async function waitForHttp(url, { timeoutMs = 30_000, intervalMs = 400 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = 'never attempted';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
      return { ok: true, status: res.status, body: (await res.text()).slice(0, 500) };
    } catch (err) {
      lastErr = err.message;
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  }
  return { ok: false, error: lastErr };
}

/** Folders whose name says "this is the server", tried before the others. */
const SERVER_NAMES = /^(backend|server|api|\.)$/;
/** The projects a server may be in, the likeliest first. Those of `services/` are checked one by one. */
const serverRoots = (root) => projectRoots(root)
  .filter((r) => !r.startsWith('services/'))
  .sort((a, b) => SERVER_NAMES.test(b) - SERVER_NAMES.test(a) || a.length - b.length);

/**
 * The Node server of a repository and the file that starts it.
 *
 * package.json is asked first: it is the only authoritative answer to "how does this thing start?".
 * Only a project that looks like a server is started — a library has an entry point too, and running it
 * proves nothing — and one that starts other processes (`npm run dev`, a bundler) is left alone.
 */
export function findServer(sandboxRoot) {
  for (const rel of serverRoots(sandboxRoot)) {
    const dir = path.join(sandboxRoot, rel);
    let pkg;
    try { pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { continue; }
    const start = pkg.scripts?.start || '';
    const named = /(?:^|\s)node\s+(?:-\S+\s+)*([\w./-]+\.[cm]?js)\b/.exec(start)?.[1];
    const serves = named || SERVER_NAMES.test(rel) && rel !== '.' || Object.keys(pkg.dependencies || {}).some((d) => /^(express|fastify|koa|@hapi\/hapi|@nestjs\/core|hono|restify)$/.test(d));
    if (!serves) continue;
    const entry = [named, pkg.main, 'server/index.js', 'src/server.js', 'src/index.js', 'server.js', 'index.js']
      .filter((p) => p && /\.[cm]?js$/.test(p)).map((p) => path.join(dir, p)).find((p) => fs.existsSync(p));
    if (entry) return { dir, entry };
  }
  return null;
}

/* ------------------------- what the project's own files say ------------------------- */

const readText = (...parts) => { try { return fs.readFileSync(path.join(...parts), 'utf8'); } catch { return ''; } };
const unquote = (v) => v.replace(/^(["'])(.*)\1$/, '$2');

/**
 * The value of a key inside one service of a compose file, as text. Not a YAML reader: it understands the
 * three ways people write `command:` (on the line, as a list, as a block) and that is all it is asked.
 */
function composeValue(lines, key) {
  const at = lines.findIndex((l) => new RegExp(`^\\s*${key}:`).test(l));
  if (at < 0) return null;
  const indent = lines[at].search(/\S/);
  const inline = lines[at].slice(lines[at].indexOf(':') + 1).trim();
  if (inline && !/^[>|][+-]?$/.test(inline)) return inline;
  const inside = [];
  for (const l of lines.slice(at + 1)) {
    if (l.search(/\S/) < indent || (l.search(/\S/) === indent && !l.trim().startsWith('- '))) break;
    inside.push(l.trim());
  }
  return inside.every((l) => l.startsWith('- ')) ? JSON.stringify(inside.map((l) => unquote(l.slice(2).trim()))) : inside.join(' ');
}

/** The services of every compose file, each with the folder it is built from. */
function composeServices(root) {
  const out = [];
  for (const { rel } of discoverComposeFiles(root)) {
    let service = null;
    let depth = 0;
    for (const line of readText(root, rel).split(/\r?\n/)) {
      if (!line.trim() || line.trim().startsWith('#')) continue;
      const indent = line.search(/\S/);
      if (!indent) { depth = /^services:/.test(line) ? -1 : 0; continue; }
      if (depth < 0) depth = indent;
      if (!depth) continue;
      if (indent === depth) out.push(service = { file: rel, lines: [] });
      else service?.lines.push(line);
    }
  }
  return out.map(({ file, lines }) => {
    const build = composeValue(lines, 'build');
    const context = build && unquote(/context:\s*([^\s,}]+)/.exec(build)?.[1] || build.split(/\s/)[0]);
    return {
      dir: context ? path.posix.normalize(path.posix.join(path.posix.dirname(file), context)).replace(/(.)\/$/, '$1') : null,
      command: composeValue(lines, 'command'),
      health: composeValue(lines, 'healthcheck') || '',
    };
  });
}

/** The last instruction of a kind in a Dockerfile: the only one Docker obeys. */
const instruction = (text, name) => [...text.replace(/\\\r?\n/g, ' ').matchAll(new RegExp(`^\\s*${name}\\s+(.+)$`, 'gim'))].at(-1)?.[1].trim() || '';

/** A command as separate words. Of `sh -c "prepare && serve"` only the last part, which is the server. */
function wordsOf(command) {
  let list;
  try { list = JSON.parse(command); } catch { list = [...command.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]); }
  if (!Array.isArray(list)) return [];
  if (/^(\/bin\/)?\w*sh$/.test(list[0]) && /^-\w*c$/.test(list[1])) return wordsOf(String(list[2] || ''));
  list = list.map(String).slice(Math.max(list.lastIndexOf('&&'), list.lastIndexOf(';')) + 1);
  while (list[0] === 'exec' || /^\w+=/.test(list[0] || '')) list.shift();
  return list;
}

/** Every command the project declares for this folder, the most deliberate first. */
function declaredCommands(root, dir) {
  const docker = readText(root, dir, 'Dockerfile');
  const cmd = wordsOf(instruction(docker, 'CMD'));
  return [
    wordsOf(/^web:\s*(.+)$/m.exec(readText(root, dir, 'Procfile'))?.[1] || ''),
    [...wordsOf(instruction(docker, 'ENTRYPOINT')), ...cmd],
    cmd,
    ...composeServices(root).filter((s) => s.dir === dir && s.command).map((s) => wordsOf(s.command)),
  ].filter((c) => c.length);
}

/** The health paths the project's own health checks ask, then the usual ones. */
export function healthPaths(root, dir) {
  const own = composeServices(root).filter((s) => s.dir === dir).map((s) => s.health);
  const text = [...own, instruction(readText(root, dir, 'Dockerfile'), 'HEALTHCHECK')].join('\n');
  const named = [...text.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::[^/\s"']+)?(\/[\w.~%/-]+)/g)].map((m) => m[1]);
  return [...new Set([...named, '/api/health', '/health', '/healthz'])];
}

const PYTHON_SERVERS = /^(uvicorn|hypercorn|daphne|gunicorn|flask|fastapi)$/;

/**
 * The arguments that make Python start this project's server on `port`, or null when its files do not say
 * how. The port has to be ours: the declared one may belong to the real application, running right now.
 */
export function pythonStart(root, dir, port) {
  const commands = declaredCommands(root, dir);
  if (fs.existsSync(path.join(root, dir, 'manage.py'))) commands.push(['python', 'manage.py', 'runserver']);
  for (const [program, ...rest] of commands) {
    const name = path.posix.basename(program);
    const direct = /^python[\d.]*$/.test(name);
    if (!direct && !PYTHON_SERVERS.test(name)) continue;
    let placed = false;
    const put = (text) => { placed = true; return text; };
    const args = rest.filter((a) => !/^--(reload|debug)$/.test(a)).map((a, i, all) => {
      // One process: the others would outlive the check, which can only stop the one it started.
      if (/^--workers=\d+$/.test(a)) return '--workers=1';
      if (/^\d{1,3}$/.test(a) && /^(--workers|-w)$/.test(all[i - 1])) return '1';
      if (/\$\{?PORT\b/.test(a)) a = put(a.replace(/\$\{PORT[^}]*\}|\$PORT\b/g, port));
      else if (/^\d{2,5}$/.test(a) && /^(--port|-p)$/.test(all[i - 1])) return put(String(port));
      else if (/^(--port=\d+|(-b|--bind=)?[\w.[\]*]*:\d+)$/.test(a)) a = put(a.replace(/\d+$/, port));
      return a.replace(/0\.0\.0\.0|\[::\]/, '127.0.0.1');
    });
    if (args.includes('runserver')) args.push(...(placed ? [] : [put(`127.0.0.1:${port}`)]), '--noreload');
    else if (!placed && name === 'gunicorn') placed = true; // it reads PORT by itself
    else if (!placed && !direct) args.push(put('--port'), String(port));
    else if (!placed) placed = args.some((a) => a.endsWith('.py') && /\bPORT\b/.test(readText(root, dir, a)));
    if (placed) return { args: direct ? args : ['-m', name, ...args] };
  }
  return null;
}

/** The Python of the project's own virtual environment, in the operator's checkout: a sandbox has none. */
function pythonOf(dir) {
  for (const base of new Set([dir, '.'])) {
    for (const env of ['.venv', 'venv', 'env']) {
      for (const exe of ['Scripts/python.exe', 'bin/python']) {
        const p = path.join(REPO_ROOT, base, env, exe);
        if (fs.existsSync(p)) return p;
      }
    }
  }
  return null;
}

/** What there is to start: the Node server, or the first Python one, those with an environment on this machine first. */
export function serverIn(root) {
  const node = findServer(root);
  if (node) return { language: 'javascript', dir: slashes(path.relative(root, node.dir)) || '.', args: [slashes(path.relative(node.dir, node.entry))], bin: process.execPath, known: true };
  const found = serverRoots(root).filter((dir) => pythonStart(root, dir, INSIDE_PORT)).map((dir) => ({ language: 'python', dir, args: pythonStart(root, dir, INSIDE_PORT).args, bin: pythonOf(dir) }));
  return found.find((s) => s.bin) || found[0] || null;
}
export const slashes = (p) => p.split(path.sep).join('/');

/** Wait for the server, then find the path that knows about its health. Any answer means it is up. */
async function askHealth(base, paths) {
  const first = { ...(await waitForHttp(base + paths[0], { timeoutMs: 25_000 })), path: paths[0] };
  if (!first.ok || first.status !== 404) return first;
  for (const p of paths.slice(1)) {
    const r = await waitForHttp(base + p, { timeoutMs: 2_500 });
    if (r.ok && r.status !== 404) return { ...r, path: p };
  }
  return first;
}

/** Boot must not depend on real infrastructure being up. */
export const BOOT_ENV = { NODE_ENV: 'test', SKIP_DB_CONNECT: 'true', PYTHONDONTWRITEBYTECODE: '1' };

const ONLY_HERE = slashes(fileURLToPath(new URL('./onlyHere.cjs', import.meta.url)));
/** What makes a server listen on this computer only: Node does it whatever the code says, the others when they ask. */
export const hereOnly = (language) => (language === 'python' ? { HOST: '127.0.0.1' } : { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require "${ONLY_HERE}"`.trim() });

const ofTheNetwork = () => Object.values(os.networkInterfaces()).flat().filter((a) => a && !a.internal && !a.scopeid).map((a) => a.address);
/** Does another computer reach it too? Asked of every address this one has on a network. */
export async function openToNetwork(port, addresses = ofTheNetwork()) {
  const answers = (host) => new Promise((done) => {
    const s = net.connect({ port, host, timeout: 700 });
    const end = (yes) => { s.destroy(); done(yes); };
    s.on('connect', () => end(true)); s.on('timeout', () => end(false)); s.on('error', () => end(false));
  });
  return (await Promise.all(addresses.map(answers))).includes(true);
}

const running = new Set();
process.on('exit', () => { for (const child of running) try { child.kill('SIGKILL'); } catch { /* gone */ } });

/**
 * Start it on this machine and wait until it answers. Whoever asks has to call `stop`: a process left behind holding a
 * port would poison every later run.
 * @returns {Promise<{skipped: true, detail: string} | {port: number, health: object, ms: number, output: () => string, gone: () => boolean, died: Promise<number>, stop: () => void}>}
 */
export async function startHere(root, server, { paths = healthPaths(root, server.dir), env = BOOT_ENV } = {}) {
  if (!server.bin) return { skipped: true, detail: `the server of ${server.dir === '.' ? 'this project' : server.dir} was not started: there is no virtual environment for it on this machine` };
  const port = await freePort();
  const child = spawn(server.bin, server.language === 'python' ? pythonStart(root, server.dir, port).args : server.args, {
    cwd: path.join(root, server.dir),
    env: projectEnv({ ...env, ...hereOnly(server.language), PORT: String(port) }),
    windowsHide: true,
  });
  running.add(child);
  let output = '', gone = false;
  for (const s of [child.stdout, child.stderr]) s.on('data', (b) => { output = (output + b).slice(-8000); });
  const startedAt = Date.now();
  const died = new Promise((resolve) => {
    const end = (code) => { gone = true; running.delete(child); resolve(code); };
    child.on('exit', (code) => end(code ?? -1));
    child.on('error', (e) => { output += `\n${e.message}`; end(-1); });
  });
  const stop = () => { if (!child.killed) child.kill('SIGKILL'); };
  // Whichever comes first: it answers, or it dies on boot.
  const health = await Promise.race([askHealth(`http://127.0.0.1:${port}`, paths), died.then((code) => ({ ok: false, crashed: true, exitCode: code }))]);
  return { port, health, ms: Date.now() - startedAt, output: () => output.slice(-2000), gone: () => gone, died, stop };
}

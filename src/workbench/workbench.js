import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BASE_BRANCH, REPO_ROOT } from '../config.js';
import { projectRoots } from '../core/projectRoots.js';
import { projectEnv } from '../core/projectEnv.js';
import { buildCommandFor, parseCheckAll, toolMissing, whyNotRun } from '../iteration/langRunners.js';
import { discoverComposeFiles } from '../runtime/compose.js';
import { createSandbox, git, removeWorktree, revParse, run } from '../sandbox/worktree.js';
import { languageOfSuite, runVerification } from '../sandbox/container.js';
import { INSIDE_PORT, bootInside } from './bootInside.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';

/**
 * The workbench.
 *
 * Tests tell you the units behave. They do not tell you the application still
 * STARTS. An agent can add a beautiful, fully-tested module and simultaneously
 * break the import graph, a generated client, or a route registration — every unit
 * test passes and the program dies on boot. That class of failure is the one that
 * actually costs you an afternoon, and nothing upstream of here catches it.
 *
 * So before an iteration is allowed to land, we boot the thing. In the sandbox, on
 * throwaway ports: start the server, wait for it to answer, ask for its health, build
 * the interface, compile what is compiled, and check that every service's entrypoint
 * parses. If the app doesn't come up, the iteration does not land, no matter how good
 * its diff looked. A project that has none of these is told so, and is not judged.
 */

const lg = log.for('workbench');

/** A free port, asked of the OS rather than guessed. */
function freePort() {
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
function healthPaths(root, dir) {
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
function serverIn(root) {
  const node = findServer(root);
  if (node) return { language: 'javascript', dir: slashes(path.relative(root, node.dir)) || '.', args: [slashes(path.relative(node.dir, node.entry))], bin: process.execPath, known: true };
  const found = serverRoots(root).filter((dir) => pythonStart(root, dir, INSIDE_PORT)).map((dir) => ({ language: 'python', dir, args: pythonStart(root, dir, INSIDE_PORT).args, bin: pythonOf(dir) }));
  return found.find((s) => s.bin) || found[0] || null;
}
const slashes = (p) => p.split(path.sep).join('/');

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
const BOOT_ENV = { NODE_ENV: 'test', SKIP_DB_CONNECT: 'true', PYTHONDONTWRITEBYTECODE: '1' };

/**
 * Boot the server and see whether it serves: in a container when there is one that can, otherwise on this machine,
 * unless the project only allows isolated runs.
 */
async function bootServer(sandboxRoot, { signal } = {}) {
  const server = serverIn(sandboxRoot);
  if (!server) return { ok: false, skipped: true, detail: 'no server that ISL knows how to start was found' };
  const paths = healthPaths(sandboxRoot, server.dir);
  const health = await bootInside(sandboxRoot, server, { paths, env: BOOT_ENV }, () => bootHere(sandboxRoot, server, paths));
  if (signal?.aborted) throw new Error('interrupted');
  if (health.refused) return { ok: false, skipped: true, detail: whyNotRun(health, 'the server') };
  if (health.skipped) return health;

  const verdict = (ok, detail) => ({ ok, detail, known: !!server.known, isolated: health.isolated, ...(ok ? { ms: health.ms, port: health.port } : { output: health.output }) });
  if (health.crashed) return verdict(false, `the server exited on boot (code ${health.exitCode})`);
  // It didn't crash, but it never answered either — hung on boot.
  if (!health.ok) return verdict(false, `the server started but never answered ${health.path} (${health.error})`);
  // Answering with a 5xx is still a boot failure in spirit.
  if (health.status >= 500) return verdict(false, `${health.path} returned ${health.status}`);
  return verdict(true, `the server started and answered ${health.path} (${health.status})`);
}

/** The same on this machine. Always kills the child: a leaked process holding a port would poison every later run. */
async function bootHere(sandboxRoot, server, paths) {
  if (!server.bin) return { ok: false, skipped: true, detail: `the server of ${server.dir === '.' ? 'this project' : server.dir} was not started: there is no virtual environment for it on this machine` };
  const port = await freePort();
  const child = spawn(server.bin, server.language === 'python' ? pythonStart(sandboxRoot, server.dir, port).args : server.args, {
    cwd: path.join(sandboxRoot, server.dir),
    env: projectEnv({ ...BOOT_ENV, PORT: String(port) }),
  });

  let output = '';
  const cap = (b) => {
    if (output.length < 8000) output += b.toString();
  };
  child.stdout.on('data', cap);
  child.stderr.on('data', cap);

  const startedAt = Date.now();
  const died = new Promise((resolve) => {
    child.on('exit', (code) => resolve(code));
    child.on('error', (e) => {
      output += `\n${e.message}`;
      resolve(-1);
    });
  });

  try {
    // Whichever comes first: it answers, or it dies on boot.
    const health = await Promise.race([
      askHealth(`http://127.0.0.1:${port}`, paths),
      died.then((code) => ({ ok: false, crashed: true, exitCode: code })),
    ]);
    return { ...health, port, ms: Date.now() - startedAt, output: output.slice(-2000) };
  } finally {
    if (!child.killed) child.kill('SIGKILL');
  }
}

/** Whether the same check passes on the code of another commit. */
async function passesAt(commit, check, opts) {
  let dir;
  try {
    dir = await createSandbox([], commit);
    return (await check(dir, opts)).ok;
  } catch {
    if (opts.signal?.aborted) throw new Error('interrupted');
    return true; // could not compare: the failure stands
  } finally {
    if (dir) await removeWorktree(dir);
  }
}

/**
 * Run a check, and do not judge the change on something that already failed without it: an app that does
 * not start from the commit the change was built on either (it wants a real database, or a port of its
 * own) says nothing about the change. Same rule the test grader follows.
 *
 * When the caller has no such commit, a Node server is judged as it is. For the rest ISL cannot tell a
 * broken project from a machine that lacks something, so the base branch is asked.
 */
async function judged(check, sandboxRoot, { signal, baseCommit, failed }) {
  const c = await check(sandboxRoot, { signal });
  if (c.ok || c.skipped) return c;
  const before = baseCommit || (c.known ? null : revParse(BASE_BRANCH));
  if (!before || (await passesAt(before, check, { signal }))) return c;
  return { ...c, skipped: true, preExisting: true, detail: `${c.detail}. ${failed} from the commit before this change either, so the change is not judged on it` };
}

/** The adapters that say "does it compile?" with a plain yes or no, whatever the project's settings are. */
const COMPILERS = new Set(['go', 'cargo', 'maven', 'gradle', 'dotnet', 'swift']);

/** Every project in a compiled language must still compile, with the command its manifest calls for. */
async function compileProjects(sandboxRoot) {
  const done = [];
  const missing = new Set();
  let refused = null;
  for (const dir of projectRoots(sandboxRoot)) {
    const cmd = buildCommandFor(sandboxRoot, dir);
    if (!cmd || !COMPILERS.has(cmd.id)) continue;
    // The parent's command already covers a module inside it. A Go module is always on its own.
    if (cmd.id !== 'go' && done.some((d) => d.id === cmd.id && (d.dir === '.' || dir.startsWith(`${d.dir}/`)))) continue;
    const r = await runVerification({ worktree: sandboxRoot, projectDir: dir, command: cmd.bin, args: cmd.args, language: languageOfSuite(cmd.id) }, run);
    if (r.refused) { refused ??= whyNotRun(r, cmd.id); continue; }
    if (toolMissing(r)) { missing.add(cmd.id); continue; }
    if (cmd.id === 'gradle' && /Task '[^']+' not found/.test(r.output)) continue; // no Java in it
    const name = dir === '.' ? 'the project' : dir;
    if (r.exitCode !== 0) return { ok: false, detail: `${name} does not compile (${cmd.id})`, output: r.output.slice(-2000) };
    done.push({ dir, id: cmd.id, name });
  }
  if (done.length) return { ok: true, detail: `compiled: ${done.map((d) => `${d.name} (${d.id})`).join(', ')}` };
  return { ok: true, skipped: true, detail: refused || missing.size ? refused || `not compiled: ${[...missing].join(', ')} not installed on this machine` : 'nothing here that has to be compiled' };
}

/** Does the interface still build? A broken import only shows up here. */
async function buildFrontend(sandboxRoot) {
  const apps = projectRoots(sandboxRoot).filter((d) => fs.existsSync(path.join(sandboxRoot, d, 'node_modules', 'vite', 'bin', 'vite.js')) && fs.existsSync(path.join(sandboxRoot, d, 'index.html')));
  if (!apps.length) return { ok: true, skipped: true, detail: 'no interface that ISL knows how to build' };
  for (const app of apps) {
    const dir = path.join(sandboxRoot, app);
    const r = await runVerification({ worktree: sandboxRoot, projectDir: app, command: process.execPath, args: [path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'error'], language: 'javascript', timeoutMs: 240_000 }, run);
    if (r.refused) return { ok: true, skipped: true, detail: whyNotRun(r, 'the build of the interface') };
    if (r.exitCode !== 0) return { ok: false, detail: `the build of ${app} fails`, output: r.output.slice(-2000) };
  }
  return { ok: true, detail: `${apps.join(', ')} build${apps.length === 1 ? 's' : ''}` };
}

/** Where a service of `services/` usually starts, in the languages with a checker for a single file. */
const ENTRIES = [
  'src/index.js', 'src/server.js', 'index.js', 'server.js', 'src/index.ts', 'src/server.ts', 'src/main.ts', 'index.ts', 'server.ts',
  'main.py', 'app.py', 'app/main.py', 'src/main.py', 'manage.py', 'index.php', 'public/index.php', 'app.rb', 'main.rb',
];

/** Every service must at least be *loadable*: its entrypoint has to parse. Compiled ones are compiled instead. */
async function checkServices(sandboxRoot) {
  const root = path.join(sandboxRoot, 'services');
  if (!fs.existsSync(root)) return { ok: true, skipped: true, detail: 'no services/' };

  const services = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name);

  const broken = [];
  let checked = 0;
  for (const name of services) {
    const entry = ENTRIES.map((p) => `services/${name}/${p}`).find((p) => fs.existsSync(path.join(sandboxRoot, p)));
    if (!entry) continue; // a library, or a language with no such check
    const r = await parseCheckAll(sandboxRoot, [entry]);
    if (r.skipped.length) continue; // its checker is not installed here
    checked++;
    if (r.issues.length) broken.push({ name, why: r.issues[0].slice(0, 160) });
  }

  if (!checked) return { ok: true, skipped: true, detail: 'no service with an entrypoint that can be checked' };
  return broken.length
    ? { ok: false, detail: `${broken.length}/${checked} service(s) fail to load: ${broken.map((b) => b.name).join(', ')}`, output: broken.map((b) => b.why).join('\n'), broken }
    : { ok: true, detail: `all ${checked} service entrypoint(s) load` };
}

/** The files and folders git does not know and does not ignore, or null when git cannot say. */
function untracked(dir) {
  try { return git(['ls-files', '--others', '--exclude-standard', '--directory', '-z'], dir).split('\0').filter(Boolean); } catch { return null; }
}

/**
 * Run the whole workbench against a sandbox.
 *
 * Score is what the engine folds into the iteration total: a hard 0 if the app
 * does not boot, because "it doesn't start" is not a matter of degree. Nothing to
 * start is no score at all: a full mark for a check that proved nothing used to
 * lift the total of every run of a library.
 *
 * @returns {{score, ok, checked, summary, checks}}
 */
export async function verifyLocalExecution({ sandboxRoot, iterationId, signal, baseCommit = null } = {}) {
  emit('workbench.started', { iterationId });
  lg.info(`booting the app in the sandbox…`, { runId: iterationId });

  const checks = {};
  const record = (name, c) => {
    const { known, ...shown } = c;
    checks[name] = shown;
    emit('workbench.check', { iterationId, name, ...shown });
  };
  const loose = untracked(sandboxRoot);
  try {
    record('backend', await judged(bootServer, sandboxRoot, { signal, baseCommit, failed: 'It does not start' }));
    record('services', await checkServices(sandboxRoot));
    record('frontend', await buildFrontend(sandboxRoot));
    record('build', await judged(compileProjects, sandboxRoot, { signal, baseCommit, failed: 'It does not compile' }));
  } finally {
    // What the checks wrote is not part of the change, and the next stage of this copy would commit it.
    for (const f of (loose && untracked(sandboxRoot)) || []) {
      if (!loose.includes(f)) try { fs.rmSync(path.join(sandboxRoot, f), { recursive: true, force: true }); } catch { /* still held by the program just stopped */ }
    }
  }

  // Weighting reflects blast radius: a server that won't boot is total; a service that won't load is
  // severe; an interface that won't build is serious but contained. A project is judged only on what it has.
  const weights = { backend: 55, services: 25, frontend: 20, build: 25 };
  let score = 0;
  let possible = 0;
  const failures = [];
  for (const [name, w] of Object.entries(weights)) {
    const c = checks[name];
    if (c.skipped) continue; // Don't punish an iteration for a surface that isn't there.
    possible += w;
    if (c.ok) score += w;
    else failures.push(`${name}: ${c.detail}`);
  }
  const normalised = possible ? Math.round((score / possible) * 100) : null;
  const ok = failures.length === 0;

  const summary = !possible
    ? 'There is nothing to start here that ISL knows how to start or build, so this check proved nothing.'
    : ok
    ? `The app runs locally — ${Object.entries(checks)
        .filter(([, c]) => c.ok && !c.skipped)
        .map(([n]) => n)
        .join(', ')} all healthy.`
    : `The app does NOT run locally — ${failures.join(' · ')}`;

  emit('workbench.finished', { iterationId, score: normalised, ok, checked: possible > 0, summary, bootMs: checks.backend?.ok && !checks.backend.skipped ? checks.backend.ms ?? null : null });
  lg[ok ? 'info' : 'error'](summary, { runId: iterationId });

  return { score: normalised, ok, checked: possible > 0, summary, checks, failures };
}

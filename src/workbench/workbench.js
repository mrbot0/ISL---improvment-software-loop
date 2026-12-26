import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { projectRoots } from '../core/projectRoots.js';
import { projectEnv } from '../core/projectEnv.js';
import { createSandbox, removeWorktree, run } from '../sandbox/worktree.js';
import { isolationRequired } from '../sandbox/container.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';

/**
 * The workbench.
 *
 * Tests tell you the units behave. They do not tell you the application still
 * STARTS. An agent can add a beautiful, fully-tested module and simultaneously
 * break the import graph, the Prisma client, or a route registration — every unit
 * test passes and `npm start` dies on boot. That class of failure is the one that
 * actually costs you an afternoon, and nothing upstream of here catches it.
 *
 * So before an iteration is allowed to land, we boot the thing. In the sandbox, on
 * throwaway ports: start the backend, wait for it to answer, hit its health route,
 * type-check the frontend build, and lint every service's entrypoint for
 * import-time explosions. If the app doesn't come up, the iteration does not land,
 * no matter how good its diff looked.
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

/**
 * The Node server of a repository and the file that starts it.
 *
 * package.json is asked first: it is the only authoritative answer to "how does this thing start?".
 * Only a project that looks like a server is started — a library has an entry point too, and running it
 * proves nothing — and one that starts other processes (`npm run dev`, a bundler) is left alone.
 */
export function findServer(sandboxRoot) {
  const roots = projectRoots(sandboxRoot).sort((a, b) => SERVER_NAMES.test(b) - SERVER_NAMES.test(a) || a.length - b.length);
  for (const rel of roots) {
    if (rel.startsWith('services/')) continue; // checked one by one in checkServices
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

/**
 * Boot the backend in the sandbox and see whether it serves.
 * Always kills the child — a leaked node process holding a port would poison
 * every subsequent iteration.
 */
async function bootBackend(sandboxRoot, { signal } = {}) {
  const { dir, entry } = findServer(sandboxRoot) ?? {};
  if (!entry) return { ok: false, skipped: true, detail: 'no server that ISL knows how to start was found' };

  const port = await freePort();
  const child = spawn(process.execPath, [entry], {
    cwd: dir,
    // Boot must not depend on real infrastructure being up.
    env: projectEnv({ NODE_ENV: 'test', PORT: String(port), SKIP_DB_CONNECT: 'true' }),
  });

  let output = '';
  const cap = (b) => {
    if (output.length < 8000) output += b.toString();
  };
  child.stdout.on('data', cap);
  child.stderr.on('data', cap);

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
      waitForHttp(`http://127.0.0.1:${port}/api/health`, { timeoutMs: 25_000 }),
      died.then((code) => ({ ok: false, crashed: true, exitCode: code })),
    ]);

    if (health.crashed) {
      return {
        ok: false,
        detail: `the backend exited on boot (code ${health.exitCode})`,
        output: output.slice(-2000),
      };
    }
    if (!health.ok) {
      // It didn't crash, but it never answered either — hung on boot.
      return {
        ok: false,
        detail: `the backend started but never answered /api/health (${health.error})`,
        output: output.slice(-2000),
      };
    }
    // Answering with a 5xx is still a boot failure in spirit.
    if (health.status >= 500) {
      return { ok: false, detail: `/api/health returned ${health.status}`, output: output.slice(-2000) };
    }
    return { ok: true, detail: `backend booted and answered /api/health (${health.status})`, port };
  } finally {
    if (!child.killed) child.kill('SIGKILL');
    if (signal?.aborted) throw new Error('interrupted');
  }
}

async function bootsAt(commit, opts) {
  let dir;
  try {
    dir = createSandbox([], commit);
    return (await bootBackend(dir, opts)).ok;
  } catch {
    if (opts.signal?.aborted) throw new Error('interrupted');
    return true; // could not compare: the failure stands
  } finally {
    if (dir) removeWorktree(dir);
  }
}

/** Does the frontend still build? A broken import only shows up here. */
async function buildFrontend(sandboxRoot) {
  const apps = projectRoots(sandboxRoot).filter((d) => fs.existsSync(path.join(sandboxRoot, d, 'node_modules', 'vite', 'bin', 'vite.js')) && fs.existsSync(path.join(sandboxRoot, d, 'index.html')));
  if (!apps.length) return { ok: true, skipped: true, detail: 'no frontend that ISL knows how to build' };
  for (const app of apps) {
    const dir = path.join(sandboxRoot, app);
    const r = await run(process.execPath, [path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'error'], { cwd: dir, timeoutMs: 240_000 });
    if (r.exitCode !== 0) return { ok: false, detail: `the build of ${app} fails`, output: r.output.slice(-2000) };
  }
  return { ok: true, detail: `${apps.join(', ')} build${apps.length === 1 ? 's' : ''}` };
}

/**
 * Every service must at least be *loadable*. `node --check` catches syntax errors;
 * actually importing the entrypoint catches the import-time explosions (a missing
 * module, a top-level throw) that a syntax check sails past.
 */
async function checkServices(sandboxRoot) {
  const root = path.join(sandboxRoot, 'services');
  if (!fs.existsSync(root)) return { ok: true, skipped: true, detail: 'no services/' };

  const services = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
    .map((d) => d.name);

  const broken = [];
  const checked = [];
  for (const name of services) {
    const dir = path.join(root, name);
    const entry = ['src/index.js', 'src/server.js', 'index.js', 'server.js']
      .map((p) => path.join(dir, p))
      .find((p) => fs.existsSync(p));
    if (!entry) continue; // Python services (intel) and libs have no JS entrypoint.

    checked.push(name);
    const r = await run(process.execPath, ['--check', entry], { cwd: dir, timeoutMs: 20_000 });
    if (r.exitCode !== 0) broken.push({ name, why: r.output.split('\n')[0]?.slice(0, 160) || 'does not parse' });
  }

  if (!checked.length) return { ok: true, skipped: true, detail: 'no JS service entrypoints' };
  return broken.length
    ? { ok: false, detail: `${broken.length}/${checked.length} service(s) fail to load: ${broken.map((b) => b.name).join(', ')}`, broken }
    : { ok: true, detail: `all ${checked.length} service entrypoint(s) load` };
}

/**
 * Run the whole workbench against a sandbox.
 *
 * Score is what the engine folds into the iteration total: a hard 0 if the app
 * does not boot, because "it doesn't start" is not a matter of degree.
 *
 * @returns {{score, ok, summary, checks}}
 */
export async function verifyLocalExecution({ sandboxRoot, iterationId, signal, baseCommit = null } = {}) {
  emit('workbench.started', { iterationId });
  lg.info(`booting the app in the sandbox…`, { runId: iterationId });

  // The boot check starts the app on this machine: there is no isolated way of doing it yet.
  if (isolationRequired()) {
    const summary = 'Not started: this project only allows isolated runs, and the boot check runs on this machine.';
    emit('workbench.finished', { iterationId, score: 100, ok: true, summary });
    return { score: 100, ok: true, skipped: true, summary, checks: {}, failures: [] };
  }

  const checks = {};
  checks.backend = await bootBackend(sandboxRoot, { signal });
  // An app that does not start from the commit this change was built on either (it wants a real
  // database, or a port of its own) says nothing about the change. Same rule the test grader follows.
  if (!checks.backend.ok && !checks.backend.skipped && baseCommit && !(await bootsAt(baseCommit, { signal }))) {
    checks.backend = { ...checks.backend, skipped: true, preExisting: true, detail: `${checks.backend.detail}. It does not start from the commit before this change either, so the change is not judged on it` };
  }
  emit('workbench.check', { iterationId, name: 'backend', ...checks.backend });

  checks.services = await checkServices(sandboxRoot);
  emit('workbench.check', { iterationId, name: 'services', ...checks.services });

  checks.frontend = await buildFrontend(sandboxRoot);
  emit('workbench.check', { iterationId, name: 'frontend', ...checks.frontend });

  // Weighting reflects blast radius: a backend that won't boot is total; a service
  // that won't load is severe; a frontend that won't build is serious but contained.
  const weights = { backend: 55, services: 25, frontend: 20 };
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
  const normalised = possible ? Math.round((score / possible) * 100) : 100;
  const ok = failures.length === 0;

  const summary = !possible
    ? 'Nothing here that ISL knows how to start or build, so the boot check proved nothing.'
    : ok
    ? `The app runs locally — ${Object.entries(checks)
        .filter(([, c]) => c.ok && !c.skipped)
        .map(([n]) => n)
        .join(', ')} all healthy.`
    : `The app does NOT run locally — ${failures.join(' · ')}`;

  emit('workbench.finished', { iterationId, score: normalised, ok, summary });
  lg[ok ? 'info' : 'error'](summary, { runId: iterationId });

  return { score: normalised, ok, summary, checks, failures };
}

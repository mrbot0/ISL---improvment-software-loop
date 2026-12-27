import { currentEngine, engineSnapshot } from '../core/containerEngine.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ACTIVE_PROJECT_ID, REPO_ROOT, iteration as iterCfg } from '../config.js';
import { repoFiles } from '../core/projectRoots.js';
import { offLimits } from '../core/offLimits.js';
import { getSetting, setSetting } from '../db.js';
import { git, revParse } from '../sandbox/worktree.js';

/**
 * Runs the target project's app locally via docker compose, for one of two targets:
 *   - 'main' → the working tree (REPO_ROOT), current code.
 *   - 'work' → a persistent git worktree checked out at the work branch tip, so
 *              you can boot exactly what the agents have committed.
 *
 * A compose file pins container names and host ports, so only ONE target can run
 * at a time — switching always tears the other down first.
 */

const WORK_BRANCH = iterCfg.workBranch;

/**
 * Where the work branch of the active project is checked out. One folder used to serve every project,
 * so the second one booted the code of the first; that folder is still used by the project it belongs
 * to, because a stack may be running from it.
 */
function runtimeWorktree() {
  const shared = path.join(os.tmpdir(), 'isl-runtime-work');
  try {
    const owner = fs.readFileSync(path.join(shared, '.git'), 'utf8').replace(/^gitdir:\s*/, '').trim();
    // The native one also turns the short names of Windows (RUNNER~1) into the long ones git writes.
    const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
    const mine = path.join(real(REPO_ROOT), '.git') + path.sep;
    if (real(owner).toLowerCase().startsWith(mine.toLowerCase())) return shared;
  } catch { /* no shared checkout on this machine */ }
  return `${shared}-${ACTIVE_PROJECT_ID ?? 'default'}`;
}

/* --------------------------- compose file selection ----------------------- */

const COMPOSE_RE = /^(docker-)?compose.*\.ya?ml$/i;
const COMPOSE_IGNORE = new Set(['node_modules', '.git', 'dist', 'build', '.data', 'coverage', '.next', 'vendor', '.claude', 'tmp', '.cache']);

/** Find every docker-compose file in the project (root + subfolders). */
export function discoverComposeFiles(root = REPO_ROOT) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > 7) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (COMPOSE_IGNORE.has(e.name) || e.name.startsWith('.')) continue;
        walk(path.join(dir, e.name), depth + 1);
      } else if (e.isFile() && COMPOSE_RE.test(e.name)) {
        const abs = path.join(dir, e.name);
        found.push({ rel: path.relative(root, abs).split(path.sep).join('/'), name: e.name });
      }
    }
  };
  walk(root, 0);
  // Root files first, then by depth, then alphabetically.
  return found.sort((a, b) => a.rel.split('/').length - b.rel.split('/').length || a.rel.localeCompare(b.rel));
}

export const NO_COMPOSE = 'This project has no compose file, so there is nothing to start here. Add one, or choose another file in Runtime.';

/** The compose file the runtime should use — the operator's choice, a sensible default, or null. */
export function getComposeFile() {
  const saved = getSetting('composeFile', null);
  if (saved) return saved;
  const found = discoverComposeFiles();
  const preferred =
    found.find((f) => f.rel === 'docker-compose.yml') ||
    found.find((f) => f.rel === 'compose.yml' || f.rel === 'compose.yaml') ||
    found.find((f) => !f.rel.includes('/')) ||
    found[0];
  return preferred?.rel ?? null;
}

export function setComposeFile(rel) {
  const file = rel ? path.posix.normalize(String(rel).replace(/\\/g, '/')) : null;
  if (file) {
    // It goes to `docker compose -f`: another folder of the machine is not this project, and `--x` is not a file.
    if (file.startsWith('-') || offLimits(REPO_ROOT, file)) throw Object.assign(new Error('Path is outside the project'), { status: 400 });
    let there = false;
    try { there = fs.statSync(path.join(REPO_ROOT, file)).isFile(); } catch { /* it is not there */ }
    if (!there || !/\.ya?ml$/i.test(file)) throw Object.assign(new Error(`${file} is not a compose file of this project`), { status: 400 });
  }
  setSetting('composeFile', file);
  return getComposeFile();
}

/**
 * Browse a directory inside the project (path-guarded), listing subfolders and
 * YAML/compose files so the operator can pick a compose file that discovery
 * didn't surface (an unusually named one, for example).
 */
export function browseDir(relDir = '') {
  const rootAbs = path.resolve(REPO_ROOT);
  const abs = path.resolve(rootAbs, relDir || '.');
  if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) throw new Error('Path is outside the project');
  const entries = fs.readdirSync(abs, { withFileTypes: true });
  const dirs = [];
  const files = [];
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    if (e.isDirectory()) {
      if (!COMPOSE_IGNORE.has(e.name)) dirs.push(e.name);
    } else if (e.isFile() && /\.ya?ml$/i.test(e.name)) {
      files.push({ name: e.name, isCompose: COMPOSE_RE.test(e.name) });
    }
  }
  const relNorm = path.relative(rootAbs, abs).split(path.sep).join('/');
  return {
    cwd: relNorm,
    parent: relNorm ? relNorm.split('/').slice(0, -1).join('/') : null,
    dirs: dirs.sort(),
    files: files.sort((a, b) => (b.isCompose ? 1 : 0) - (a.isCompose ? 1 : 0) || a.name.localeCompare(b.name)),
  };
}

const asDocker = (e) => {
  if (e.pending) return { installed: true, running: false, pending: true, error: 'checking whether Docker is running…' };
  if (!e.installed || e.runtime !== 'docker') return { installed: false, running: false, error: 'docker not found — install Docker Desktop' };
  if (!e.running) return { installed: true, running: false, bin: e.bin, error: `${e.reason} — start Docker Desktop first` };
  return { installed: true, running: true, bin: e.bin };
};

/** Is docker installed and running, as last seen. Never blocks: safe to call on every poll. */
export const dockerStatus = () => asDocker(engineSnapshot());
/** The same answer, current. Await it before running anything. */
export const dockerReady = async () => asDocker(await currentEngine());

/** Untracked settings a stack needs to boot: `.env`, `.env.local`, `db.env`, in any folder. */
const ENV_FILE = /(^|\/)(\.env(\.[^/]+)?|[^/]+\.env)$/;

/** The env files the compose file itself names, which may be called anything (`.envs/local/db`). */
function composeEnvFiles() {
  const file = getComposeFile();
  let text = '';
  try { text = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'); } catch { return []; }
  const block = /^[ \t]*env_file:[ \t]*(.*(?:\r?\n[ \t]*-[ \t]*.+)*)/gm;
  return [...text.matchAll(block)]
    .flatMap((m) => m[1].split(/\r?\n|,/))
    .map((s) => s.replace(/#.*$/, '').replace(/^[\s[-]*(path:)?|[\]\s]*$/g, '').replace(/["']/g, '').trim())
    .map((s) => path.posix.normalize(path.posix.join(path.posix.dirname(file), s)))
    .filter((rel) => {
      if (rel.startsWith('..')) return false;
      try { return fs.statSync(path.join(REPO_ROOT, rel)).isFile(); } catch { return false; }
    });
}

/** Ensure the work-branch worktree exists at the current tip, and carry over untracked env files. */
export function ensureWorkCheckout() {
  const tip = revParse(WORK_BRANCH);
  if (!tip) throw new Error(`work branch ${WORK_BRANCH} does not exist yet — run an iteration first`);

  const worktree = runtimeWorktree();
  if (!fs.existsSync(path.join(worktree, '.git'))) {
    fs.mkdirSync(path.dirname(worktree), { recursive: true });
    git(['worktree', 'add', '--detach', '--quiet', worktree, tip]);
  } else {
    // Fast-forward the worktree to the current work-branch tip.
    try {
      git(['checkout', '--detach', '--quiet', tip], worktree);
    } catch {
      /* leave as-is if checkout fails */
    }
  }
  for (const rel of [...repoFiles(REPO_ROOT).filter((f) => ENV_FILE.test(f)), ...composeEnvFiles()]) {
    const dst = path.join(worktree, rel);
    if (fs.existsSync(dst)) continue;
    try {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.join(REPO_ROOT, rel), dst);
    } catch {
      /* best effort */
    }
  }
  return worktree;
}

export function targetDir(target) {
  return target === 'work' ? ensureWorkCheckout() : REPO_ROOT;
}

/** Run a compose subcommand, capture output, never throw. */
async function compose(target, args, { timeoutMs = 600_000 } = {}) {
  const st = await dockerReady();
  if (!st.running) return { ok: false, output: st.error || 'docker unavailable', exitCode: -1 };
  const file = getComposeFile();
  if (!file) return { ok: false, output: NO_COMPOSE, exitCode: -1 };
  const composeAbs = path.join(targetDir(target), file);
  const composeDir = path.dirname(composeAbs);
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(st.bin, ['compose', '-f', composeAbs, ...args], { cwd: composeDir, env: process.env });
    const cap = (b) => {
      // Keep the END, not the beginning: a failing build prints its error last, and the old
      // "stop appending at 40 KB" threw away exactly the lines the Ops agent has to read.
      output = (output + b.toString()).slice(-40_000);
    };
    child.stdout.on('data', cap);
    child.stderr.on('data', cap);
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, output: e.message, exitCode: -1 });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, output: output.trim(), exitCode: code ?? -1 });
    });
  });
}

/** `docker compose ps` parsed into services with state. */
export async function services(target) {
  const r = await compose(target, ['ps', '--format', 'json'], { timeoutMs: 15000 });
  if (!r.ok) return [];
  const out = [];
  for (const line of r.output.split('\n').filter(Boolean)) {
    try {
      const j = JSON.parse(line);
      out.push({ name: j.Service || j.Name, state: j.State || j.Status, health: j.Health || '', ports: j.Publishers?.map((p) => p.PublishedPort).filter(Boolean).join(',') || '' });
    } catch {
      /* non-JSON line */
    }
  }
  return out;
}

export const up = (target) => compose(target, ['up', '-d', '--build']);
export const down = (target) => compose(target, ['down']);

/**
 * PER-SERVICE CONTROLS, AND THE ONE FLAG THAT MUST NEVER APPEAR.
 *
 * `docker compose down -v` removes the named volumes, and the database lives in one. Losing it
 * means losing every row — users, listings, bookings — with no undo and no warning beyond a line of
 * compose output. Nothing in this file may pass that flag, so rather than trusting every future
 * caller to remember, the guard below refuses to run any command carrying it.
 *
 * `stopService` uses `stop`, not `down`: stop halts the container and leaves it, its volumes and
 * its network in place, so `startService` brings back the same instance. `down` tears down the
 * whole project — restarting one service is not a reason to do that to the others.
 */
const VOLUME_DESTROYING = /^(-v|--volumes|--remove-orphans)$/;

export function assertNonDestructive(args) {
  const bad = args.find((a) => VOLUME_DESTROYING.test(a));
  if (bad) throw new Error(`refusing to run docker compose with "${bad}" — it would delete the database volume`);
  return args;
}

/** One service name, validated: compose takes it as an argument, so it must not look like a flag. */
export function serviceArg(name) {
  const s = String(name || '').trim();
  if (!s || !/^[a-zA-Z0-9][\w.-]*$/.test(s)) throw new Error(`invalid service name: ${JSON.stringify(name)}`);
  return s;
}

export const stopService = (target, name) =>
  compose(target, assertNonDestructive(['stop', serviceArg(name)]), { timeoutMs: 60_000 });

export const startService = (target, name) =>
  compose(target, assertNonDestructive(['start', serviceArg(name)]), { timeoutMs: 60_000 });

/** Restart in place. No `--build`: rebuilding is a different, much slower operation with its own button. */
export const restartService = (target, name) =>
  compose(target, assertNonDestructive(['restart', serviceArg(name)]), { timeoutMs: 120_000 });

/** Rebuild and recreate one service — needed when a Dockerfile step (e.g. `prisma generate`) must re-run. */
export const rebuildService = (target, name) =>
  compose(target, assertNonDestructive(['up', '-d', '--build', serviceArg(name)]), { timeoutMs: 600_000 });

export const serviceLogs = (target, name, lines = 200) =>
  compose(target, ['logs', '--no-color', '--tail', String(lines), serviceArg(name)], { timeoutMs: 20_000 });
export const logsTail = (target, lines = 200) => compose(target, ['logs', '--no-color', '--tail', String(lines)], { timeoutMs: 20000 });

/**
 * Follow compose logs, emitting each line as a `runtime.log` bus event. Returns a
 * stop() handle. Used to stream live output to the dashboard and feed the ops agent.
 */
export function followLogs(target, onLine) {
  const st = dockerStatus();
  const file = getComposeFile();
  if (!st.running || !file) return { stop: () => {} };
  const composeAbs = path.join(targetDir(target), file);
  const child = spawn(st.bin, ['compose', '-f', composeAbs, 'logs', '--no-color', '-f', '--tail', '40'], { cwd: path.dirname(composeAbs), env: process.env });
  let buf = '';
  const handle = (b) => {
    buf += b.toString();
    let nl;
    while ((nl = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (line.trim()) onLine(line);
    }
  };
  child.stdout.on('data', handle);
  child.stderr.on('data', handle);
  return { stop: () => child.kill('SIGKILL') };
}

export { WORK_BRANCH };

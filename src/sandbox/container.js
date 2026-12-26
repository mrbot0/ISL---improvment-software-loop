import { currentEngine, engineSnapshot } from '../core/containerEngine.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getSetting, setSetting } from '../db.js';
import { log } from '../logger.js';

/**
 * VERIFICATION IN A CONTAINER.
 *
 * Running a test suite means running code that an agent has just written, in a repository ISL does not
 * own. When a container engine is up and ISL knows how to give the suite its dependencies, the suite
 * runs in a container that has a COPY of the worktree and nothing else, with the network off. A copy and
 * not a mount: the code under test cannot touch the files that are about to be committed, and it works
 * with an engine that cannot reach this machine's disk.
 *
 * Two rules:
 *   - It never claims more than it did. Every result says `isolated`, and why not when it is false.
 *   - WHERE A SUITE RUNS IS NEVER UP TO THE REPOSITORY. The image comes from the table below or from the
 *     operator's setting. It used to be read from the repository's own devcontainer.json, so a change
 *     could name an image that does not exist and be run on the host instead.
 */

const lg = log.for('container');

/* ----------------------------- what can run there ------------------------- */

/**
 * The toolchains whose dependencies ISL can provide without the network being on while code runs.
 * `fetch` only downloads: neither command executes anything that belongs to the project.
 */
const TOOLCHAINS = {
  javascript: { image: 'node:22-slim', cache: '/root/.npm' },
  go: { image: 'golang:1', cache: '/go/pkg/mod', fetch: ['go', ['mod', 'download']] },
  rust: { image: 'rust:1-slim', cache: '/usr/local/cargo/registry', fetch: ['cargo', ['fetch']], env: ['CARGO_TARGET_DIR=/tmp/target'] },
};
/** Test adapter id -> toolchain. Everything else runs on this machine, and says so. */
const SUITE_LANGUAGE = { 'node-test': 'javascript', vitest: 'javascript', jest: 'javascript', mocha: 'javascript', go: 'go', cargo: 'rust' };
export const languageOfSuite = (id) => SUITE_LANGUAGE[id] ?? null;

const IMAGE_SETTING = 'verification.image';
/** A plain image reference. It ends up in an argument list, so it can never start with a dash. */
export const isImageReference = (ref) => typeof ref === 'string' && ref.length <= 255 && /^[a-z0-9][a-z0-9._\-/:]*(:[\w][\w.-]{0,127})?(@sha256:[a-f0-9]{64})?$/i.test(ref);
export function verificationImage() {
  let v = null;
  try { v = getSetting(IMAGE_SETTING, null); } catch { /* the preflight runs with no project open */ }
  return isImageReference(v) ? v : null;
}
export function setVerificationImage(ref) {
  const v = String(ref ?? '').trim();
  if (v && !isImageReference(v)) throw new Error(`"${v}" is not an image name`);
  setSetting(IMAGE_SETTING, v || null);
  return v || null;
}

/** The image a suite runs in: the operator's choice, or the one for its toolchain. */
export function resolveImage(language, chosen = verificationImage()) {
  if (chosen) return { image: chosen, source: 'operator' };
  const known = TOOLCHAINS[language];
  if (known) return { image: known.image, source: 'toolchain' };
  return { image: null, source: null, reason: `ISL cannot prepare the dependencies of ${language || 'this'} suites in a container; choose an image that already has them` };
}

/** What the operator is getting, in words that do not overclaim. */
export function isolationStatus(engine = engineSnapshot(), chosen = verificationImage()) {
  const base = { isolated: false, partial: !!engine.running, engineAvailable: !!engine.running, runtime: engine.running ? engine.runtime : null, image: chosen };
  if (!engine.running) return { ...base, detail: `NOT isolated: ${engine.reason}. Tests run directly on this machine, so one with a side effect can reach it.` };
  return {
    ...base,
    detail: chosen
      ? `Test suites run in ${chosen} with the network off, unless their dependencies are installed on this machine. Syntax checks and the boot check run on this machine.`
      : 'Partly isolated: Go, Rust and dependency-free Node suites run in a container with the network off. Every other suite, the syntax checks and the boot check run on this machine.',
  };
}

/* ------------------------------ dep caching ------------------------------- */

// Lockfiles, in the order they identify a dependency tree. The cache volume is keyed by the CONTENT
// of whichever exists: change a dependency and you get a cold volume; change application code and
// you keep the warm one. That is the whole point — a warm run has to stay near host speed or nobody
// will leave isolation on.
const LOCKFILES = [
  'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb',
  'poetry.lock', 'requirements.txt', 'Pipfile.lock', 'uv.lock',
  'go.sum', 'Cargo.lock', 'Gemfile.lock', 'composer.lock', 'mix.lock',
  'gradle.lockfile', 'pom.xml',
];

/** A content-addressed cache key for this project's dependency tree, or null if it has no lockfile. */
export function depCacheKey(repoRoot, projectDir = '.') {
  const dir = path.join(repoRoot, projectDir);
  const h = crypto.createHash('sha256');
  let found = 0;
  for (const name of LOCKFILES) {
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) continue;
    try {
      h.update(name).update(fs.readFileSync(p));
      found++;
    } catch { /* unreadable — treated as absent */ }
  }
  return found ? h.digest('hex').slice(0, 16) : null;
}

/* --------------------------- command construction -------------------------- */

const slashes = (p) => String(p).replace(/\\/g, '/');

/**
 * The same command, as the container sees it: the worktree is `/work`, and this process's own Node is
 * just `node`. Null when the program belongs to this machine and cannot exist in there.
 *
 * Without this every JavaScript suite was started as `C:\\Program Files\\nodejs\\node.exe`, was not found,
 * and fell back to the host.
 */
export function insideContainer(worktree, command, args = []) {
  const root = slashes(worktree).replace(/\/$/, '');
  const same = (x, y) => (process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y);
  const map = (value) => {
    const v = slashes(value);
    if (same(v, root)) return '/work';
    return same(v.slice(0, root.length + 1), `${root}/`) ? `/work/${v.slice(root.length + 1)}` : null;
  };
  const cmd = command === process.execPath ? 'node' : path.isAbsolute(command) ? map(command) : command;
  if (!cmd) return null;
  return { command: cmd, args: args.map((x) => map(x) ?? String(x)) };
}

/**
 * The engine's arguments for creating the container of one step. Separate from running it so that
 * "network off" and "nothing of this machine is mounted" are things a test can assert.
 */
export function buildCreateArgs({ image, projectDir = '.', command, args = [], network = false, cacheKey = null, language = null, memory = '4g', cpus = '2' }) {
  const kit = TOOLCHAINS[language] || {};
  const rel = slashes(projectDir).replace(/^\.\//, '');
  const out = [
    'create',
    // Downloading an image is the operator's decision, not a side effect of a test run.
    '--pull', 'never',
    '--network', network ? 'bridge' : 'none',
    '--security-opt', 'no-new-privileges',
    '--pids-limit', '1024',
    // A runaway test must not take the operator's machine with it.
    '--memory', memory,
    '--cpus', cpus,
    '--workdir', rel === '.' ? '/work' : `/work/${rel}`,
    '--env', 'CI=true',
    '--env', 'FORCE_COLOR=0',
  ];
  for (const e of kit.env || []) out.push('--env', e);
  // The engine's own volume: downloaded packages are never written to the operator's disk.
  if (cacheKey && kit.cache) out.push('--mount', `type=volume,src=isl-deps-${cacheKey},dst=${kit.cache}`);
  out.push(image, command, ...args);
  return out;
}

const ENGINE_MS = 60_000;

/**
 * One step in a container of its own, removed afterwards. Null when there was no container to run it
 * in: `create` and `cp` execute nothing that belongs to the project, so that answer is the engine's and
 * cannot be faked by the code under test — as an exit code or a printed message could.
 */
async function inContainer(engine, worktree, step, timeoutMs, hostRun) {
  const made = await hostRun(engine, buildCreateArgs(step), { timeoutMs: ENGINE_MS });
  const id = /^[0-9a-f]{12,64}$/m.exec(made.output || '')?.[0];
  if (made.exitCode !== 0 || !id) return null;
  try {
    const copied = await hostRun(engine, ['cp', `${worktree}${path.sep}.`, `${id}:/work`], { timeoutMs: 2 * ENGINE_MS });
    if (copied.exitCode !== 0) return null;
    return await hostRun(engine, ['start', '--attach', id], { timeoutMs });
  } finally {
    // Also what stops it after a timeout: killing the client leaves the container running.
    await hostRun(engine, ['rm', '--force', id], { timeoutMs: ENGINE_MS });
  }
}

const _commandInImage = new Map();
/** Asked of a FRESH container that never sees the worktree, so the code under test has no say in it. */
async function commandInImage(engine, image, command, hostRun) {
  const key = `${image}\0${command}`;
  if (!_commandInImage.has(key)) {
    const probe = await hostRun(engine, ['run', '--rm', '--pull', 'never', '--network', 'none', '--entrypoint', 'sh', image, '-c', 'command -v "$1"', 'sh', command], { timeoutMs: 60_000 });
    if (probe.spawnError) return false;
    _commandInImage.set(key, probe.exitCode === 0);
  }
  return _commandInImage.get(key);
}

/** Dependencies linked from the real checkout: they exist on this machine only, built for it. */
const hasLinkedModules = (worktree, projectDir) => ['.', projectDir].some((d) => {
  try { return fs.lstatSync(path.join(worktree, d, 'node_modules')).isSymbolicLink(); } catch { return false; }
});

const _fetched = new Set();

/**
 * Run one verification step, in a container when possible.
 *
 * Returns what the host runner returns, plus `isolated` and, when it is false, `isolationReason`.
 *
 * @param {{worktree:string, projectDir?:string, command:string, args?:string[], timeoutMs?:number, language?:string|null}} spec
 * @param {(cmd:string, args:string[], opts:object) => Promise<{exitCode:number,output:string,ms:number}>} hostRun
 */
export async function runVerification(spec, hostRun) {
  const { worktree, projectDir = '.', command, args = [], timeoutMs = 300_000, language = null } = spec;
  const onHost = async (isolationReason) => ({
    ...(await hostRun(command, args, { cwd: path.join(worktree, projectDir), timeoutMs })), isolated: false, isolationReason,
  });

  const rt = await currentEngine();
  if (!rt.running) return onHost(rt.reason);
  if (hasLinkedModules(worktree, projectDir)) return onHost('its dependencies are installed on this machine, for this machine');
  const img = resolveImage(language);
  if (!img.image) return onHost(img.reason);
  const inside = insideContainer(worktree, command, args);
  if (!inside) return onHost(`${path.basename(command)} belongs to this machine and does not exist in a container`);
  if (!inside.command.startsWith('/work/') && !(await commandInImage(rt.bin, img.image, inside.command, hostRun))) {
    return onHost(`${img.image} is not on this machine, or does not contain ${inside.command}`);
  }

  const cacheKey = depCacheKey(worktree, projectDir);
  const step = { image: img.image, projectDir, cacheKey, language };
  const fetch = TOOLCHAINS[language]?.fetch;
  if (fetch && cacheKey && !_fetched.has(`${language}:${cacheKey}`)) {
    const got = await inContainer(rt.bin, worktree, { ...step, command: fetch[0], args: fetch[1], network: true }, timeoutMs, hostRun);
    // Without its dependencies the suite would fail for a reason that has nothing to do with the change.
    if (got?.exitCode !== 0) return onHost('its dependencies could not be downloaded into the container');
    _fetched.add(`${language}:${cacheKey}`);
  }

  const r = await inContainer(rt.bin, worktree, { ...step, ...inside }, timeoutMs, hostRun);
  if (!r) {
    lg.warn(`${rt.runtime} could not create a container from ${img.image} — verifying on this machine`);
    return onHost(`${rt.runtime} could not create a container from ${img.image}`);
  }
  return { ...r, isolated: true, runtime: rt.runtime, image: img.image, imageSource: img.source };
}

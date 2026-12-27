import { currentEngine, engineSnapshot } from '../core/containerEngine.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ACTIVE_PROJECT_ID } from '../config.js';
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
 * Three rules:
 *   - It never claims more than it did. Every result says `isolated`, and why not when it is false.
 *   - Only a missing engine, image or toolchain sends a suite to this machine. Anything the project's own
 *     files can cause — a dependency that cannot be downloaded, a tree that cannot be copied — is a failed
 *     check, or the change under test would decide for itself to run outside.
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
  javascript: { image: 'node:22-slim' },
  go: { image: 'golang:1', cache: '/go/pkg/mod', fetch: () => ({ command: 'go', args: ['mod', 'download'] }) },
  rust: {
    image: 'rust:1-slim', cache: '/usr/local/cargo/registry', env: ['CARGO_TARGET_DIR=/tmp/target'],
    // From `/`, so cargo does not read the project's .cargo/config.toml: it can name a program to run.
    fetch: (dir) => ({ command: 'cargo', args: ['fetch', '--manifest-path', `${dir}/Cargo.toml`], workdir: '/' }),
  },
};
/** Test adapter id -> toolchain. Everything else runs on this machine, and says so. */
const SUITE_LANGUAGE = { 'node-test': 'javascript', vitest: 'javascript', jest: 'javascript', mocha: 'javascript', go: 'go', cargo: 'rust', 'cargo-llvm-cov': 'rust' };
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

/**
 * "Isolated or not at all". Off by default: a Node project whose dependencies are installed on this
 * machine cannot run in a container, and would be left with no tests.
 */
const REQUIRED_SETTING = 'verification.requireIsolation';
export function isolationRequired() {
  try { return getSetting(REQUIRED_SETTING, 'false') === 'true'; } catch { return false; }
}
export const setIsolationRequired = (on) => { setSetting(REQUIRED_SETTING, on ? 'true' : 'false'); return !!on; };

/** The image a suite runs in: the operator's choice, or the one for its toolchain. */
export function resolveImage(language, chosen = verificationImage()) {
  if (chosen) return { image: chosen, source: 'operator' };
  const known = TOOLCHAINS[language];
  if (known) return { image: known.image, source: 'toolchain' };
  return { image: null, source: null, reason: `ISL cannot prepare the dependencies of ${language || 'this'} suites in a container; choose an image that already has them` };
}

/** What the operator is getting, in words that do not overclaim. */
export function isolationStatus(engine = engineSnapshot(), chosen = verificationImage(), required = isolationRequired()) {
  const base = { isolated: false, partial: !!engine.running, required, engineAvailable: !!engine.running, runtime: engine.running ? engine.runtime : null, image: chosen };
  if (required) {
    return {
      ...base,
      isolated: !!engine.running,
      detail: engine.running
        ? 'Only isolated runs are allowed: a suite, a build or a server that cannot run in a container is not run, and neither is the linter.'
        : `Only isolated runs are allowed and there is no container engine (${engine.reason}), so no test runs at all.`,
    };
  }
  if (!engine.running) return { ...base, detail: `NOT isolated: ${engine.reason}. Tests run directly on this machine, so one with a side effect can reach it.` };
  return {
    ...base,
    detail: chosen
      ? `Test suites, builds and the boot check run in ${chosen} with the network off, unless their dependencies are installed on this machine. Syntax checks run on this machine.`
      : 'Partly isolated: suites, builds and servers in Go, Rust and dependency-free Node run in a container with the network off. Everything else, the syntax checks included, runs on this machine.',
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
/** Where a step leaves files that ISL wants back, such as a coverage report. */
const REPORT_DIR = '/isl-report';
/** A project folder as the container sees it. */
export const containerPath = (dir = '.') => {
  const rel = slashes(dir).replace(/^\.\//, '');
  return rel === '.' || !rel ? '/work' : `/work/${rel}`;
};

/**
 * The same command, as the container sees it: the worktree is `/work`, and this process's own Node is
 * just `node`. Null when the program belongs to this machine and cannot exist in there.
 *
 * Without this every JavaScript suite was started as `C:\\Program Files\\nodejs\\node.exe`, was not found,
 * and fell back to the host.
 */
export function insideContainer(worktree, command, args = [], out = null) {
  const root = slashes(worktree).replace(/\/$/, '');
  // A report path is usually the tail of an option (`--cov-report=lcov:<path>`), so it is replaced in place.
  const report = (value) => (out && slashes(value).includes(slashes(out)) ? slashes(value).replace(slashes(out), REPORT_DIR) : null);
  const same = (x, y) => (process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y);
  const map = (value) => {
    const v = slashes(value);
    if (same(v, root)) return '/work';
    return same(v.slice(0, root.length + 1), `${root}/`) ? `/work/${v.slice(root.length + 1)}` : null;
  };
  const cmd = command === process.execPath ? 'node' : path.isAbsolute(command) ? map(command) : command;
  if (!cmd) return null;
  // `mvnw.cmd` and `gradlew.bat` are how Windows starts them. In there it is the script beside them, without the ending.
  // One that is not there fails in there: a project that could answer "not in a container" would choose where its code runs.
  if (cmd.startsWith('/work/') && /\.(cmd|bat)$/i.test(cmd)) return { command: 'sh', args: [cmd.replace(/\.(cmd|bat)$/i, ''), ...args.map((x) => map(x) ?? String(x))] };
  return { command: cmd, args: args.map((x) => report(x) ?? map(x) ?? String(x)) };
}

/**
 * The engine's arguments for creating the container of one step. Separate from running it so that
 * "network off" and "nothing of this machine is mounted" are things a test can assert.
 */
export function buildCreateArgs({ image, projectDir = '.', command, args = [], network = false, cacheKey = null, language = null, memory = '4g', cpus = '2', workdir = null }) {
  const kit = TOOLCHAINS[language] || {};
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
    '--workdir', workdir || containerPath(projectDir),
    '--env', 'CI=true',
    '--env', 'FORCE_COLOR=0',
  ];
  for (const e of kit.env || []) out.push('--env', e);
  /*
   * The engine's own volume: downloaded packages are never written to the operator's disk. Only the step
   * that downloads may write to it. A suite that could would leave a doctored package for the next run,
   * the one that compares the change with the version before it included.
   */
  if (cacheKey && kit.cache) out.push('--mount', `type=volume,src=isl-deps-${cacheKey},dst=${kit.cache}${network ? '' : ',readonly'}`);
  out.push(image, command, ...args);
  return out;
}

const ENGINE_MS = 60_000;

const MAX_REPORT_BYTES = 64 * 1024 * 1024;
/** What came out of a container was written by the code under test: plain files of a sane size, nothing else. */
function keepPlainFiles(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) keepPlainFiles(p);
    else if (!e.isFile() || fs.statSync(p).size > MAX_REPORT_BYTES) fs.rmSync(p, { force: true });
  }
}

/**
 * One step in a container of its own, removed afterwards. Null when the engine did not create it: that
 * happens before anything of the project is involved, so the code under test cannot cause it.
 */
async function inContainer(engine, worktree, step, timeoutMs, hostRun, out = null) {
  const made = await hostRun(engine, buildCreateArgs(step), { timeoutMs: ENGINE_MS });
  const id = /^[0-9a-f]{12,64}$/m.exec(made.output || '')?.[0];
  if (made.exitCode !== 0 || !id) return null;
  try {
    const copied = await hostRun(engine, ['cp', `${worktree}${path.sep}.`, `${id}:/work`], { timeoutMs: 2 * ENGINE_MS });
    if (copied.exitCode !== 0) return { exitCode: 1, output: `the code could not be copied into the container\n${copied.output || ''}`, ms: copied.ms };
    if (out) await hostRun(engine, ['cp', `${out}${path.sep}.`, `${id}:${REPORT_DIR}`], { timeoutMs: ENGINE_MS });
    const ran = await hostRun(engine, ['start', '--attach', id], { timeoutMs });
    if (out) {
      await hostRun(engine, ['cp', `${id}:${REPORT_DIR}/.`, out], { timeoutMs: ENGINE_MS });
      keepPlainFiles(out);
    }
    return ran;
  } finally {
    // Also what stops it after a timeout: killing the client leaves the container running.
    await hostRun(engine, ['rm', '--force', id], { timeoutMs: ENGINE_MS });
  }
}

const _commandInImage = new Set();
/** Asked of a FRESH container that never sees the worktree, so the code under test has no say in it. */
async function commandInImage(engine, image, command, hostRun) {
  const key = `${engine}\0${image}\0${command}`;
  // Only a yes is remembered: after a no, somebody may have downloaded the image.
  if (!_commandInImage.has(key)) {
    const probe = await hostRun(engine, ['run', '--rm', '--pull', 'never', '--network', 'none', '--entrypoint', 'sh', image, '-c', 'command -v "$1"', 'sh', command], { timeoutMs: 60_000 });
    if (probe.spawnError || probe.exitCode !== 0) return false;
    _commandInImage.add(key);
  }
  return true;
}

/** Dependencies linked from the real checkout: they exist on this machine only, built for it. */
const hasLinkedModules = (worktree, projectDir) => ['.', projectDir].some((d) => {
  try { return fs.lstatSync(path.join(worktree, d, 'node_modules')).isSymbolicLink(); } catch { return false; }
});

const _fetched = new Set();

/**
 * Run one verification step, in a container when possible.
 *
 * Returns what the host runner returns, plus `isolated` and, when it is false, `isolationReason`. With
 * `requireIsolation` on, a step that cannot be isolated comes back `refused` and nothing was executed.
 *
 * @param {{worktree:string, projectDir?:string, command:string, args?:string[], timeoutMs?:number, language?:string|null, out?:string|null}} spec
 *   `out`: an empty folder of this machine that receives the files the step writes for ISL;
 *   `here`: what to do on this machine instead of the command, for a step that is more than one
 * @param {(cmd:string, args:string[], opts:object) => Promise<{exitCode:number,output:string,ms:number}>} hostRun
 */
export async function runVerification(spec, hostRun) {
  const { worktree, projectDir = '.', command, args = [], timeoutMs = 300_000, language = null, out = null, here = null } = spec;
  const onHost = async (isolationReason) => (isolationRequired()
    ? { exitCode: -1, spawnError: true, refused: true, output: `not run: ${isolationReason}`, ms: 0, isolated: false, isolationReason }
    : { ...(await (here ? here() : hostRun(command, args, { cwd: path.join(worktree, projectDir), timeoutMs }))), isolated: false, isolationReason });

  const rt = await currentEngine();
  if (!rt.running) return onHost(rt.reason);
  if (hasLinkedModules(worktree, projectDir)) return onHost('its dependencies are installed on this machine, for this machine');
  const img = resolveImage(language);
  if (!img.image) return onHost(img.reason);
  const inside = insideContainer(worktree, command, args, out);
  if (!inside) return onHost(`${path.basename(command)} belongs to this machine and does not exist in a container`);
  if (!inside.command.startsWith('/work/') && !(await commandInImage(rt.bin, img.image, inside.command, hostRun))) {
    return onHost(`${img.image} is not on this machine, or does not contain ${inside.command}`);
  }

  const lock = depCacheKey(worktree, projectDir);
  const cacheKey = lock && `${String(ACTIVE_PROJECT_ID ?? 'none').replace(/[^a-z0-9_.-]/gi, '-')}-${lock}`;
  const step = { image: img.image, projectDir, cacheKey, language };
  const isolated = { isolated: true, runtime: rt.runtime, image: img.image, imageSource: img.source };
  const noContainer = () => {
    lg.warn(`${rt.runtime} could not create a container from ${img.image}`);
    return onHost(`${rt.runtime} could not create a container from ${img.image}`);
  };

  const fetch = TOOLCHAINS[language]?.fetch?.(containerPath(projectDir));
  if (fetch && cacheKey && !_fetched.has(`${language}:${cacheKey}`)) {
    const got = await inContainer(rt.bin, worktree, { ...step, ...fetch, network: true }, timeoutMs, hostRun);
    if (!got) return noContainer();
    // The project's own files decide what is downloaded, so this is their failure and not a way out.
    if (got.exitCode !== 0) return { ...got, ...isolated, output: `the dependencies could not be downloaded\n${got.output || ''}` };
    _fetched.add(`${language}:${cacheKey}`);
  }

  const r = await inContainer(rt.bin, worktree, { ...step, ...inside }, timeoutMs, hostRun, out);
  return r ? { ...r, ...isolated } : noContainer();
}

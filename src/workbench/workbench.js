import fs from 'node:fs';
import path from 'node:path';
import { BASE_BRANCH } from '../config.js';
import { projectRoots } from '../core/projectRoots.js';
import { buildCommandFor, parseCheckAll, toolMissing, whyNotRun } from '../iteration/langRunners.js';
import { createSandbox, git, removeWorktree, revParse, run } from '../sandbox/worktree.js';
import { languageOfSuite, runVerification } from '../sandbox/container.js';
import { bootInside } from './bootInside.js';
import { BOOT_ENV, healthPaths, serverIn, startHere } from './startServer.js';
import { buildInterface, checkScreen, dropBuilds, interfacesOf } from './looks.js';
import { checkAttacks } from './attacks.js';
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

/** The same on this machine. */
async function bootHere(sandboxRoot, server, paths) {
  const app = await startHere(sandboxRoot, server, { paths, env: BOOT_ENV });
  if (app.skipped) return { ok: false, ...app };
  app.stop();
  return { ...app.health, port: app.port, ms: app.ms, output: app.output() };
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
  const apps = interfacesOf(sandboxRoot).filter((a) => a.built).map((a) => a.dir);
  if (!apps.length) return { ok: true, skipped: true, detail: 'no interface that ISL knows how to build' };
  for (const app of apps) {
    const r = await buildInterface(sandboxRoot, app);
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

/** Whether it starts, and the only thing wrong is what somebody could do to it. */
export const onlyAttacks = (checks) => Object.entries(checks).filter(([, c]) => !c.ok && !c.skipped).map(([name]) => name).join() === 'attacks';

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
export async function verifyLocalExecution({ sandboxRoot, iterationId, signal, baseCommit = null, files = null } = {}) {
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
    if (files && checks.backend.ok && !checks.backend.skipped) {
      const attacked = await checkAttacks(sandboxRoot, { iterationId, baseCommit, files, signal });
      if (attacked) record('attacks', attacked);
    }
    record('services', await checkServices(sandboxRoot));
    record('frontend', await buildFrontend(sandboxRoot));
    if (files && checks.frontend.ok) record('screen', await checkScreen(sandboxRoot, { iterationId, baseCommit, files, signal }));
    record('build', await judged(compileProjects, sandboxRoot, { signal, baseCommit, failed: 'It does not compile' }));
  } finally {
    dropBuilds(sandboxRoot);
    // What the checks wrote is not part of the change, and the next stage of this copy would commit it.
    for (const f of (loose && untracked(sandboxRoot)) || []) {
      if (!loose.includes(f)) try { fs.rmSync(path.join(sandboxRoot, f), { recursive: true, force: true }); } catch { /* still held by the program just stopped */ }
    }
  }

  // Weighting reflects blast radius: a server that won't boot is total; a service that won't load is
  // severe; an interface that won't build is serious but contained. A project is judged only on what it has.
  const weights = { backend: 55, services: 25, frontend: 20, build: 25, screen: 20, attacks: 25 };
  let score = 0;
  let possible = 0;
  const failures = [];
  for (const [name, w] of Object.entries(weights)) {
    const c = checks[name];
    if (!c || c.skipped) continue; // Don't punish an iteration for a surface that isn't there.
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
    : onlyAttacks(checks) ? `The app runs, and an attack goes through — ${checks.attacks.detail}`
    : `The app does NOT run locally — ${failures.join(' · ')}`;

  emit('workbench.finished', { iterationId, score: normalised, ok, checked: possible > 0, summary, bootMs: checks.backend?.ok && !checks.backend.skipped ? checks.backend.ms ?? null : null });
  lg[ok ? 'info' : 'error'](summary, { runId: iterationId });

  return { score: normalised, ok, checked: possible > 0, summary, checks, failures };
}

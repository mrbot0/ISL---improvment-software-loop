import { runVerification } from '../sandbox/container.js';
import { run } from '../sandbox/worktree.js';

/**
 * STARTING A SERVER WHERE IT CANNOT TOUCH ANYTHING.
 *
 * The container has no network, so nobody outside can ask the server how it is. Who asks goes in with it: a few
 * lines, given to the interpreter on its command line and never written among the project's files, start the server,
 * ask for its health on the container's own loopback, and print one line of JSON with what they saw.
 */

const PORT = 4173; // nobody else is in there

/** Runs INSIDE the container, as text: it can use nothing of this file. */
async function driveNode(spec, load) {
  const { spawn } = load('node:child_process');
  const from = Date.now();
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  let output = '';
  let exited = null;
  const child = spawn('node', spec.args, { cwd: spec.cwd, env: { ...process.env, ...spec.env } });
  for (const s of [child.stdout, child.stderr]) s.on('data', (b) => { if (output.length < 8000) output += b; });
  child.on('exit', (code) => { exited = code ?? -1; });
  child.on('error', (e) => { output += e.message; exited = -1; });
  const ask = async (path, forMs) => {
    let error = 'never attempted';
    for (const until = Date.now() + forMs; Date.now() < until && exited === null; await pause(300)) {
      try { return { path, status: (await fetch(spec.base + path, { signal: AbortSignal.timeout(2500), redirect: 'manual' })).status }; } catch (e) { error = e.message; }
    }
    return { path, error };
  };
  let seen = await ask(spec.paths[0], 25000);
  for (const path of seen.status === 404 ? spec.paths.slice(1) : []) {
    const r = await ask(path, 2500);
    if (r.status && r.status !== 404) { seen = r; break; }
  }
  child.kill('SIGKILL');
  process.stdout.write('\n' + JSON.stringify({ ...seen, exited: seen.status ? null : exited, ms: Date.now() - from, output: output.slice(-2000) }) + '\n', () => process.exit(0));
}

/** The same, for an image that has Python and may not have Node. */
const DRIVE_PYTHON = `
import json, os, subprocess, sys, tempfile, time, urllib.error, urllib.request
spec = json.loads(sys.argv[1])
start = time.time()
log = tempfile.TemporaryFile()
child = subprocess.Popen([sys.executable] + spec["args"], cwd=spec["cwd"], env={**os.environ, **spec["env"]}, stdout=log, stderr=log)
class Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a): return None
opener = urllib.request.build_opener(Stay)
def ask(path, seconds):
    error = "never attempted"
    until = time.time() + seconds
    while time.time() < until and child.poll() is None:
        try: return {"path": path, "status": opener.open(spec["base"] + path, timeout=2.5).status}
        except urllib.error.HTTPError as e: return {"path": path, "status": e.code}
        except Exception as e: error = str(e)
        time.sleep(0.3)
    return {"path": path, "error": error}
seen = ask(spec["paths"][0], 25)
if seen.get("status") == 404:
    for path in spec["paths"][1:]:
        r = ask(path, 2.5)
        if r.get("status", 404) != 404:
            seen = r
            break
exited = None if seen.get("status") else child.poll()
if child.poll() is None: child.kill()
log.seek(0)
print()
print(json.dumps({**seen, "exited": exited, "ms": int((time.time() - start) * 1000), "output": log.read()[-2000:].decode("utf-8", "replace")}))
`;

/**
 * Start `server` in a container of its own. Where that cannot be done, `here` does it on this machine, unless the
 * project only allows isolated runs.
 *
 * @param {string} worktree
 * @param {{language:'javascript'|'python', dir:string, args:string[]}} server  `args` as the interpreter takes them, with paths relative to `dir`
 * @param {{paths:string[], env:object}} how
 * @param {() => Promise<object>} here
 */
export async function bootInside(worktree, server, { paths, env }, here) {
  const cwd = server.dir === '.' ? '/work' : `/work/${server.dir}`;
  const spec = JSON.stringify({ cwd, args: server.args, base: `http://127.0.0.1:${PORT}`, paths, env: { ...env, PORT: String(PORT) } });
  const python = server.language === 'python';
  const r = await runVerification({
    worktree,
    projectDir: server.dir,
    command: python ? 'python3' : 'node',
    args: python ? ['-c', DRIVE_PYTHON, spec] : ['-e', `(${driveNode})(JSON.parse(process.argv[1]), require)`, spec],
    language: server.language,
    timeoutMs: 90_000,
    here,
  }, run);
  if (!r.isolated) return r;
  const last = String(r.output || '').trim().split('\n').at(-1);
  try {
    const seen = JSON.parse(last);
    return { isolated: true, ok: !!seen.status, status: seen.status, path: seen.path, error: seen.error, crashed: seen.exited !== null, exitCode: seen.exited, output: seen.output, ms: seen.ms };
  } catch {
    return { isolated: true, ok: false, path: paths[0], error: 'the container ended without an answer', output: String(r.output || '').slice(-2000) };
  }
}
export { PORT as INSIDE_PORT, driveNode, DRIVE_PYTHON };

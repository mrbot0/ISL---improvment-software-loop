import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveBin } from './resolveBin.js';

/**
 * IS A CONTAINER ENGINE USABLE — asked once, asynchronously, for everybody.
 *
 * Two modules used to answer this on their own with `execFileSync('docker', ['info'])`. That call
 * talks to the daemon: measured at 8.1 seconds on a busy machine, and it ran on the event loop, so
 * for those seconds the server answered nobody — not the API, not the WebSocket, not even the
 * dashboard's own JavaScript files. `/api/health` triggered it every minute, and the Runtime page
 * on every poll. From the outside it looked like pages that load forever.
 *
 * `snapshot()` therefore never waits: it returns the last known answer and refreshes it in the
 * background. Code about to USE the engine awaits `current()`.
 */

const execFileP = promisify(execFile);

const CANDIDATES = [
  { runtime: 'docker', bin: 'docker' },
  { runtime: 'docker', bin: 'C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe' },
  { runtime: 'docker', bin: '/usr/local/bin/docker' },
  { runtime: 'docker', bin: '/usr/bin/docker' },
  { runtime: 'podman', bin: 'podman' },
];

// Generous on purpose: nobody is waiting for it, and a daemon that is merely slow must not be
// reported as absent — which is what the old 8-second limit did under load.
const PROBE_TIMEOUT_MS = 25_000;

const runInfo = async (bin) => {
  const { stdout } = await execFileP(bin, ['info', '--format', '{{.ServerVersion}}'], {
    encoding: 'utf8', timeout: PROBE_TIMEOUT_MS, windowsHide: true,
  });
  return stdout;
};

const isMissing = (err) => err?.code === 'ENOENT' || /ENOENT|not recognized|command not found/i.test(String(err?.stderr || err?.message || ''));

async function probe(run, resolve) {
  for (const { runtime, bin: name } of CANDIDATES) {
    const bin = resolve(name); // always an absolute path: see resolveBin.js
    if (!bin) continue;
    try {
      const version = String((await run(bin)) || '').trim();
      if (version) return { installed: true, running: true, runtime, bin, version, reason: null };
      return { installed: true, running: false, runtime, bin, version: null, reason: `${runtime} is installed but its daemon is not reachable` };
    } catch (err) {
      if (isMissing(err)) continue;
      const reason = err?.killed
        ? `${runtime} did not answer within ${PROBE_TIMEOUT_MS / 1000}s`
        : `${runtime} is installed but its daemon is not reachable`;
      return { installed: true, running: false, runtime, bin, version: null, reason };
    }
  }
  return { installed: false, running: false, runtime: null, bin: null, version: null, reason: 'no container runtime (docker or podman) is installed' };
}

/** Build a probe. The arguments exist for tests; the application uses the shared one below. */
export function createEngineProbe({ run = runInfo, resolve = resolveBin, ttlMs = 60_000, now = Date.now } = {}) {
  let last = null;
  let at = 0;
  let inflight = null;

  const refresh = () => {
    inflight ??= probe(run, resolve)
      .then((value) => { last = value; at = now(); return value; })
      .finally(() => { inflight = null; });
    return inflight;
  };

  const snapshot = () => {
    if (!last || now() - at > ttlMs) refresh().catch(() => {});
    return last ?? { installed: false, running: false, runtime: null, bin: null, version: null, pending: true, reason: 'still checking for a container runtime' };
  };

  // For code about to use the engine. A recent YES is reused — a dozen compose calls in a row must not
  // each pay for a probe — but a NO is always asked again: the operator may have just started it.
  const current = (maxAgeMs = 10_000) => (last?.running && now() - at <= maxAgeMs ? Promise.resolve(last) : refresh());

  return { refresh, snapshot, current };
}

const shared = createEngineProbe();
/** The last known answer, immediately. */
export const engineSnapshot = () => shared.snapshot();
let _fixed = null;
/** Tests describe an engine instead of needing one. */
export const setEngineForTests = (engine) => { _fixed = engine; };

/** A current answer. Await this before starting anything that needs the engine. */
export const currentEngine = async () => _fixed ?? shared.current();

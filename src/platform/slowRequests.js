import { monitorEventLoopDelay, performance } from 'node:perf_hooks';

/**
 * WHICH REQUESTS KEEP PEOPLE WAITING.
 *
 * Kept in memory, by the shape of the address and never by what was in it: `/api/files/read` and not which file. With
 * them the longest time the server did not answer at all, because a slow request is often one that waited for another.
 */
const SLOW_MS = 1000;
const KEEP = 100;
const recent = [];
const since = Date.now();
let answered = 0;

const pulse = monitorEventLoopDelay({ resolution: 20 });
pulse.enable();

/** `/api/iterations/42/diff` and `/api/iterations/43/diff` are the same request. */
const shapeOf = (req) => (typeof req.route?.path === 'string' ? req.route.path : req.path.replace(/\/\d+(?=\/|$)/g, '/:id').split('/').slice(0, 5).join('/'));

export function timeRequests(req, res, next) {
  if (!req.path.startsWith('/api/')) return next();
  const start = performance.now();
  res.once('close', () => {
    answered++;
    const ms = performance.now() - start;
    // Closed and not finished: who asked got tired of waiting, and that counts. A conversation or a log that is followed stays open on purpose.
    if (ms < SLOW_MS || /event-stream|ndjson/.test(String(res.getHeader('content-type')))) return;
    recent.push({ at: Date.now(), method: req.method, route: shapeOf(req), ms: Math.round(ms), status: res.statusCode });
    if (recent.length > KEEP) recent.shift();
  });
  next();
}

/** The slow requests grouped by route, the one that cost most first. */
export function slowRequests() {
  const routes = new Map();
  for (const r of recent) {
    const key = `${r.method} ${r.route}`;
    const known = routes.get(key) ?? { method: r.method, route: r.route, times: 0, slowestMs: 0, totalMs: 0, lastAt: 0 };
    known.times++;
    known.totalMs += r.ms;
    known.slowestMs = Math.max(known.slowestMs, r.ms);
    known.lastAt = r.at;
    routes.set(key, known);
  }
  return {
    since, answered, slow: recent.length, slowMs: SLOW_MS,
    longestStallMs: Number.isFinite(pulse.max) ? Math.round(pulse.max / 1e6) : 0,
    routes: [...routes.values()].sort((a, b) => b.totalMs - a.totalMs).slice(0, 20).map(({ totalMs, ...r }) => ({ ...r, averageMs: Math.round(totalMs / r.times) })),
  };
}

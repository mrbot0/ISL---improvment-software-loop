import { deployStatus } from '../iteration/promote.js';
import { listDeployments } from './dora.js';

/** Where the releases are: what waits, what stops it, what is being watched after going out, and what went wrong. */
const WEEKS = 4;
export function releaseState(now = Date.now()) {
  let next = null;
  try { next = deployStatus(); } catch { /* not a repository, or no work branch yet */ }
  let past = [];
  try { past = listDeployments(50); } catch { /* no project open */ }
  const watched = past.find((d) => d.bakeStatus === 'watching' && d.bakeUntil > now) || null;
  const broken = past.find((d) => d.bakeStatus === 'breached' && !d.resolvedAt) || null;
  return {
    waiting: next?.ahead ?? 0,
    canGo: !!next?.canPromote,
    blocked: next && !next.canPromote && next.ahead ? next.blockedReason || null : null,
    lastAt: past[0]?.ts ?? null,
    perWeek: Math.round((past.filter((d) => d.ts > now - WEEKS * 7 * 86_400_000).length / WEEKS) * 10) / 10,
    watched: watched && { id: watched.id, until: watched.bakeUntil, commits: watched.commits },
    broken: broken && { id: broken.id, why: broken.breachReason, at: broken.ts },
    past: past.slice(0, 12).map((d) => ({ id: d.id, t: d.ts, commits: d.commits, how: d.bakeStatus, why: d.breachReason ?? null })),
  };
}

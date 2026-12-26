/** What more than one manager needs: waiting for a burst of events to end, and reading the others before concluding. */

/** At most once every `ms`: a run emits hundreds of events, and a brief is worth writing once. */
export function debounced(fn, ms = 400) {
  let t = null;
  return () => {
    if (t) return;
    t = setTimeout(() => { t = null; fn(); }, ms);
    t.unref?.();
  };
}

/** A run stopped by a person, or cut short by a restart, is not a failure of the fleet. */
export const stoppedOnPurpose = (e) => (e?.failure ? e.failure.kind === 'interruption' : /\b(?:interrupted|aborted|cancelled by operator)\b/i.test(e?.error || ''));
export const short = (s, n = 120) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s || '');
export const open = (page) => ({ do: 'open', page });

/*
 * THE STATE DECIDES, THE MAIL ADDS THE DETAIL.
 *
 * `peerConcerns()` reads what the others say NOW: when a peer leaves the alarm it is no longer there. The mail keeps a
 * message until twenty others push it out, and nobody ever writes "all clear": a blocker of half an hour ago would
 * silence somebody else's alarm long after it was solved. So a peer counts only while it is in alarm, and the mail is
 * for what a brief does not carry. `brief.peerContext` is no use for deciding: it is what was published the time
 * before.
 */
const inAlarm = (mgr, name) => { try { return (mgr.peerConcerns() || []).find((p) => p?.name === name && p.status === 'alert') ?? null; } catch { return null; } };
function lastFrom(mgr, from, kind, match = () => true) {
  try { return mgr.inbox({ kind, limit: 8 }).filter((m) => m.from === from && match(m)).at(-1) ?? null; } catch { return null; }
}

/**
 * The one alarm that empties everybody else's figures of meaning: the application does not start. Changes that fail
 * their checks on a program that does not run say nothing about who wrote them. While Workbench is `acting` the start
 * has been repaired, which is the opposite of a blocker.
 */
export function bootBlocker(mgr) {
  const now = inAlarm(mgr, 'Workbench');
  if (!now) return null;
  return { from: 'Workbench', headline: now.headline || 'the application does not start', detail: lastFrom(mgr, 'Workbench', 'blocker')?.payload?.detail || now.recommendation || '' };
}

/** Runs that fail one after the other. Operations is in alarm also when too much waits for a review: only its message tells which. */
export function failureStreak(mgr) {
  const now = inAlarm(mgr, 'Operations');
  const said = now && lastFrom(mgr, 'Operations', 'decision', (m) => m.payload?.action === 'error_streak');
  return said ? { from: 'Operations', headline: now.headline || '', streak: Number(said.payload.streak) || null } : null;
}

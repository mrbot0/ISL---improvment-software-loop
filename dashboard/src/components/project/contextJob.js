import { useEffect } from 'react';
import { api } from '../../api.js';

/**
 * A job of the context (build, read, check) goes on after the server has answered, and there is no address
 * to ask whether it is over. The end shows in three ways, whichever comes first: the event the job sends,
 * what a build always rewrites, and a limit for when neither arrives.
 */
const JOBS = {
  build: { start: () => api.contextBuild(true), event: 'context.built', minutes: 10 },
  ingest: { start: () => api.contextIngest(), event: null, minutes: 1 },
  verify: { start: () => api.contextVerify(), event: 'docs.verified', minutes: 5 },
};

/** A build writes the profile and replaces the questions last, so their identity changes when it is done. */
const written = (context) => `${context?.profile?.updatedAt ?? ''}|${(context?.questions || []).map((q) => q.id).join()}`;

/** Starts a job. Resolves to what is needed to notice its end, and whether it was already going. */
export async function startJob(kind, context, events) {
  const job = { kind, before: context ? written(context) : null, after: (events || []).reduce((max, e) => Math.max(max, e.ts || 0), 0) };
  const answer = await JOBS[kind].start();
  return { job, busy: !!answer?.busy };
}

/** Why the last check of this kind stopped before the end, if it did. */
export const cutShort = (events, type) => (events || []).findLast((e) => e.type === type)?.incomplete || null;

export function useJobEnd(job, context, events, onEnd) {
  const over = !!job && (
    (job.kind === 'build' && job.before !== null && written(context) !== job.before)
    || (!!JOBS[job.kind].event && (events || []).some((e) => e.type === JOBS[job.kind].event && e.ts > job.after))
  );
  useEffect(() => { if (over) onEnd(); }, [over]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!job) return undefined;
    const limit = setTimeout(onEnd, JOBS[job.kind].minutes * 60_000);
    return () => clearTimeout(limit);
  }, [job]); // eslint-disable-line react-hooks/exhaustive-deps
}

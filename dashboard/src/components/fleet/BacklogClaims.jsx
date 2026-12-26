import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { t as tr } from '../../i18n.js';

/**
 * Work reserved by runs that never gave it back.
 *
 * A run reserves what it is about to do and frees it when it ends; one that is interrupted does not.
 * The planner only picks what is free, so every interruption leaves it with less to choose from, while
 * the entries read as "in progress". `backlog` is here only to look again when the backlog changes.
 */
export default function BacklogClaims({ backlog, toast, onChanged }) {
  const { data, error, refetch } = useResource('backlog-claims', () => api.backlogClaims(), { interval: SAFETY_NET_MS });
  const [busy, setBusy] = useState(false);
  useEffect(() => { refetch(); }, [backlog, refetch]);

  if (error) return <p role="alert" className="text-[12px] text-amber-300">{tr('Could not check for entries left behind by an interrupted run: {why}', { why: error.message })}</p>;
  // While a run is working its reservations are real, and the server refuses to touch them.
  if (!data?.total || data.running) return null;

  const left = (data.selectable?.features ?? 0) + (data.selectable?.functions ?? 0);
  const giveBack = async () => {
    setBusy(true);
    try {
      const r = await api.reclaimBacklog();
      toast?.(r.released === 1 ? tr('1 entry can be picked again') : tr('{n} entries can be picked again', { n: r.released }), { type: 'success' });
      refetch();
      onChanged();
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card flex flex-wrap items-center gap-3 border-amber-900/50 px-4 py-3 text-[12px]">
      <div className="min-w-0 flex-1 basis-72">
        <h3 className="text-[13px] font-medium text-amber-300">{data.total === 1 ? tr('1 entry is stuck') : tr('{n} entries are stuck', { n: data.total })}</h3>
        <p className="mt-0.5 leading-relaxed text-slate-400">
          {tr('A run was interrupted while working on them, so no agent can pick them any more.')}{' '}
          {left === 1 ? tr('Only 1 other is free to be picked.') : tr('{n} others are free to be picked.', { n: left })}
        </p>
      </div>
      <button type="button" className="btn-primary" disabled={busy} onClick={giveBack}>{tr('Make them available again')}</button>
    </section>
  );
}

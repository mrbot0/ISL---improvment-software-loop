import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import { Resource } from '../components/Resource.jsx';
import { Empty, PageHeader, Spinner } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import Chips from '../components/runs/Chips.jsx';
import ProblemRun from '../components/runs/ProblemRun.jsx';
import Stale from '../components/runs/Stale.jsx';
import { nRuns } from '../components/runs/words.js';
import { t as tr } from '../i18n.js';

const FILTERS = [
  { id: '', label: 'All' },
  { id: 'error', label: 'In error' },
  { id: 'interrupted', label: 'Interrupted' },
  { id: 'empty', label: 'No changes' },
  { id: 'rolled_back', label: 'Rolled back' },
];

/** The runs that ended badly, to restart or to take off the list. */
export default function Runs({ toast }) {
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, confirmUI] = useConfirm();
  const res = useResource(`runs:${filter || 'all'}`, () => api.problemRuns(filter || undefined), { interval: SAFETY_NET_MS });
  const { data, refetch } = res;

  const act = async (fn, done) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r?.busy) toast?.(tr('A run is already going. Try again when it ends.'), { type: 'warn' });
      else toast?.(done, { type: 'success' });
      await refetch();
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <div className="mx-auto max-w-4xl"><Resource {...res} rows={4} emptyTitle={tr('No runs yet')} /></div>;

  // Changing the filter leaves the previous answer here until the new one arrives.
  const runs = (data.runs || []).filter((r) => !filter || r.status === filter);
  const total = data.count ?? runs.length;
  const restartable = runs.filter((r) => r.failure);
  const blocked = busy || data.busy;

  // Only what is on screen. Without a list the server restarts every run it can, whatever the filter says.
  const restartAll = async () => {
    const ids = restartable.map((r) => r.id);
    const title = ids.length === 1 ? tr('Restart 1 run?') : tr('Restart {n} runs?', { n: ids.length });
    if (await confirm({ title, message: tr('They run one after the other, and each one uses the model again. It can take hours.'), confirmLabel: tr('Restart them'), tone: 'primary' })) {
      act(() => api.restartAllRuns(ids), ids.length === 1 ? tr('1 run is queued to restart') : tr('{n} runs are queued to restart', { n: ids.length }));
    }
  };
  const clearAll = async () => {
    const title = total === 1 ? tr('Clear 1 run?') : tr('Clear {n} runs?', { n: total });
    if (await confirm({ title, message: tr('This empties the whole list, also what the filter hides. The runs stay in the history.'), confirmLabel: tr('Clear the list') })) {
      act(() => api.dismissAllRuns(), tr('The list is empty'));
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      {confirmUI}
      <PageHeader title={tr('Runs that ended badly')} subtitle={total > 0 ? nRuns(total) : undefined}>
        {data.busy && <span className="flex items-center gap-1.5 text-[12px] text-sky-300"><Spinner /> {tr('A run is going')}</span>}
        {total > 0 && <button type="button" disabled={busy} onClick={clearAll} className="btn-ghost">{tr('Clear the list')}</button>}
        {restartable.length > 1 && (
          <button type="button" disabled={blocked} onClick={restartAll} className="btn-primary"><Icon name="restart" /> {tr('Restart these {n}', { n: restartable.length })}</button>
        )}
      </PageHeader>
      <Stale {...res} />
      <Chips label={tr('Filter')} value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ id: f.id, label: tr(f.label) }))} />

      {runs.length ? (
        <ul className="space-y-2">
          {runs.map((r) => (
            <ProblemRun
              key={r.id}
              run={r}
              busy={blocked}
              onRestart={({ id }) => act(() => api.controlRestart(id), tr('Restarting #{id}', { id }))}
              onClear={({ id }) => act(() => api.dismissRun(id), tr('Run #{id} is off the list', { id }))}
            />
          ))}
        </ul>
      ) : filter && total > 0 ? (
        <Empty icon="search" title={tr('No run matches')} hint={tr('Change the filter to see the others.')} />
      ) : (
        <Empty icon="check" title={tr('No run ended badly')} hint={tr('A run that breaks, is interrupted or changes nothing shows up here, with the reason and a way to restart it.')} />
      )}
    </div>
  );
}

import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import AddEntry from '../components/fleet/AddEntry.jsx';
import BacklogClaims from '../components/fleet/BacklogClaims.jsx';
import BacklogEntries from '../components/fleet/BacklogEntries.jsx';
import BacklogGoal from '../components/fleet/BacklogGoal.jsx';
import BacklogHotspots from '../components/fleet/BacklogHotspots.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import Icon from '../components/Icon.jsx';
import Menu, { MenuItem } from '../components/Menu.jsx';
import { Resource } from '../components/Resource.jsx';
import { PageHeader, Spinner } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

/** What the agents will work on, in order, and everything a person can do about it. */
export default function Backlog({ toast }) {
  const res = useResource('backlog', api.backlog, { interval: SAFETY_NET_MS });
  const { data, refetch } = res;
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(null); // what is being done, in words
  const [confirm, confirmUI] = useConfirm();
  const entries = data?.features?.all || [];
  const areas = [...new Set(entries.map((f) => f.area).filter(Boolean))].sort();

  const attempt = async (fn) => {
    try {
      await fn();
      refetch();
      return true;
    } catch (e) {
      toast?.(e.message, { type: 'error' });
      return false;
    }
  };
  const long = async (label, fn) => {
    setBusy(label);
    await attempt(fn);
    setBusy(null);
  };

  const add = (entry) => attempt(async () => {
    // The server keeps one entry per title and answers with the old one, which would look like a success.
    if (entries.some((f) => f.title === entry.title)) throw new Error(tr('There is already an entry with this title'));
    await api.addFeature(entry);
    toast?.(tr('Added to the backlog'), { type: 'success' });
  });
  const update = (id, patch) => attempt(() => api.updateFeature(id, patch));
  const undoOf = (answer) => (answer?.undo ? () => api.undo(answer.undo).then(refetch) : null);
  const remove = (f) => attempt(async () => {
    const answer = await api.deleteFeature(f.id);
    toast?.(tr('Deleted: "{title}"', { title: f.title }), { type: 'success', undo: undoOf(answer) });
  });
  const updateMany = (ids, patch) => attempt(async () => {
    const answer = await api.updateFeatures(ids, patch);
    toast?.(answer.changed === 1 ? tr('1 entry changed') : tr('{n} entries changed', { n: answer.changed }), { type: 'success', undo: undoOf(answer) });
  });

  const research = () => long(tr('Looking for ideas online'), async () => {
    const r = await api.research();
    toast?.(r?.busy ? tr('It is already looking for ideas online') : tr('Looking for ideas online. They show up here in a minute or two.'), { type: 'info' });
  });
  const survey = () => long(tr('Reading the code'), async () => {
    const { added = 0 } = await api.surveyBacklog();
    toast?.(added === 1 ? tr('1 entry added') : tr('{n} entries added', { n: added }), { type: 'success' });
  });
  const dedup = () => long(tr('Looking for duplicates'), async () => {
    const d = await api.backlogDuplicates();
    if (!d.count) { toast?.(tr('There are no duplicates'), { type: 'info' }); return; }
    const message = (
      <>
        {tr('The weaker entry of each pair is put aside. You can bring it back at any time.')}
        {d.pairs.slice(0, 5).map((p) => <span key={`${p.keep.id}-${p.drop.id}`} className="mt-2 block break-words">{tr('"{drop}" goes aside, "{keep}" stays', { drop: p.drop.title, keep: p.keep.title })}</span>)}
        {d.count > 5 && <span className="mt-2 block">{tr('And {n} more.', { n: d.count - 5 })}</span>}
      </>
    );
    if (!await confirm({ title: d.count === 1 ? tr('Put 1 duplicate aside?') : tr('Put {n} duplicates aside?', { n: d.count }), message, confirmLabel: tr('Put aside'), tone: 'primary' })) return;
    const r = await api.dedupBacklog();
    toast?.(r.deferred === 1 ? tr('1 duplicate put aside') : tr('{n} duplicates put aside', { n: r.deferred }), { type: 'success' });
  });
  const rebuild = async () => {
    const waiting = data.features.counts?.pending ?? 0;
    const message = waiting === 1
      ? tr('The entry still to do is deleted, then ISL reads the code and writes a new list. What a person added stays, and so does everything already done.')
      : tr('The {n} entries still to do are deleted, then ISL reads the code and writes a new list. What a person added stays, and so does everything already done.', { n: waiting });
    if (!await confirm({ title: tr('Start the backlog over?'), message, confirmLabel: tr('Start over') })) return;
    await long(tr('Reading the code'), async () => {
      const r = await api.resetBacklog({ resurvey: true, release: true });
      if (r.surveyed?.error) throw new Error(tr('The old entries are gone, but the code could not be read again: {why}', { why: r.surveyed.error }));
      toast?.(tr('Entries removed: {removed}. New ones: {added}.', { removed: r.removed, added: r.surveyed?.added ?? 0 }), { type: 'success' });
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {confirmUI}
      <PageHeader title={tr('Backlog')} subtitle={tr('What the agents will work on next. The higher the priority, the sooner they take it.')}>
        {busy && <span role="status" className="flex items-center gap-1.5 text-[12px] text-slate-400"><Spinner /> {busy}</span>}
        <button type="button" className="btn-primary" aria-expanded={adding} onClick={() => setAdding((v) => !v)}><Icon name="plus" /> {tr('Add an entry')}</button>
        <Menu trigger={<Icon name="more" />} label={tr('Other ways to fill or tidy the backlog')} align="right" panelClass="w-80" disabled={!!busy || !data}>
          {(close) => {
            const item = (fn) => () => { close(); fn(); };
            return (
              <>
                <MenuItem icon="search" label={tr('Look for work in the code')} hint={tr('Reads the files and adds what it finds. It takes about a minute.')} onClick={item(survey)} />
                <MenuItem icon="globe" label={tr('Look for ideas online')} hint={tr('Searches for what similar projects do.')} onClick={item(research)} />
                <MenuItem icon="compare" label={tr('Put duplicates aside')} hint={tr('Shows them to you before doing anything.')} onClick={item(dedup)} />
                <MenuItem icon="undo" tone="danger" label={tr('Start the backlog over')} hint={tr('Deletes what is still to do and reads the code again.')} onClick={item(rebuild)} />
              </>
            );
          }}
        </Menu>
      </PageHeader>

      {adding && <AddEntry areas={areas} onAdd={add} onDone={refetch} onClose={() => setAdding(false)} toast={toast} />}
      <BacklogGoal areas={areas} toast={toast} />
      <Resource {...res} rows={6}>
        {(d) => (
          <>
            <BacklogClaims backlog={d} toast={toast} onChanged={refetch} />
            <BacklogEntries features={d.features} areas={areas} onUpdate={update} onUpdateMany={updateMany} onDelete={remove} />
            <BacklogHotspots functions={d.functions} />
          </>
        )}
      </Resource>
    </div>
  );
}

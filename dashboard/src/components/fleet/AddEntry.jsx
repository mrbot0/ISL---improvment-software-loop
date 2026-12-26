import { useId, useState } from 'react';
import Chips from '../runs/Chips.jsx';
import FromError from './FromError.jsx';
import UpgradeEntry from './UpgradeEntry.jsx';
import { t as tr } from '../../i18n.js';

/** Three ways to give the agents work: in words, with an error that happened, or with a version to move to. */
export default function AddEntry({ areas, onAdd, onDone, onClose, toast }) {
  const [kind, setKind] = useState('words');
  return (
    <section className="card space-y-3 p-4 text-[12px] text-slate-400" aria-label={tr('Add an entry')}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-[13px] font-medium text-slate-200">{tr('Add an entry')}</h3>
        <Chips label={tr('What it starts from')} value={kind} onChange={setKind} options={[{ id: 'words', label: tr('Something to do') }, { id: 'error', label: tr('An error that happened') }, { id: 'upgrade', label: tr('A new version of a library') }]} />
      </div>
      {kind === 'words' && <InWords areas={areas} onAdd={onAdd} onClose={onClose} />}
      {kind === 'error' && <FromError onDone={onDone} onClose={onClose} toast={toast} />}
      {kind === 'upgrade' && <UpgradeEntry onDone={onDone} onClose={onClose} toast={toast} />}
    </section>
  );
}

/** Something the operator wants done. `onAdd` answers whether it was taken, so a refusal keeps the text. */
function InWords({ areas, onAdd, onClose }) {
  const [form, setForm] = useState({ title: '', description: '', area: '', priority: 60 });
  const [busy, setBusy] = useState(false);
  const list = useId();
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const done = await onAdd({ title: form.title.trim(), description: form.description.trim(), area: form.area.trim() || null, priority: Math.min(100, Math.max(1, Number(form.priority) || 60)) });
    setBusy(false);
    if (done) onClose();
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block">
        {tr('What should be done?')}
        <input autoFocus required maxLength={160} className="input mt-1" value={form.title} onChange={set('title')} placeholder={tr('For example: explain what went wrong when saving fails')} />
      </label>
      <label className="block">
        {tr('Details that help the agents, such as the files or the result you expect (optional)')}
        <textarea rows={3} className="input mt-1 resize-y" value={form.description} onChange={set('description')} />
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-40">
          {tr('Part of the project (optional)')}
          <input className="input mt-1" list={list} value={form.area} onChange={set('area')} />
          <datalist id={list}>{areas.map((a) => <option key={a} value={a} />)}</datalist>
        </label>
        <label>
          {tr('Priority, from 1 to 100')}
          <input type="number" min="1" max="100" required className="input mt-1 w-24" value={form.priority} onChange={set('priority')} />
        </label>
        <div className="flex-1" />
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || !form.title.trim()}>{tr('Add')}</button>
      </div>
    </form>
  );
}

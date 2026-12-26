import { useId, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import { t as tr } from '../../i18n.js';

/** Move a library to a new version, in stages that each leave the program working. */
export default function UpgradeEntry({ onDone, onClose, toast }) {
  const res = useResource('libraries', api.libraries);
  const [form, setForm] = useState({ library: '', to: '', note: '' });
  const [busy, setBusy] = useState(false);
  const list = useId();
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const made = await api.planUpgrade(form);
      toast?.(tr('Added to the backlog in {n} stages. The library is named in {files} files.', { n: made.stages.length, files: made.files }), { type: 'success' });
      onDone();
      onClose();
    } catch (err) {
      toast?.(err.message, { type: 'error' });
    } finally { setBusy(false); }
  };

  return (
    <Resource {...res} rows={3} isEmpty={(d) => !d.libraries.length} empty={<p className="text-slate-500">{tr('No library is declared by this project, or ISL cannot read the file that declares them.')}</p>}>
      {(d) => {
        const chosen = d.libraries.find((l) => l.name === form.library);
        return (
          <form onSubmit={submit} className="space-y-3">
            <div className="flex flex-wrap gap-3">
              <label className="min-w-0 flex-1 basis-52">
                {tr('Library or framework')}
                <input autoFocus required className="input mt-1" list={list} value={form.library} onChange={set('library')} />
                <datalist id={list}>{d.libraries.map((l) => <option key={l.name} value={l.name}>{l.version || ''}</option>)}</datalist>
                {chosen && <span className="mt-1 block text-slate-500">{chosen.version ? tr('This project uses {version}', { version: chosen.version }) : tr('The version in use is not written')}</span>}
              </label>
              <label>
                {tr('New version (optional)')}
                <input className="input mt-1 w-40" value={form.to} onChange={set('to')} placeholder={tr('the last one')} />
              </label>
            </div>
            <label className="block">
              {tr('What to be careful about (optional)')}
              <input maxLength={1000} className="input mt-1" value={form.note} onChange={set('note')} />
            </label>
            <p className="leading-relaxed text-slate-500">{tr('It is done in three stages, each one with the program working: first the code that works with both versions, then the version, then what is left behind.')}</p>
            <div className="flex justify-end gap-3">
              <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
              <button type="submit" className="btn-primary" disabled={busy || !chosen}>{tr('Plan the move')}</button>
            </div>
          </form>
        );
      }}
    </Resource>
  );
}

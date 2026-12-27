import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import Overlay from './Overlay.jsx';
import { t as tr } from '../../i18n.js';

/** An agent for something only this project needs. How agents work stays the same for all of them. */
export default function NewAgent({ onClose, onCreated, toast }) {
  const scope = useResource('scope', api.scope);
  const [form, setForm] = useState({ name: '', description: '', theme: 'backend', include: '', instructions: '' });
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const ready = form.name.trim().length > 1 && form.description.trim() && form.instructions.trim().length >= 40;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const agent = await api.createAgent({ ...form, include: form.include.split(/[\n,]/).map((g) => g.trim()).filter(Boolean) });
      toast?.(tr('{name} is one of the agents now', { name: agent.name }), { type: 'success' });
      onCreated(agent);
    } catch (err) {
      toast?.(err.message, { type: 'error' });
      setBusy(false);
    }
  };

  return (
    <Overlay side label={tr('New agent')} onClose={onClose}>
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col text-[12px] text-slate-400">
        <header className="border-b border-ink-800 px-5 py-4">
          <h2 className="text-[13px] font-semibold text-white">{tr('New agent')}</h2>
          <p className="mt-1 leading-relaxed">{tr('For something this project needs and no agent looks at. It works by the same rules as the others: one small change at a time, tested and reviewed.')}</p>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <label className="block">
            {tr('Name')}
            <input required maxLength={60} className="input mt-1" value={form.name} onChange={set('name')} placeholder={tr('For example: Payments keeper')} />
          </label>
          <label className="block">
            {tr('What it is for, in one line')}
            <input required maxLength={200} className="input mt-1" value={form.description} onChange={set('description')} />
            <span className="mt-1 block text-slate-500">{tr('The plan of each run reads this line to decide which work to give it.')}</span>
          </label>
          <Resource {...scope} rows={1}>
            {(d) => (
              <label className="block">
                {tr('Kind of work')}
                <select className="input mt-1" value={form.theme} onChange={set('theme')}>{Object.entries(d.themes).map(([k, t]) => <option key={k} value={k}>{tr(t.label)}</option>)}</select>
              </label>
            )}
          </Resource>
          <label className="block">
            {tr('Files it looks after, one per line (optional)')}
            <textarea rows={3} spellCheck={false} className="input mt-1 resize-y font-mono text-[12px]" value={form.include} onChange={set('include')} placeholder="src/payments/**" />
          </label>
          <label className="block">
            {tr('Instructions: what to look for, what a good change is, when it is wrong')}
            <textarea required rows={12} maxLength={20000} className="input mt-1 resize-y leading-relaxed" value={form.instructions} onChange={set('instructions')} />
          </label>
        </div>
        <footer className="flex justify-end gap-3 border-t border-ink-800 px-5 py-3">
          <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
          <button type="submit" className="btn-primary" disabled={busy || !ready}>{tr('Add the agent')}</button>
        </footer>
      </form>
    </Overlay>
  );
}

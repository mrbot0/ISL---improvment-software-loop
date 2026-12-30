import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import Overlay from './Overlay.jsx';
import { t as tr } from '../../i18n.js';
import { nameOfACopy } from '../../words.js';
import { say } from '../../serverText.js';

const EMPTY = { name: '', description: '', theme: 'backend', include: '', instructions: '' };

/** An agent for something only this project needs. How agents work stays the same for all of them. `from` is the one it starts from. */
export default function NewAgent({ from, names, onClose, ...rest }) {
  const title = from ? tr('Duplicate {name}', { name: from.name }) : tr('New agent');
  return (
    <Overlay side label={title} onClose={onClose}>
      <header className="border-b border-ink-800 px-5 py-4">
        <h2 className="text-lead font-semibold text-white">{title}</h2>
        <p className="mt-1 text-body leading-relaxed text-slate-400">{from ? tr('A new agent that starts from this one, with the same skills. What you change here does not touch the first.') : tr('For something this project needs and no agent looks at. It works by the same rules as the others: one small change at a time, tested and reviewed.')}</p>
      </header>
      {from ? <Copy {...{ from, names, onClose, ...rest }} /> : <Form start={EMPTY} onClose={onClose} {...rest} />}
    </Overlay>
  );
}

function Copy({ from, names, ...rest }) {
  const res = useResource(`agent-copy:${from.id}`, () => api.agentToCopy(from.id));
  return <Resource {...res} rows={6}>{(d) => <Form from={from.id} start={{ ...d, name: nameOfACopy(d.name, names), description: say(d.description), include: d.include.join('\n') }} {...rest} />}</Resource>;
}

function Form({ from, start, onClose, onCreated, toast }) {
  const scope = useResource('scope', api.scope);
  const [form, setForm] = useState(start);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const agent = await api.createAgent({ ...form, ...(from && { from }), include: form.include.split(/[\n,]/).map((g) => g.trim()).filter(Boolean) });
      toast?.(tr('{name} is one of the agents now', { name: agent.name }), { type: 'success' });
      onCreated(agent);
    } catch (err) {
      toast?.(err.message, { type: 'error' });
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col text-body text-slate-400">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <label className="block">
          {tr('Name')}
          <input required minLength={2} maxLength={60} className="input mt-1" value={form.name} onChange={set('name')} placeholder={tr('For example: Payments keeper')} />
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
          <textarea rows={3} spellCheck={false} className="input mt-1 resize-y font-mono text-body" value={form.include} onChange={set('include')} placeholder="src/payments/**" />
        </label>
        <label className="block">
          {tr('Instructions: what to look for, what a good change is, when it is wrong')}
          <textarea required rows={12} minLength={40} maxLength={20000} className="input mt-1 resize-y leading-relaxed" value={form.instructions} onChange={set('instructions')} />
        </label>
      </div>
      <footer className="flex justify-end gap-3 border-t border-ink-800 px-5 py-3">
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy}>{tr('Add the agent')}</button>
      </footer>
    </form>
  );
}

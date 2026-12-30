import { useState } from 'react';
import { useWhenChanged } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { tradeOf } from './trades.js';
import Edits from '../Edits.jsx';

const lines = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const formOf = (agent) => ({
  objective: agent.objective || '',
  include: agent.scope.include.join('\n'),
  exclude: agent.scope.exclude.join('\n'),
  maxProposals: agent.maxProposals ?? 1,
  maxTokens: agent.maxTokens ?? '',
});

/** What an agent is after and which files it may touch. `onSave` answers whether it was saved. */
export default function ScopeEditor({ agent, onSave }) {
  const writes = tradeOf(agent) === 'writes'; // the others touch no file and propose nothing
  const saved = JSON.stringify(formOf(agent));
  const [form, setForm] = useState(() => JSON.parse(saved));
  const [busy, setBusy] = useState(false);
  // By content, not by object: the agents are read again at every event, and starting over each time
  // threw away what the operator was typing.
  useWhenChanged(saved, () => setForm(JSON.parse(saved)));

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const dirty = JSON.stringify(form) !== saved;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    await onSave({
      objective: form.objective,
      maxProposals: Math.min(5, Math.max(1, Number(form.maxProposals) || 1)),
      maxTokens: form.maxTokens === '' ? null : Number(form.maxTokens),
      scope: { include: lines(form.include), exclude: lines(form.exclude) },
    });
    setBusy(false);
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <Field label={tr('Objective')}>
        <textarea rows={3} value={form.objective} onChange={set('objective')} className="input resize-y text-body" />
      </Field>
      {writes && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tr('Files it may touch')} hint={tr('One pattern per line, for example src/**')}>
            <textarea rows={3} value={form.include} onChange={set('include')} className="input resize-y font-mono text-note" spellCheck={false} />
          </Field>
          <Field label={tr('Files it must leave alone')} hint={tr('One pattern per line. They win over the others.')}>
            <textarea rows={3} value={form.exclude} onChange={set('exclude')} className="input resize-y font-mono text-note" spellCheck={false} />
          </Field>
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        {writes && (
          <Field label={tr('Proposals per run, at most')}>
            <input type="number" min="1" max="5" value={form.maxProposals} onChange={set('maxProposals')} className="input w-24 py-1" />
          </Field>
        )}
        <Field label={tr('Tokens for one job, at most')} hint={tr('Empty: four times what it usually needs.')}>
          <input type="number" min="10000" step="1000" value={form.maxTokens} onChange={set('maxTokens')} placeholder={tr('worked out')} className="input w-36 py-1" />
        </Field>
        <button type="submit" className="btn-ghost" disabled={busy || !dirty}>{dirty ? tr('Save') : tr('Saved')}</button>
        <Edits dirty={dirty} about={`agent:${agent.id}`} parts={['objective', 'maxProposals', 'maxTokens', 'scope']} onUndo={() => setForm(JSON.parse(saved))} />
      </div>
    </form>
  );
}

const Field = ({ label, hint, children }) => (
  <label className="block">
    <span className="mb-1 block text-body text-slate-400">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-note text-slate-500">{hint}</span>}
  </label>
);

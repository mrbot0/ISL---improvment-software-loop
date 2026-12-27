import { useState } from 'react';
import { api } from '../../api.js';
import { t as tr } from '../../i18n.js';

/** Paste an error: it becomes the first thing the agent that looks for causes works on. */
export default function FromError({ onDone, onClose, toast }) {
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const made = await api.repairFromError({ error, note });
      const where = made.places.map((p) => p.file).filter((f, i, all) => all.indexOf(f) === i);
      toast?.(made.known ? tr('This error is already in the backlog')
        : where.length ? tr('Added to the backlog. It goes through {files}.', { files: where.slice(0, 3).join(', ') }) : tr('Added to the backlog. It names no file of this project, so finding the cause may take longer.'), { type: made.known ? 'info' : 'success' });
      onDone();
      onClose();
    } catch (err) {
      toast?.(err.message, { type: 'error' });
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <label className="block">
        {tr('The whole error, with the lines that say where it happened')}
        <textarea autoFocus required rows={8} maxLength={12000} spellCheck={false} className="input mt-1 resize-y font-mono text-[12px]" value={error} onChange={(e) => setError(e.target.value)} />
      </label>
      <label className="block">
        {tr('What you were doing when it happened (optional)')}
        <input maxLength={1000} className="input mt-1" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className="leading-relaxed text-slate-500">{tr('The agent looks for the cause, shows it with a test that fails, then corrects it. Passwords and keys in the text are removed before it is saved.')}</p>
      <div className="flex justify-end gap-3">
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || error.trim().length < 15}>{tr('Look for the cause')}</button>
      </div>
    </form>
  );
}

import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import Icon from './Icon.jsx';
import { useToast } from './Toast.jsx';
import { Spinner } from './ui.jsx';
import { asEntry } from './lineComments.js';

/** One comment, under its line. */
export function LineComment({ comment: c, onRemove }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-sky-900/60 bg-sky-950/30 px-2.5 py-1.5 text-[12px] text-slate-200">
      <span className="mt-0.5 text-sky-300"><Icon name="chat" /></span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{c.text}</span>
      <button type="button" onClick={onRemove} className="text-slate-500 hover:text-slate-200" aria-label={tr('Delete the comment on line {n}', { n: c.line })}><Icon name="x" /></button>
    </div>
  );
}

/** Writing one. With `place` the line is known; with `files` the person says which one, so no mouse is needed. */
export function WriteComment({ place, files, onSave, onClose }) {
  const [text, setText] = useState('');
  const [path, setPath] = useState(files?.[0]?.path ?? '');
  const [line, setLine] = useState('');
  const found = place ? null : files.find((f) => f.path === path)?.lines.find((l) => l.is === Number(line));
  const where = place ?? (found && { path, line: found.is, side: 'new', code: found.text.slice(1).trim() });
  const submit = (e) => { e.preventDefault(); if (where && text.trim()) onSave({ ...where, text: text.trim() }); };
  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(e);
      }}
      className="space-y-2 rounded-lg border border-ink-700 bg-ink-900 p-2.5 text-[12px] text-slate-400"
    >
      {!place && (
        <div className="flex flex-wrap gap-2">
          <label className="min-w-0 flex-1 basis-60">{tr('File')}
            <select className="input mt-1 font-mono" value={path} onChange={(e) => setPath(e.target.value)}>{files.map((f, i) => <option key={i} value={f.path}>{f.path}</option>)}</select>
          </label>
          <label>{tr('Line')}
            <input type="number" min="1" required className="input mt-1 w-24" value={line} onChange={(e) => setLine(e.target.value)} />
          </label>
        </div>
      )}
      {!place && line && !found && <p role="alert" className="text-amber-300">{tr('This line is not part of the change.')}</p>}
      {found && <code className="block truncate font-mono text-[11px] text-slate-500">{found.text.slice(1).trim()}</code>}
      <label className="block">
        <span className="sr-only">{tr('What should be different here?')}</span>
        <textarea autoFocus={!!place} rows={2} maxLength={1000} className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={tr('What should be different here?')} />
      </label>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={!where || !text.trim()}>{tr('Comment')}</button>
      </div>
    </form>
  );
}

/** Under a change that is already decided, or where nobody decides: the comments become work for the agents. */
export function SendComments({ comments, about }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!comments.list.length) return null;
  const send = async () => {
    setBusy(true);
    try {
      await api.addFeature(asEntry(comments.list, about));
      comments.clear();
      invalidateResource('backlog');
      toast(tr('Added to the backlog'), { type: 'success' });
    } catch (e) {
      toast(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-ink-800 bg-ink-900/70 px-4 py-2 text-[12px] text-slate-400" role="status">
      <span className="min-w-0 flex-1">{comments.list.length === 1 ? tr('1 comment written. The agents do not see it until you send it.') : tr('{n} comments written. The agents do not see them until you send them.', { n: comments.list.length })}</span>
      <button type="button" className="btn-primary" disabled={busy} onClick={send}>{busy ? <Spinner /> : <Icon name="list" />} {tr('Make it work for the agents')}</button>
    </div>
  );
}

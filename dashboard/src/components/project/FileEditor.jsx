import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import CodeEditor from '../CodeEditor.jsx';
import DiffViewer from '../DiffViewer.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Spinner } from '../ui.jsx';

export const isUnsaved = (draft) => !!draft && draft.text !== draft.base;

/**
 * One file: its text, and what changed in it since the last commit.
 *
 * Mount it with a key made of the path. What is on screen and where Save writes are then always the same
 * file: they were not, and saving while the next file was loading put the text of one into the other.
 *
 * `draft` is `{ text, base, seen }`: what was typed, the text it started from, and the answer it came in.
 */
export default function FileEditor({ path, gitRef, changed, view, onView, draft, onDraft, toast }) {
  const res = useResource(`files:read:${gitRef}:${path}`, () => api.fileRead(path, gitRef));
  const file = res.data;
  const [saving, setSaving] = useState(false);
  const editable = gitRef === 'main' && !!file?.editable && file.exists;
  const unsaved = editable && isUnsaved(draft);
  // Saved text stays on screen until the file is read again; after that the file is the one to believe.
  const live = draft && (isUnsaved(draft) || file === draft.seen) ? draft : null;
  const moved = unsaved && !saving && file !== draft.seen && file.content !== draft.base;
  const comparing = view === 'change' && !!changed;

  const write = (text) => onDraft(() => ({ base: live?.base ?? file.content ?? '', seen: live?.seen ?? file, text }));

  const save = async () => {
    const { text } = draft;
    setSaving(true);
    try {
      await api.fileWrite(path, text);
      // What was typed while saving is still unsaved, so only the starting point moves.
      onDraft((d) => ({ ...d, base: text, seen: file }));
      for (const key of [`files:read:${gitRef}:${path}`, `files:diff:${path}`, 'files:status']) invalidateResource(key);
      toast?.(tr('Saved: {file}', { file: path }), { type: 'success' });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  // Every render, so the listener always holds the text that is on screen.
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (unsaved && !saving) save();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const choice = (id, label) => (
    <button type="button" aria-pressed={(comparing ? 'change' : 'file') === id} onClick={() => onView(id)} className={`rounded-md px-2.5 py-1 text-[12px] transition-colors ${(comparing ? 'change' : 'file') === id ? 'bg-ink-700 font-medium text-white' : 'text-slate-400 hover:text-slate-200'}`}>{label}</button>
  );

  return (
    <section className="card flex h-[70vh] min-h-0 flex-col lg:h-auto" aria-label={path}>
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-3 py-2">
        <h3 className="min-w-0 flex-1 basis-40 truncate font-mono text-[12px] text-slate-300" title={path}>{path}</h3>
        {unsaved && <span className="text-[11px] text-amber-300">{tr('not saved')}</span>}
        {changed && <span role="group" aria-label={tr('What to show')} className="flex rounded-lg border border-ink-700 p-0.5">{choice('change', tr('What changed'))}{choice('file', tr('The file'))}</span>}
        {editable && !comparing && <button type="button" onClick={save} disabled={saving || !unsaved} title={tr('Save (Ctrl+S)')} className="btn-primary">{saving && <Spinner />} {tr('Save')}</button>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 p-2">
        {comparing ? <FileChange path={path} /> : (
          <Resource {...res} rows={6} isEmpty={(f) => !f}>
            {(f) => (
              <>
                {moved && (
                  <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-900/50 bg-amber-950/30 px-3 py-2 text-[12px] text-amber-300">
                    <span className="min-w-0 flex-1 basis-60">{tr('This file changed on the disk while you were editing it. If you save, your text replaces the new one.')}</span>
                    <button type="button" className="btn-ghost" onClick={() => onDraft(() => null)}>{tr('Drop my text')}</button>
                  </div>
                )}
                <Note file={f} gitRef={gitRef} />
                {(f.content || editable) && (
                  <div className="min-h-0 flex-1">
                    <CodeEditor value={live?.text ?? f.content ?? ''} readOnly={!editable} label={tr('Text of {file}', { file: path })} onChange={write} />
                  </div>
                )}
              </>
            )}
          </Resource>
        )}
      </div>
    </section>
  );
}

/** Why there is nothing to edit, when there is not. */
function Note({ file: f, gitRef }) {
  if (f.exists && !f.note && gitRef === 'main') return null;
  const text = f.note ? tr(f.note) : !f.exists ? tr('This file is not here any more.') : tr('This is what the agents committed. You can read it here, not change it.');
  return <p className="px-1 text-[12px] text-slate-400"><Icon name="info" /> {text}</p>;
}

function FileChange({ path }) {
  const res = useResource(`files:diff:${path}`, () => api.fileDiff(path), { interval: SAFETY_NET_MS });
  return (
    <Resource {...res} rows={6} isEmpty={(d) => !d?.diff?.trim()} emptyIcon="check" emptyTitle={tr('No difference to show')} emptyHint={tr('The change may have just been committed, or it is only in how the lines end.')}>
      {(d) => <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-ink-800"><DiffViewer diff={d.diff} /></div>}
    </Resource>
  );
}

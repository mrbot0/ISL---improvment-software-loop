import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useAction, useRights } from '../rules/hooks.js';
import { useToast } from '../Toast.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { CardHead } from '../ui.jsx';
import { t as tr } from '../../i18n.js';

/** What the words of this project mean. Whoever plans and whoever reviews reads this before the code. */
export default function Glossary() {
  const res = useResource('context:glossary', api.glossary, { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(useToast());
  const { can } = useRights();
  const [draft, setDraft] = useState(null); // { term, definition }
  const mayWrite = can('backlog.write');
  const after = (r) => { if (r) { setDraft(null); invalidateResource('context:glossary'); } };

  return (
    <section className="card">
      <CardHead title={tr('Words of the project')} level={3}>
        {mayWrite && !draft && <button type="button" className="btn-ghost" onClick={() => setDraft({ term: '', definition: '' })}><Icon name="plus" /> {tr('Add a word')}</button>}
      </CardHead>
      <div className="space-y-3 p-4 text-[12px]">
        {draft && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); after(await act(() => api.defineTerm(draft.term, draft.definition), tr('Saved'))); }}>
            <label className="text-slate-400">{tr('Word')}<input autoFocus={!draft.term} className="input mt-1 w-40" maxLength={60} value={draft.term} onChange={(e) => setDraft({ ...draft, term: e.target.value })} /></label>
            <label className="min-w-0 flex-1 basis-60 text-slate-400">{tr('What it means here')}<input autoFocus={!!draft.term} className="input mt-1" maxLength={300} value={draft.definition} onChange={(e) => setDraft({ ...draft, definition: e.target.value })} /></label>
            <button type="submit" className="btn-primary" disabled={busy || !draft.term.trim() || !draft.definition.trim()}>{tr('Save')}</button>
            <button type="button" className="btn-ghost" onClick={() => setDraft(null)}>{tr('Cancel')}</button>
          </form>
        )}
        <Resource {...res} rows={2} isEmpty={() => false}>
          {(d) => (
            <>
              {!d.words.length && <p className="text-slate-500">{tr('No word is explained yet. The agents have to guess what the names of this project mean.')}</p>}
              {d.words.length > 0 && (
                <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                  {d.words.map((w) => (
                    <div key={w.term} className="group flex items-start gap-2">
                      <div className="min-w-0 flex-1"><dt className="inline font-medium text-slate-300">{w.term}</dt> <dd className="inline text-slate-500">{w.definition}</dd></div>
                      {mayWrite && (
                        <span className="flex shrink-0 gap-1">
                          <button type="button" className="text-slate-500 hover:text-slate-200" aria-label={tr('Change “{word}”', { word: w.term })} onClick={() => setDraft({ term: w.term, definition: w.definition })}><Icon name="edit" /></button>
                          <button type="button" className="text-slate-500 hover:text-rose-300" disabled={busy} aria-label={tr('Remove “{word}”', { word: w.term })} onClick={async () => after(await act(() => api.forgetTerm(w.term)))}><Icon name="x" /></button>
                        </span>
                      )}
                    </div>
                  ))}
                </dl>
              )}
              {mayWrite && d.missing.length > 0 && (
                <p className="text-slate-500">
                  {tr('Used all over the code, and explained nowhere:')}{' '}
                  {d.missing.map((m) => <button key={m.word} type="button" className="mr-1.5 rounded-full bg-ink-800 px-2 py-0.5 text-slate-300 hover:bg-ink-700" onClick={() => setDraft({ term: m.word, definition: '' })}>{m.word}</button>)}
                </p>
              )}
            </>
          )}
        </Resource>
      </div>
    </section>
  );
}

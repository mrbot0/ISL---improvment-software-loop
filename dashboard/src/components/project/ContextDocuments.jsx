import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { getLocale, t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { useFocusTrap } from '../../useFocusTrap.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { CardHead, Empty, ago } from '../ui.jsx';
import { FINDING_KINDS } from './ContextFindings.jsx';

const count = (n) => Number(n || 0).toLocaleString(getLocale());
const length = (n) => (n === 1 ? tr('1 character') : tr('{n} characters', { n: count(n) }));

export default function ContextDocuments({ documents, failed, onOpen }) {
  const [wanted, setWanted] = useState('');
  const words = wanted.trim().toLowerCase();
  const shown = words ? documents.filter((d) => `${d.relPath} ${d.title || ''}`.toLowerCase().includes(words)) : documents;

  return (
    <section className="card">
      <CardHead title={tr('Documents ISL has read')} level={3}>
        <span className="text-[11px] tabular-nums text-slate-500">{count(documents.length)}</span>
      </CardHead>
      {failed > 0 && (
        <p className="border-b border-ink-800 px-4 py-2 text-[12px] text-amber-300">
          <Icon name="alert" /> {failed === 1 ? tr('1 document could not be read, so what ISL understood leaves it out.') : tr('{n} documents could not be read, so what ISL understood leaves them out.', { n: failed })}
        </p>
      )}
      {documents.length > 8 && (
        <div className="border-b border-ink-800 px-3 py-2">
          <input type="search" className="input" value={wanted} onChange={(e) => setWanted(e.target.value)} aria-label={tr('Find a document')} placeholder={tr('Find a document')} />
        </div>
      )}
      {!documents.length && <Empty icon="book" title={tr('No documents yet')} hint={tr('ISL looks for text, Markdown, PDF and Word files in the whole project.')} />}
      {documents.length > 0 && !shown.length && <p className="px-4 py-3 text-[12px] text-slate-500">{tr('No document has that name.')}</p>}
      <ul className="max-h-96 divide-y divide-ink-800 overflow-y-auto">
        {shown.map((d) => (
          <li key={d.id}>
            <button type="button" onClick={() => onOpen(d.id)} className="flex w-full items-center gap-2 px-4 py-2 text-left transition-colors hover:bg-ink-800/60">
              <span className="text-slate-500"><Icon name="file" /></span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-300">{d.relPath}</span>
              {d.stale && <span className="pill bg-amber-500/15 text-amber-300">{tr('out of date')}</span>}
              {d.error && <span className="pill bg-rose-500/15 text-rose-300">{tr('not read')}</span>}
              <span className="hidden text-[11px] tabular-nums text-slate-500 sm:inline">{length(d.chars)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One document as ISL read it: what the profile was built on, which is not always what the file looks like. */
export function DocumentPanel({ id, highlights, findings, onClose }) {
  const trap = useFocusTrap(true, onClose);
  const res = useResource(`document:${id}`, () => api.contextDocument(id));
  const d = res.data;
  const why = d && (Array.isArray(highlights) ? highlights : []).find((h) => h?.path === d.relPath)?.why;
  const problems = d ? findings.filter((f) => f.relPath === d.relPath) : [];

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div ref={trap} role="dialog" aria-modal="true" aria-labelledby="document-title" tabIndex={-1} onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-3xl flex-col border-l border-ink-700 bg-ink-900" style={{ boxShadow: 'var(--elev-3)' }}>
        <div className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 id="document-title" className="break-words text-base font-semibold text-white">{d?.title || d?.relPath || tr('Document')}</h2>
            {d && <p className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{d.relPath}</p>}
            {d && <p className="mt-0.5 text-[11px] text-slate-500">{length(d.chars)} · {tr('read {when}', { when: ago(d.indexedAt) })}</p>}
          </div>
          <button type="button" onClick={onClose} className="btn-ghost shrink-0" aria-label={tr('Close')}><Icon name="x" /></button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-auto px-5 py-4">
          <Resource {...res} rows={6}>
            {(doc) => (
              <>
                {doc.error && <p role="alert" className="rounded-lg border border-rose-900/50 bg-rose-950/20 px-3 py-2 text-[12px] text-rose-300">{doc.text?.trim() ? tr('The last time ISL could not read it. This is the text from the time before. {reason}', { reason: doc.error }) : tr('ISL could not read it. {reason}', { reason: doc.error })}</p>}
                {why && <section><h3 className="stat-label">{tr('What it is about')}</h3><p className="mt-1 text-[13px] leading-relaxed text-slate-300">{String(why)}</p></section>}
                {problems.length > 0 && (
                  <section>
                    <h3 className="stat-label">{tr('Problems in this document')}</h3>
                    <ul className="mt-1 space-y-2">
                      {problems.map((f) => (
                        <li key={f.id} className="text-[12px] leading-relaxed text-slate-300">
                          {say(f.message)}{f.detail && <span className="block text-[11px] text-slate-500">{say(f.detail)}</span>}
                          {FINDING_KINDS[f.kind] && <span className="block text-slate-400">{tr(FINDING_KINDS[f.kind].todo)}</span>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <section>
                  <h3 className="stat-label">{tr('The text ISL read')}</h3>
                  {doc.text?.trim()
                    ? <pre className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-ink-950/60 p-3 font-mono text-[11px] leading-relaxed text-slate-300">{doc.text}</pre>
                    : <p className="mt-1 text-[12px] text-slate-400">{tr('There is no text: agents do not know what this file says.')}</p>}
                </section>
              </>
            )}
          </Resource>
        </div>
      </div>
    </div>
  );
}

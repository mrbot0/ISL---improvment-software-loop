import { useState } from 'react';
import { api } from '../../api.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Icon from '../Icon.jsx';
import { CardHead } from '../ui.jsx';

/** The kinds the documentation check can report (contextManager.js), and what a person does about each. */
export const FINDING_KINDS = {
  missing: { label: 'not documented', todo: 'Nothing explains this. Write one page about what it does, or ask Alfred for a draft.' },
  coverage: { label: 'little documentation', todo: 'A part of the code has no explanation. Write what it is for and what must not change.' },
  stale: { label: 'out of date', todo: 'The document names files that are gone. Correct them, or delete the document if nobody needs it.' },
  drift: { label: 'does not match the code', todo: 'The document says one thing and the code does another. Decide which is right and correct the other.' },
  quality: { label: 'hard to use', todo: 'The document is there but does not help enough. Make it clearer, or shorter.' },
};

const RANK = { high: 0, medium: 1, low: 2 };

export default function ContextFindings({ findings, documents, onOpenDocument, onChanged, toast }) {
  const [busy, setBusy] = useState(null);
  const open = [...findings].sort((a, b) => (RANK[a.severity] ?? 1) - (RANK[b.severity] ?? 1));

  const resolve = async (f) => {
    setBusy(f.id);
    try {
      await api.resolveFinding(f.id);
      onChanged();
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(null);
    }
  };

  if (!open.length) return null;
  return (
    <section className="card">
      <CardHead title={tr('Problems in the documents')} level={3}>
        <span className="text-[11px] tabular-nums text-slate-500">{open.length === 1 ? tr('1 to look at') : tr('{n} to look at', { n: open.length })}</span>
      </CardHead>
      <ul className="divide-y divide-ink-800">
        {open.map((f) => {
          const kind = FINDING_KINDS[f.kind];
          const doc = f.relPath && documents.find((d) => d.relPath === f.relPath);
          return (
            <li key={f.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`pill ${f.severity === 'high' ? 'bg-amber-500/15 text-amber-300' : 'bg-slate-500/15 text-slate-300'}`}>{f.severity === 'high' ? tr('soon') : tr('when you can')}</span>
                  {kind && <span className="text-[11px] text-slate-500">{tr(kind.label)}</span>}
                </div>
                <h4 className="mt-1 break-words text-[13px] font-medium text-slate-200">{say(f.message)}</h4>
                {f.detail && <p className="mt-0.5 break-words text-[11px] text-slate-500">{say(f.detail)}</p>}
                {kind && <p className="mt-1 text-[12px] leading-relaxed text-slate-400"><Icon name="bulb" /> {tr(kind.todo)}</p>}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {doc && <button type="button" className="btn-ghost" aria-label={`${tr('Read the document')}: ${f.relPath}`} onClick={() => onOpenDocument(doc.id)}>{tr('Read the document')}</button>}
                <button type="button" className="btn-ghost" disabled={busy === f.id} aria-label={`${tr('Mark as done')}: ${f.message}`} onClick={() => resolve(f)}><Icon name="check" /> {tr('Mark as done')}</button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-ink-800 px-4 py-2 text-[11px] text-slate-500">{tr('If a problem is still there, the next check finds it again.')}</p>
    </section>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import { t as tr } from '../../i18n.js';

/** Lessons that proved useful in one project, offered to the others built with the same technologies. */
export default function CrossProject({ toast }) {
  const res = useResource('cross-project', () => api.crossProject(), { interval: 0 });
  const [busy, setBusy] = useState(false);
  const { data, refetch } = res;
  // With one project there is nobody to pass a lesson to.
  if (data && (data.projects?.length ?? 0) < 2) return null;

  const copy = async (pair) => {
    setBusy(true);
    try {
      const r = await api.applyCrossProject(pair.from, pair.to, 10);
      if (r.error) throw new Error(r.error);
      toast?.(r.transferred === 1 ? tr('1 lesson copied to {project}', { project: pair.toName }) : tr('{n} lessons copied to {project}', { n: r.transferred, project: pair.toName }), { type: r.transferred ? 'success' : 'info' });
      refetch();
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <div className="px-4 py-3">
        <h3 className="text-[13px] font-medium text-slate-200">{tr('Share with your other projects')}</h3>
        <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{tr('What proved useful in one project can help another built with the same technologies. Nothing is copied until you ask.')}</p>
      </div>
      <Resource {...res} rows={2} isEmpty={(d) => !d?.pairs?.length} empty={tr('Nothing to share yet. A lesson must have been useful at least twice.')}>
        {(d) => (
          <ul className="divide-y divide-ink-800 border-t border-ink-800">
            {d.pairs.map((p) => (
              <li key={`${p.from}:${p.to}`} className="flex flex-wrap items-start gap-3 px-4 py-3 text-[12px]">
                <div className="min-w-0 flex-1 basis-60">
                  <h4 className="font-medium text-slate-200">{p.fromName} → {p.toName}</h4>
                  <p className="text-slate-500">{tr('{n}% of the technologies in common', { n: p.similarity })}</p>
                  <ul className="mt-1 text-slate-400">{p.candidates.slice(0, 5).map((c) => <li key={`${c.scope}:${c.title}`} className="break-words">{c.title}</li>)}</ul>
                </div>
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => copy(p)} aria-label={tr('Copy from {from} to {to}', { from: p.fromName, to: p.toName })}>
                  {p.candidateCount === 1 ? tr('Copy 1 lesson') : tr('Copy {n} lessons', { n: Math.min(10, p.candidateCount) })}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Resource>
    </section>
  );
}

import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Resource } from '../components/Resource.jsx';
import { Churn, Empty, Spinner, ago } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import CommitDrawer from '../components/runs/CommitDrawer.jsx';
import Steps from '../components/Steps.jsx';
import ReleaseNotes from '../components/runs/ReleaseNotes.jsx';
import Stale from '../components/runs/Stale.jsx';
import { Score } from '../components/runs/pills.jsx';
import { nChanges, nFeatures, nFiles, nImprovements } from '../components/runs/words.js';
import { t as tr } from '../i18n.js';

/** What landed on the work branch. Pick some changes and the model explains them in plain words. */
export default function Summary({ toast }) {
  const res = useResource('summary:commits', () => api.summaryCommits(), { interval: SAFETY_NET_MS });
  const [picked, setPicked] = useState(() => new Set());
  const [describing, setDescribing] = useState(false);
  const [explained, setExplained] = useState(null); // { text, count }
  const [open, setOpen] = useState(null);

  if (!res.data) return <div className="page"><Resource {...res} rows={5} emptyTitle={tr('Nothing has landed yet')} /></div>;
  const { commits = [], totals = {} } = res.data;

  const pick = (next) => { setPicked(next); setExplained(null); };
  const toggle = (id) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    pick(next);
  };
  const chosen = commits.filter((c) => picked.has(c.id));
  const all = commits.length > 0 && chosen.length === commits.length;
  const sum = (field) => chosen.reduce((n, c) => n + (c[field] || 0), 0);

  const describe = async () => {
    setDescribing(true);
    try {
      const r = await api.describeCommits(chosen.map((c) => c.id));
      setExplained({ text: r.summary, count: chosen.length });
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setDescribing(false);
    }
  };

  return (
    <div className="page">
      <Stale {...res} />
      {commits.length > 0 && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Figure label={tr('Landed changes')}>{totals.commits ?? commits.length}</Figure>
          <Figure label={tr('Files changed')}>{totals.files ?? 0}</Figure>
          <Figure label={tr('Lines changed')}>+{totals.additions ?? 0}<span className="text-slate-500">/</span>−{totals.deletions ?? 0}</Figure>
          <Figure label={tr('Average score')}>{totals.avgScore ?? '—'}</Figure>
        </dl>
      )}
      <ReleaseNotes toast={toast} />

      <section className="card">
        {!commits.length ? <Empty icon="proposal" title={tr('Nothing has landed yet')} hint={tr('The changes the loop keeps show up here, one for each run.')} /> : (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-ink-800 px-3 py-2">
              <label className="flex cursor-pointer items-center gap-2 text-body text-slate-400">
                <input type="checkbox" checked={all} onChange={() => pick(all ? new Set() : new Set(commits.map((c) => c.id)))} className="h-3.5 w-3.5 accent-pick" /> {tr('Select every change')}
              </label>
              {chosen.length > 0 && (
                <span className="text-note text-slate-500">
                  {[nChanges(chosen.length), nFiles(sum('filesChanged')), `+${sum('additions')}/−${sum('deletions')}`, sum('improvements') > 0 && nImprovements(sum('improvements')), sum('features') > 0 && nFeatures(sum('features'))].filter(Boolean).join(' · ')}
                </span>
              )}
              <button type="button" disabled={!chosen.length || describing} onClick={describe} className="btn-primary ml-auto">{describing ? <Spinner /> : <Icon name="spark" />} {tr('Explain what changed')}</button>
            </div>

            {explained && (
              <div className="border-b border-ink-800 bg-ink-950/40 px-4 py-3" aria-live="polite">
                <h3 className="mb-1 text-note text-slate-500">{explained.count === 1 ? tr('What this change improved') : tr('What these {n} changes improved', { n: explained.count })}</h3>
                <p className="whitespace-pre-wrap text-body leading-relaxed text-slate-300">{explained.text}</p>
              </div>
            )}

            <ul className="divide-y divide-ink-800">
              {commits.map((c) => (
                <li key={c.id} className={`flex items-center gap-3 px-3 py-2.5 ${picked.has(c.id) ? 'bg-ink-800/60' : ''}`}>
                  <label className="-m-2 grid shrink-0 place-items-center p-2"><input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} className="h-3.5 w-3.5 shrink-0 accent-pick" aria-label={tr('Select: {title}', { title: c.title || `#${c.id}` })} /></label>
                  <button type="button" onClick={() => setOpen(c)} className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-body font-medium text-slate-200 hover:text-white">{c.title || tr('Run without a plan')}</span>
                    <span className="block text-note text-slate-500">
                      {[<code key="sha" className="font-mono">{c.sha}</code>, ago(c.finishedAt), c.improvements > 0 && nImprovements(c.improvements), c.features > 0 && nFeatures(c.features)].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ' · '}{x}</span>)}
                      {c.rolledBack && <span className="text-warn"> · {tr('rolled back')}</span>}
                    </span>
                  </button>
                  <span className="hidden sm:inline"><Churn additions={c.additions ?? 0} deletions={c.deletions ?? 0} /></span>
                  <Score value={c.score} />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {open && <CommitDrawer key={open.id} steps={<Steps ids={commits.map((c) => c.id)} current={open.id} onGo={(id) => setOpen(commits.find((c) => c.id === id))} />} commit={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

const Figure = ({ label, children }) => (
  <div className="card p-3">
    <dt className="text-note text-slate-500">{label}</dt>
    <dd className="mt-1 text-title font-semibold tabular-nums text-white">{children}</dd>
  </div>
);

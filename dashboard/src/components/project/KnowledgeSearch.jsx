import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { CardHead, Spinner } from '../ui.jsx';

const KINDS = {
  code: { label: 'code', pill: 'bg-sky-500/15 text-sky-300' },
  memory: { label: 'lesson', pill: 'bg-amber-500/15 text-amber-300' },
  change: { label: 'past change', pill: 'bg-emerald-500/15 text-emerald-300' },
  page: { label: 'company page', pill: 'bg-violet-500/15 text-violet-300' },
  research: { label: 'found online', pill: 'bg-indigo-500/15 text-indigo-300' },
};

/** The search the agents use before they write: over the code, the lessons and the changes already made. */
export default function KnowledgeSearch({ toast }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [searching, setSearching] = useState(false);
  const [watching, setWatching] = useState(false);
  const { data, refetch } = useResource('knowledge', () => api.knowledge(''), { interval: watching ? 5000 : 0 });
  const stats = data?.stats;
  const building = !!stats?.building;
  useEffect(() => setWatching(building), [building]);

  const search = async (e) => {
    e.preventDefault();
    setSearching(true);
    try {
      setFound(await api.knowledge(q.trim()));
    } catch (err) {
      toast?.(err.message, { type: 'error' });
    } finally {
      setSearching(false);
    }
  };

  const learnMeaning = async () => {
    try {
      const r = await api.buildEmbeddings();
      toast?.(r.started ? tr('ISL is preparing the search by meaning. You can keep working.') : tr('It is already being prepared.'), { type: 'info' });
      refetch();
    } catch (err) {
      toast?.(err.message, { type: 'error' });
    }
  };

  const progress = stats?.buildProgress;
  return (
    <section className="card">
      <CardHead title={tr('Search what ISL knows')} level={3}>
        {stats?.embedModel && (
          <button type="button" className="btn-ghost" disabled={building} onClick={learnMeaning}>
            {building
              ? <><Spinner /> {progress?.total ? tr('Preparing: {done} of {total}', { done: progress.done, total: progress.total }) : tr('Preparing')}</>
              : stats.embedded > 0 ? tr('Refresh the search by meaning') : tr('Turn on search by meaning')}
          </button>
        )}
      </CardHead>
      <div className="p-4">
        <form onSubmit={search} className="flex gap-2">
          <input type="search" className="input" value={q} onChange={(e) => setQ(e.target.value)} aria-label={tr('Search what ISL knows')} placeholder={tr('For example: where a payment is confirmed')} />
          <button type="submit" disabled={searching || !q.trim()} className="btn-ghost shrink-0">{searching ? <Spinner /> : <Icon name="search" />} {tr('Search')}</button>
        </form>
        <p className="mt-1.5 text-[11px] text-slate-500">
          {stats?.byKind?.page > 0 && `${tr('It looks in the pages of the company too.')} `}
          {stats?.byKind?.research > 0 && `${tr('It looks in what was found online too.')} `}
          {stats?.embedded > 0 ? tr('It searches the code, the lessons and past changes, by words and by meaning.') : tr('It searches the code, the lessons and past changes, by the words you write.')}
        </p>
        {found && (
          <div role="status">
            {!found.results?.length && <p className="mt-3 text-[12px] text-slate-400">{tr('Nothing found for "{q}".', { q: found.query })}</p>}
            <ul className="mt-2 divide-y divide-ink-800">
              {(found.results || []).map((r) => (
                <li key={r.id} className="flex items-start gap-3 py-2 text-[12px]">
                  <span className={`pill ${(KINDS[r.kind] || KINDS.code).pill}`}>{KINDS[r.kind] ? tr(KINDS[r.kind].label) : r.kind}</span>
                  <div className="min-w-0 flex-1">
                    {r.url ? <a className="break-words text-[11px] text-slate-300 underline decoration-ink-600 hover:text-white" href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>
                      : <div className="break-words font-mono text-[11px] text-slate-300">{r.title}{r.line > 0 && `:${r.line}`}{r.symbol && ` · ${r.symbol}`}</div>}
                    <div className="break-words text-[11px] text-slate-500">{r.snippet}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}

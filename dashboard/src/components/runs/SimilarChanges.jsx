import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import { t as tr } from '../../i18n.js';
import { RunStatus, Score } from './pills.jsx';
import { failureText } from './failureWords.js';
import { nFiles } from './words.js';

const same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Work like this one, done before, whether it landed or was thrown away. The server finds what is similar;
 * the runs with the very same title come first, from the history already on screen, which is fresher.
 */
export function pastAttempts({ title, runId, runs = [], changes = [] }) {
  const byId = new Map(runs.map((r) => [String(r.id), r]));
  const out = new Map();
  for (const r of runs) {
    if (r.id !== runId && r.status !== 'running' && same(r.planTitle, title)) out.set(String(r.id), { id: r.id, title: r.planTitle, status: r.status, why: r.failure?.title, score: r.scores?.total, files: r.filesChanged });
  }
  for (const c of changes) {
    if (String(c.id) === String(runId) || out.has(String(c.id))) continue;
    out.set(String(c.id), { id: Number(c.id), title: c.title, status: byId.get(String(c.id))?.status || c.status || 'committed', why: c.why, score: c.score, files: c.files });
  }
  return [...out.values()].slice(0, 6);
}

export default function SimilarChanges({ title, runId, runs, onOpen }) {
  const res = useResource(`similar:${title}`, () => api.similarChanges(title));
  const found = pastAttempts({ title, runId, runs, changes: res.data?.changes });

  return (
    <section className="border-b border-ink-800 px-4 py-3">
      <h3 className="mb-1.5 text-[12px] font-medium text-slate-300">{tr('Similar past changes')}</h3>
      <Resource {...res} rows={2} isEmpty={() => false}>
        {!found.length ? <p className="text-[12px] text-slate-500">{tr('Nothing like this was done before.')}</p> : (
          <ul className="space-y-0.5">
            {found.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onOpen(c.id)} className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-2 py-1 text-left text-[12px] hover:bg-ink-800">
                  <span className="font-mono text-[11px] text-slate-500">#{c.id}</span>
                  <RunStatus status={c.status} />
                  <span className="min-w-0 flex-1 basis-40">
                    <span className="block truncate text-slate-300">{c.title}</span>
                    {c.why && <span className="block break-words text-[11px] text-slate-500">{failureText(c.why)}</span>}
                  </span>
                  {c.files > 0 && <span className="text-[11px] text-slate-500">{nFiles(c.files)}</span>}
                  <Score value={c.score} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Resource>
    </section>
  );
}

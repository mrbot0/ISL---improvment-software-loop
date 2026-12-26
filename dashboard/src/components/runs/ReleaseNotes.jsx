import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { Score } from './pills.jsx';
import Stale from './Stale.jsx';
import { nChanges } from './words.js';

/** The landed changes grouped by theme, ready to paste into a release. */
export default function ReleaseNotes({ toast }) {
  const res = useResource('changelog', () => api.changelog(), { interval: SAFETY_NET_MS });
  const [open, setOpen] = useState(false);
  const notes = res.data;
  if (res.error && !notes) return <Stale {...res} />;
  if (!notes?.count || !notes.groups?.length) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(notes.markdown);
      toast?.(tr('Release notes copied'), { type: 'success' });
    } catch {
      toast?.(tr('The browser did not allow copying'), { type: 'error' });
    }
  };

  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[13px] font-medium text-slate-200 hover:text-white">
          <Icon name={open ? 'chevron-down' : 'chevron-right'} /> {tr('Release notes')}
          <span className="text-[11px] font-normal text-slate-500">{nChanges(notes.count)}</span>
        </button>
        <button type="button" onClick={copy} className="btn-ghost"><Icon name="clipboard" /> {tr('Copy as Markdown')}</button>
      </div>
      {open && (
        <div className="max-h-[50vh] space-y-3 overflow-y-auto border-t border-ink-800 px-3 py-3">
          {notes.groups.map((g) => (
            <div key={g.theme}>
              <h3 className="text-[12px] font-medium text-slate-200">{g.theme} <span className="font-normal text-slate-500">{g.count}</span></h3>
              <ul className="mt-1 space-y-0.5">
                {g.items.map((it) => (
                  <li key={it.id} className="flex items-baseline gap-2 text-[12px] text-slate-400">
                    <code className="font-mono text-[11px] text-slate-500">{it.sha}</code>
                    <span className="min-w-0 flex-1">{it.title}</span>
                    <Score value={it.score} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

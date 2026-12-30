import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from './Icon.jsx';
import Older from './Older.jsx';
import { Resource } from './Resource.jsx';
import Overlay from './fleet/Overlay.jsx';
import { useAgents } from './fleet/useAgents.js';
import Differences, { PARTS } from './rules/Differences.jsx';
import { ago } from './ui.jsx';

/** What the history names and the file of the settings leaves out. */
const NAMES = { ...PARTS, models: 'Models', budget: 'Costs', containers: 'Containers', goal: 'Goal of the project', company: 'Company rules' };
export const RULES_PARTS = Object.keys(NAMES).filter((p) => p !== 'agents' && p !== 'company');
const FEW = 4;

async function firstPages(about, pages) {
  const list = [];
  for (let i = 0; i < pages; i++) {
    const page = await api.history(about, list.at(-1)?.id);
    list.push(...page.list);
    if (!page.more) return { list, more: false };
  }
  return { list, more: true };
}

/** Who changed something, when, and what it was before. `about` as on the server: `agent:security`, `rules`, `project:shop`. */
export function HistoryList({ about }) {
  const [pages, setPages] = useState(1);
  const res = useResource(`history:${about}:${pages}`, () => firstPages(about, pages), { interval: SAFETY_NET_MS, keep: true });
  const { nameOf } = useAgents();
  const many = !about.includes(':');
  const named = ({ about: of }) => { const [kind, id] = of.split(':'); return kind === 'agent' ? nameOf(id) : tr(NAMES[id] || id); };
  return (
    <Resource {...res} rows={3} isEmpty={(d) => !d?.list.length} emptyTitle={tr('Nobody has changed anything yet')} emptyHint={tr('From now on, what somebody changes stays here with what it was before.')}>
      {({ list, more }) => (
        <>
          <ol className="space-y-4">
            {list.map((c) => (
              <li key={c.id} className="space-y-2">
                <p className="text-body text-slate-300">
                  {many && <span className="font-medium text-slate-200">{named(c)} · </span>}
                  {c.what === 'added' ? tr('Added by {name}', { name: c.by }) : c.what === 'removed' ? tr('Deleted by {name}', { name: c.by }) : tr('Changed by {name}', { name: c.by })}
                  <span className="text-note text-slate-500"> · <time dateTime={new Date(c.at).toISOString()}>{ago(c.at)}</time></span>
                </p>
                <Differences changes={c.changes.slice(0, FEW)} />
                {c.changes.length > FEW && (
                  <details className="text-note">
                    <summary className="cursor-pointer text-slate-400">{tr('and {n} more', { n: c.changes.length - FEW })}</summary>
                    <div className="mt-2"><Differences changes={c.changes.slice(FEW)} /></div>
                  </details>
                )}
              </li>
            ))}
          </ol>
          <Older end={!more} loading={res.loading} onMore={() => setPages(pages + 1)} />
        </>
      )}
    </Resource>
  );
}

/** The history at the side of the page. `parts` lets whoever reads choose one of the rules. */
export default function ChangeHistory({ about, title, parts = false, onClose }) {
  const [part, setPart] = useState('');
  const shown = part ? `${about}:${part}` : about;
  return (
    <Overlay side wide label={title} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <h2 className="min-w-0 flex-1 break-words text-lead font-semibold text-white">{title}</h2>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {parts && (
          <select className="input w-auto max-w-full py-1 text-body" aria-label={tr('Which part')} value={part} onChange={(e) => setPart(e.target.value)}>
            <option value="">{tr('All the rules')}</option>
            {RULES_PARTS.map((p) => <option key={p} value={p}>{tr(NAMES[p])}</option>)}
          </select>
        )}
        <HistoryList key={shown} about={shown} />
      </div>
    </Overlay>
  );
}

/** The button of a page that opens it. */
export function HistoryButton(props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-ghost" onClick={() => setOpen(true)}><Icon name="clock" /> {tr('What was changed')}</button>
      {open && <ChangeHistory {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

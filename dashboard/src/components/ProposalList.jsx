import { useState } from 'react';
import { AGENT_META, Ago, Churn, Empty, Spinner } from './ui.jsx';
import Icon from './Icon.jsx';
import Chips from './runs/Chips.jsx';
import DecideTogether from './DecideTogether.jsx';
import Said, { useCommentCounts } from './Said.jsx';
import { useReviewKeys } from './runs/reviewKeys.js';
import { PROPOSAL_STATUS, SEVERITY, Tag } from './runs/pills.jsx';
import { t as tr } from '../i18n.js';

export const GROUPS = [
  { id: 'review', label: 'To review', holds: ['verified', 'failed', 'verifying'], none: 'No proposal is waiting for you', hint: 'Agents that work on their own leave their proposals here. Start one from the Agents page.' },
  { id: 'ideas', label: 'Ideas', holds: ['idea'], none: 'No ideas yet', hint: 'What the research agent finds online shows up here.' },
  { id: 'landed', label: 'Landed', holds: ['approved', 'applied'], none: 'No proposal has landed yet', hint: null },
  { id: 'closed', label: 'Closed', holds: ['rejected', 'stale', 'apply_failed'], none: 'No proposal was closed yet', hint: null },
];
const ORDER = { critical: 0, high: 1, medium: 2, low: 3 };

/** Ready to decide first, then the most severe, then the newest. */
const byUrgency = (a, b) => (b.status === 'verified') - (a.status === 'verified') || (ORDER[a.severity] ?? 4) - (ORDER[b.severity] ?? 4) || b.id - a.id;

export default function ProposalList({ proposals = [], counts, tab: wanted, onTab, loading = false, onOpen, selectedId, after }) {
  const [own, setOwn] = useState('review');
  const said = useCommentCounts('proposal');
  const tab = wanted ?? own;
  const group = GROUPS.find((g) => g.id === tab);
  const inGroup = (g) => proposals.filter((p) => g.holds.includes(p.status));
  // Of all there are, not of the ones that have been read.
  const howMany = (g) => (counts ? g.holds.reduce((n, s) => n + (counts[s] || 0), 0) : inGroup(g).length);
  const rows = tab === 'review' ? inGroup(group).sort(byUrgency) : inGroup(group);
  const open = tab === 'review' || tab === 'ideas';
  // Kept by id: what is decided or goes elsewhere is no longer chosen, whoever decided it.
  const [picked, setPicked] = useState(() => new Set());
  const chosen = open ? rows.filter((p) => picked.has(p.id) && p.status !== 'verifying') : [];
  const pick = (id) => setPicked((all) => { const next = new Set(all); if (!next.delete(id)) next.add(id); return next; });
  useReviewKeys({ ids: rows.map((p) => p.id), current: selectedId, onSelect: onOpen });

  return (
    <section className="card flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-ink-800 px-3 py-2">
        <h2 className="text-lead font-medium text-slate-200">{tr('Proposals')}</h2>
        <Chips label={tr('Filter')} value={tab} onChange={onTab ?? setOwn} options={GROUPS.map((g) => ({ id: g.id, label: tr(g.label), count: howMany(g) }))} />
      </div>
      <DecideTogether chosen={chosen} onDone={() => setPicked(new Set())} />

      <div className="min-h-0 flex-1 overflow-auto">
        {!rows.length && loading ? <p className="grid place-items-center p-8"><Spinner /></p> : !rows.length ? <Empty icon="proposal" title={tr(group.none)} hint={group.hint && tr(group.hint)} /> : (
          <ul className="divide-y divide-ink-800/70">
            {rows.map((p) => (
              <li key={p.id} className="flex items-stretch">
                {open && (
                  <label className="flex w-10 shrink-0 cursor-pointer items-start justify-center pt-3">
                    <input type="checkbox" className="h-4 w-4 accent-info" checked={picked.has(p.id)} disabled={p.status === 'verifying'} onChange={() => pick(p.id)} aria-label={tr('Choose {title}', { title: p.title })} />
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => onOpen(p.id)}
                  aria-current={selectedId === p.id || undefined}
                  className={`flex min-w-0 flex-1 items-start gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-ink-800/50 ${selectedId === p.id ? 'bg-ink-800/70' : ''}`}
                >
                  <span className="mt-0.5 text-lead text-slate-400"><Icon name={AGENT_META[p.agentId]?.icon || 'agents'} label={p.agentId} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="font-mono text-note text-slate-500">#{p.id}</span>
                      <span className="min-w-0 truncate text-lead font-medium text-slate-200">{p.title}</span>
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-2">
                      <Tag of={PROPOSAL_STATUS} is={p.status} />
                      {p.status === 'verifying' && <Spinner className="text-info" />}
                      <Tag of={SEVERITY} is={p.severity} />
                      {p.status !== 'idea' && <Churn additions={p.additions ?? 0} deletions={p.deletions ?? 0} />}
                      {p.status !== 'idea' && p.paths?.[0] && <code className="min-w-0 truncate font-mono text-note text-slate-500">{p.paths[0]}</code>}
                      <span className="ml-auto flex shrink-0 items-center gap-2 text-note text-slate-500"><Said n={said[p.id]} /><Ago ts={p.createdAt} /></span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {after}
      </div>
    </section>
  );
}

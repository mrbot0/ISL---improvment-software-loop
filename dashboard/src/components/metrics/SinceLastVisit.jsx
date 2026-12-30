import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { usePref } from '../../prefs.js';
import { t as tr } from '../../i18n.js';
import { Resource } from '../Resource.jsx';
import { Panel, num } from './parts.jsx';
import { when } from '../../dates.js';

const AWAY_MS = 60 * 60_000; // a shorter absence is the same visit
const NOTE_MS = 5 * 60_000;

/**
 * When the visit before this one ended. While the page is open the time is noted every few minutes; when it opens,
 * or is looked at again after an hour, what was noted last is where the person had left.
 */
export function useLastVisit(project) {
  const [seen, setSeen] = usePref('seen', {});
  const latest = useRef(seen);
  latest.current = seen;
  const [since, setSince] = useState(null);
  useEffect(() => {
    if (!project) return undefined;
    const here = () => {
      if (document.visibilityState === 'hidden') return;
      const last = latest.current[project];
      const now = Date.now();
      if (last && now - last > AWAY_MS) setSince(last);
      if (!last || now - last > NOTE_MS) setSeen((s) => ({ ...s, [project]: now }));
    };
    here();
    const timer = setInterval(here, NOTE_MS);
    document.addEventListener('visibilitychange', here);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', here); };
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps
  return since;
}

const counted = (n, one, many) => (n > 0 ? (n === 1 ? tr(one) : tr(many, { n: num(n) })) : null);

export default function SinceLastVisit({ since, onNavigate }) {
  const res = useResource(`digest:since:${since}`, () => api.digestSince(since));
  return (
    <Panel rank="quiet" title={tr('Since your last visit')} note={when(since)} level={2} onOpen={() => onNavigate?.('digest')} openLabel={tr('Digest')}>
      <Resource {...res} rows={2} isEmpty={(d) => !d?.counts}>
        {(d) => <Changes d={d} onNavigate={onNavigate} />}
      </Resource>
    </Panel>
  );
}

function Changes({ d, onNavigate }) {
  const { counts: c, arrived = {}, health } = d;
  const facts = [
    ['iterations?status=committed', counted(c.committed, '1 change landed', '{n} changes landed')],
    ['iterations?status=rolled_back', counted(c.blocked, '1 run was undone', '{n} runs were undone')],
    ['runs', counted(c.errored + c.interrupted, '1 run ended early', '{n} runs ended early')],
    ['proposals', counted(arrived.proposals, '1 new proposal', '{n} new proposals')],
    ['backlog', counted(arrived.backlog, '1 new entry in the backlog', '{n} new entries in the backlog')],
    ['notifications', counted(arrived.warnings, '1 warning', '{n} warnings')],
    ['health', health?.delta ? tr('health {from} → {to}', { from: health.score - health.delta, to: health.score }) : null],
  ].filter(([, text]) => text);
  if (!facts.length) return <p className="text-body text-slate-400">{tr('Nothing has changed.')}</p>;
  return (
    <div className="space-y-3 text-body">
      <ul className="flex flex-wrap gap-2">
        {facts.map(([to, text]) => <li key={to}><button type="button" onClick={() => onNavigate?.(to)} className="rounded-lg border border-ink-700 px-2.5 py-1 text-slate-200 transition-colors hover:bg-ink-800 hover:text-white">{text}</button></li>)}
      </ul>
      {d.highlights?.length > 0 && (
        <ul className="space-y-1">
          {d.highlights.slice(0, 4).map((h) => (
            <li key={h.id}><button type="button" onClick={() => onNavigate?.(`iterations/${h.id}`)} className="max-w-full truncate text-left text-slate-400 hover:text-white"><span className="mr-1.5 font-mono text-note text-slate-500">#{h.id}</span>{h.title}</button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

import { api } from '../../api.js';
import { useFilter } from '../../filters.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { Resource } from '../Resource.jsx';
import { Ago, Empty, filled } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import Chips from './Chips.jsx';
import { REVIEW_STATUS, RISK, Tag } from './pills.jsx';
import { reasonsOf } from './reviewReasons.js';
import { nFiles } from './words.js';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'auto', label: 'Approved automatically' },
];

/** The last decisions, by people and by the system, with who took them and when. */
export default function ReviewHistory({ stats = {} }) {
  const [filter, setFilter] = useFilter('decided', 'all');
  const res = useResource('review:queue', () => api.reviewQueue(), { interval: SAFETY_NET_MS });
  return (
    <section className="space-y-3">
      <Chips label={tr('Filter')} value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ id: f.id, label: tr(f.label), count: stats[f.id] }))} />
      <div className="card">
        <Resource {...res} rows={5} isEmpty={() => false}>
          {(data) => {
            const items = (data?.items || []).filter((i) => i.status !== 'pending' && (filter === 'all' || i.status === filter));
            if (!items.length) return <Empty icon="list" title={tr('No decision here')} hint={tr('Only the 100 most recent changes are listed.')} />;
            return (
              <ul className="divide-y divide-ink-800">
                {items.map((i) => (
                  <li key={i.id} className="space-y-1 px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Tag of={REVIEW_STATUS} is={i.status} />
                      <Tag of={RISK} is={i.risk} />
                      <span className="ml-auto text-note text-slate-500">
                        {i.decidedBy && i.status !== 'auto' ? filled(tr('{who}, {when}'), { who: i.decidedBy, when: <Ago ts={i.decidedAt} /> }) : <Ago ts={i.decidedAt || i.createdAt} />}
                      </span>
                    </div>
                    <p className="text-body font-medium text-slate-200">{i.title}</p>
                    <p className="text-note text-slate-500">{[i.agent, nFiles(i.filesChanged ?? 0), `+${i.additions ?? 0}/−${i.deletions ?? 0}`].filter(Boolean).join(' · ')} {i.commitSha && <code className="font-mono">{i.commitSha.slice(0, 8)}</code>}</p>
                    <p className="text-note text-slate-400">{reasonsOf(i).map((r) => r.text).join(' ')}</p>
                    {i.note && <p className="break-words text-note text-slate-300">{tr('Rejected because: {why}', { why: i.note })}</p>}
                  </li>
                ))}
              </ul>
            );
          }}
        </Resource>
      </div>
    </section>
  );
}

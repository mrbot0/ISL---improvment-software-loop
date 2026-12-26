import { useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Older, { joined, pagesOf } from '../components/Older.jsx';
import ProposalList, { GROUPS } from '../components/ProposalList.jsx';
import Stale from '../components/runs/Stale.jsx';

/**
 * What the agents drafted. The page arrives with the last forty proposals; the ones of a group are asked for by
 * themselves, so one that has been waiting for weeks behind forty newer ones is here too.
 */
export default function Proposals({ proposals = [], counts, onOpen, selectedId }) {
  const [group, setGroup] = useFilter('group', 'review');
  const tab = GROUPS.some((g) => g.id === group) ? group : 'review';
  const [pages, setPages] = useState(1);
  const holds = GROUPS.find((g) => g.id === tab).holds;
  const list = useResource(`proposals:${tab}:${pages}`, () => pagesOf((limit, before) => api.proposals({ status: holds.join(','), limit, ...(before && { before }) }), pages, 100), { interval: SAFETY_NET_MS, keep: true });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Stale {...list} />
      <ProposalList
        proposals={joined(proposals, list.data?.rows || [])}
        counts={counts}
        tab={tab}
        onTab={(next) => { setGroup(next); setPages(1); }}
        loading={list.loading}
        onOpen={onOpen}
        selectedId={selectedId}
        after={<Older end={list.data?.end ?? true} loading={list.loading} onMore={() => setPages(pages + 1)} />}
      />
    </div>
  );
}

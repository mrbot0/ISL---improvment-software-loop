import { useState } from 'react';
import { api } from '../api.js';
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
  const [at, setAt] = useState({ tab: 'review', pages: 1 });
  const holds = GROUPS.find((g) => g.id === at.tab).holds;
  const list = useResource(`proposals:${at.tab}:${at.pages}`, () => pagesOf((limit, before) => api.proposals({ status: holds.join(','), limit, ...(before && { before }) }), at.pages, 100), { interval: SAFETY_NET_MS, keep: true });
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Stale {...list} />
      <ProposalList
        proposals={joined(proposals, list.data?.rows || [])}
        counts={counts}
        tab={at.tab}
        onTab={(tab) => setAt({ tab, pages: 1 })}
        loading={list.loading}
        onOpen={onOpen}
        selectedId={selectedId}
        after={<Older end={list.data?.end ?? true} loading={list.loading} onMore={() => setAt({ ...at, pages: at.pages + 1 })} />}
      />
    </div>
  );
}

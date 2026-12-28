import { useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Resource } from '../components/Resource.jsx';
import { PageHeader } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import ReviewInbox from '../components/ReviewInbox.jsx';
import Chips from '../components/runs/Chips.jsx';
import { Away, DutySettings } from '../components/runs/ReviewDuty.jsx';
import ReviewHistory from '../components/runs/ReviewHistory.jsx';
import Stale from '../components/runs/Stale.jsx';
import { ChangeLimits, TrustLedger } from '../components/runs/TrustAndLimits.jsx';
import { t as tr } from '../i18n.js';

/** Where a person approves or rejects the changes that are not let through on trust alone. */
export default function Review({ toast, user }) {
  const [tab, setTab] = useFilter('show', 'waiting');
  const [draft, setDraft] = useState({}); // limits typed and not saved, kept here across tabs
  // Only the waiting ones: the full list stops at 100 changes of any kind, and an old one still waiting would drop out of it.
  const res = useResource('review:pending', () => api.reviewQueue('pending'), { interval: SAFETY_NET_MS });
  const data = res.data;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <PageHeader title={tr('Review queue')} subtitle={tr('Small changes from agents you can trust go ahead on their own. The others wait here, and the loop keeps working meanwhile.')} />
      {!data ? <Resource {...res} rows={5} emptyTitle={tr('No change is waiting for you')} /> : (
        <>
          <Stale {...res} />
          {data.autonomy?.mode === 'stabilize' && (
            <p role="status" className="flex items-start gap-2 rounded-lg border border-amber-900/50 bg-amber-950/30 px-3 py-2 text-[12px] text-amber-300">
              <Icon name="shield" className="mt-0.5" />
              <span>{data.autonomy.health != null && data.autonomy.peak != null
                ? tr('The health of the code fell from {peak} to {health}. Until it recovers, every change waits for a person.', { peak: data.autonomy.peak, health: data.autonomy.health })
                : tr('The health of the code is dropping, so every change waits for a person.')}
              </span>
            </p>
          )}
          <Chips
            label={tr('Section')}
            value={tab}
            onChange={setTab}
            options={[{ id: 'waiting', label: tr('Waiting'), count: data.stats?.pending }, { id: 'history', label: tr('Decided') }, ...(data.duty ? [{ id: 'duty', label: tr('Who decides') }] : []), { id: 'limits', label: tr('Trust and limits') }]}
          />
          {tab === 'waiting' && data.stats?.pending > (data.items?.length ?? 0) && (
            <p className="text-[12px] text-slate-500">{tr('{n} changes are waiting: here are the {m} most recent.', { n: data.stats.pending, m: data.items?.length ?? 0 })}</p>
          )}
          {/* Hidden, not removed: coming back finds the same change open, with what the server said about it. */}
          <div hidden={tab !== 'waiting'}><ReviewInbox items={data.items} duty={data.duty} user={user} toast={toast} /></div>
          {tab === 'history' && <ReviewHistory stats={data.stats} />}
          {tab === 'duty' && data.duty && (
            <div className="space-y-4">
              {data.duty.people.length > 0 && <Away people={data.duty.people} user={user} toast={toast} />}
              <DutySettings duty={data.duty} toast={toast} />
            </div>
          )}
          {tab === 'limits' && (
            <div className="space-y-4">
              <TrustLedger trust={data.trust} />
              <ChangeLimits draft={draft} onDraft={setDraft} toast={toast} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

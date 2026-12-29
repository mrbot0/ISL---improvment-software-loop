import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Dialog from '../Dialog.jsx';
import DiffViewer from '../DiffViewer.jsx';
import { Resource } from '../Resource.jsx';
import { useAction } from '../rules/hooks.js';
import { Field } from '../rules/parts.jsx';
import { RISK, Tag } from '../runs/pills.jsx';
import { reasonsOf } from '../runs/reviewReasons.js';

/** What was changed in one project, and the decision about it: the project does not have to be opened for this. */
export default function PartChange({ campaign, part, toast, onClose }) {
  const res = useResource(`campaign:${campaign.id}:${part.id}`, () => api.campaignPart(campaign.id, part.id));
  const [note, setNote] = useState('');
  const [busy, act] = useAction(toast);
  const decide = async (verdict) => {
    const r = await act(() => api.decideCampaignPart(campaign.id, part.id, verdict, note.trim()));
    if (!r) return;
    toast?.(r.status === 'pending' ? tr('Your approval is recorded. Somebody else has to approve it too.') : verdict === 'approve' ? tr('Change approved') : tr('Change rejected'), { type: 'success' });
    invalidateResource('campaigns');
    onClose();
  };
  return (
    <Dialog wide="page" title={`${part.name}: ${campaign.title}`} onClose={onClose}>
      <Resource {...res} rows={6} isEmpty={(d) => !d?.diff && !d?.review} emptyTitle={tr('No diff to show')} emptyHint={tr('This part has not changed anything yet.')}>
        {({ diff, review }) => (
          <div className="mt-3 space-y-3">
            {review && (
              <div>
                <Tag of={RISK} is={review.risk} />
                <ul className="mt-1.5 space-y-1 text-body text-slate-300">{reasonsOf({ reasons: review.reasons }).map((r, i) => <li key={i}>{r.text}{r.detail && <span className="block break-words text-note text-slate-500">{say(r.detail)}</span>}</li>)}</ul>
                {review.status === 'rejected' && <p className="mt-1.5 text-body text-bad">{review.note ? tr('Refused by {name}: {why}', { name: review.decidedBy, why: review.note }) : tr('Refused by {name}', { name: review.decidedBy })}</p>}
              </div>
            )}
            <div className="h-[50vh] min-h-0 overflow-hidden rounded-lg border border-ink-800"><DiffViewer diff={diff} showBlast={false} /></div>
            {part.may.decide && (
              <>
                <Field label={tr('If you reject it, why? (optional)')} hint={tr('The agent reads it before its next work, so say what to do instead.')}>
                  <textarea className="input" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-primary" disabled={busy} onClick={() => decide('approve')}>{tr('Approve')}</button>
                  <button type="button" className="btn-danger" disabled={busy} onClick={() => decide('reject')}>{tr('Reject')}</button>
                  <button type="button" className="btn-ghost" onClick={onClose}>{tr('Close')}</button>
                </div>
              </>
            )}
            {!part.may.decide && <button type="button" className="btn-ghost" onClick={onClose}>{tr('Close')}</button>}
          </div>
        )}
      </Resource>
    </Dialog>
  );
}

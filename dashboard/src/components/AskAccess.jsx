import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from './Icon.jsx';
import { useAction } from './rules/hooks.js';
import { useToast } from './Toast.jsx';
import { Ago, filled } from './ui.jsx';

/**
 * On a page that one's role does not open: asks for it, and says what became of the request. Who can say yes finds it
 * among what waits for them, with the roles that would open the page.
 */
export default function AskAccess({ page, need }) {
  const { data } = useResource('access-requests', api.accessRequests, { interval: SAFETY_NET_MS });
  const toast = useToast();
  const [busy, act] = useAction(toast);
  const [writing, setWriting] = useState(false);
  const [why, setWhy] = useState('');
  const last = data?.mine.find((r) => r.need === need);
  const send = async (e) => {
    e.preventDefault();
    if (!await act(() => api.askForAccess({ page, need, why: why.trim() }), tr('Your request was sent'))) return;
    setWriting(false);
    invalidateResource('access-requests');
  };

  if (last?.status === 'waiting') return <p role="status" className="mt-3 text-body text-info"><Icon name="clock" /> {filled(tr('You asked to open it: {when}. Whoever can say yes has your request in front of them.'), { when: <Ago ts={last.at} /> })}</p>;
  return (
    <div className="mx-auto mt-3 max-w-md space-y-3 text-body">
      {last?.status === 'refused' && <p className="text-warn">{last.answer ? filled(tr('Your request was refused, {when}: {why}'), { when: <Ago ts={last.decidedAt} />, why: last.answer }) : filled(tr('Your request was refused, {when}.'), { when: <Ago ts={last.decidedAt} /> })}</p>}
      {!writing ? <button type="button" className="btn-ghost" onClick={() => setWriting(true)}><Icon name="lock" /> {last?.status === 'refused' ? tr('Ask again') : tr('Ask to open it')}</button> : (
        <form onSubmit={send} className="space-y-3 text-left">
          <label className="block text-slate-400">{tr('Why do you need it? (optional)')}
            <textarea autoFocus rows={2} maxLength={500} className="input mt-1" value={why} onChange={(e) => setWhy(e.target.value)} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setWriting(false)}>{tr('Cancel')}</button>
            <button type="submit" className="btn-ghost" disabled={busy}>{tr('Send the request')}</button>
          </div>
        </form>
      )}
    </div>
  );
}

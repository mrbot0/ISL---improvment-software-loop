import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { useAction, useRights } from '../rules/hooks.js';
import { useToast } from '../Toast.jsx';
import Icon from '../Icon.jsx';
import More from '../More.jsx';
import { Ago, filled, Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

/** What the button of an advice does, by what the manager asks for. */
const DOES = {
  run_agent: 'Send it to work', set_parallel: 'Do it', set_batch: 'Do it', agent_off: 'Switch it off', agent_objective: 'Give it this objective',
  apply_signal: 'Apply it', undo_signal: 'Put it back as it was', check_compliance: 'Start the check', queue_integration: 'Put them in the backlog', try_services: 'Try the calls',
};
const DAYS = [1, 3, 7, 30, 90];

/** One thing a manager asks: do it, put it off, or say no and why. */
export default function Advice({ advice: a, urgent = false }) {
  const toast = useToast();
  const [busy, act] = useAction(toast);
  const { can } = useRights();
  const [answering, setAnswering] = useState(null); // 'postpone' | 'close'
  const [days, setDays] = useState(7);
  const [reason, setReason] = useState('');
  const does = a.action?.do;

  const decide = async (body) => {
    const r = await act(() => api.decideAdvice(a.id, body));
    if (!r) return;
    setAnswering(null);
    if (r.said) toast(say(r.said), { type: 'success' });
    for (const key of ['managers', 'manager:*', 'today', 'inbox']) invalidateResource(key);
  };

  return (
    <div className="space-y-2">
      <p className={urgent ? 'text-warn' : 'text-slate-300'}>
        {say(a.what ?? a.text)}
        {a.since && Date.now() - a.since > 86_400_000 && <span className="text-slate-500"> · {filled(tr('first said {time}'), { time: <Ago ts={a.since} /> })}</span>}
      </p>
      {does === 'agent_objective' && a.action.added && <p className="whitespace-pre-line rounded-lg border border-ink-800 bg-ink-950/40 p-2 text-note text-slate-400">{a.action.added}</p>}
      <div className="flex flex-wrap gap-2">
        {does === 'open' && <a href={`#/${a.action.page}`} className="btn-ghost">{tr('Open the page')} <Icon name="chevron-right" /></a>}
        {a.id && can('scope.write') && !answering && (
          <>
            {DOES[does]
              ? <button type="button" className="btn-ghost" disabled={busy} onClick={() => decide({ decision: 'follow' })}>{busy ? <Spinner /> : <Icon name="check" />} {tr(DOES[does])}</button>
              : <button type="button" className="btn-ghost" disabled={busy} onClick={() => decide({ decision: 'follow' })}><Icon name="check" /> {tr('I did it')}</button>}
            <More of={String(say(a.what ?? a.text)).slice(0, 60)} actions={[
              a.helper && can('agents.run') && { label: tr('Have {name} look into it', { name: a.helper.name }), icon: 'agents', disabled: busy, onClick: () => decide({ decision: 'ask' }) },
              { label: tr('Later'), icon: 'clock', disabled: busy, onClick: () => setAnswering('postpone') },
              { label: tr('No, thanks'), icon: 'x', disabled: busy, onClick: () => setAnswering('close') },
            ]} />
          </>
        )}
      </div>
      {answering && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); decide(answering === 'close' ? { decision: 'close', reason } : { decision: 'postpone', days }); }}>
          {answering === 'close' ? (
            <label className="min-w-0 flex-1 basis-48 text-body text-slate-400">
              {tr('Why not? The manager remembers it')}
              <input autoFocus className="input mt-1" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
          ) : (
            <label className="text-body text-slate-400">
              {tr('Say it again in')}
              <select autoFocus className="input mt-1 w-auto py-1.5" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {DAYS.map((d) => <option key={d} value={d}>{d === 1 ? tr('1 day') : tr('{n} days', { n: d })}</option>)}
              </select>
            </label>
          )}
          <button type="submit" className="btn-primary" disabled={busy || (answering === 'close' && !reason.trim())}>{tr('Confirm')}</button>
          <button type="button" className="btn-ghost" onClick={() => setAnswering(null)}>{tr('Cancel')}</button>
        </form>
      )}
    </div>
  );
}

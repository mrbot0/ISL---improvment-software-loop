import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import Icon from '../Icon.jsx';
import { Empty, ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { useAction } from './hooks.js';
import { Check, Field, Panel } from './parts.jsx';

const EVENTS = {
  'iteration.committed': 'A change was applied',
  'iteration.rolled_back': 'A change was undone',
  'review.pending': 'A proposal is waiting for you',
  'cve.critical': 'A critical vulnerability was found',
  'health.dropped': 'The health of the code fell',
  promotion: 'Something was released',
};
const HINTS = {
  'cve.critical': 'After each search in the dependencies that finds one.',
  'health.dropped': 'Past the drop you allow in Approvals. Once for each fall.',
};
const nameOf = (e) => (EVENTS[e] ? tr(EVENTS[e]) : e);

export default function Webhooks({ toast, canWrite = true, isAdmin = false }) {
  const res = useResource('governance-webhooks', () => api.webhooks(), { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const remove = async (h) => {
    if (!(await confirm({ title: tr('Remove this address?'), message: h.url || '', confirmLabel: tr('Remove') }))) return;
    if (await act(() => api.deleteWebhook(h.id), tr('Address removed'))) res.refetch();
  };
  return (
    <Panel title={tr('Notify other tools')} subtitle={tr('ISL calls an address of yours when something happens: a chat, a build server, a ticket system.')}>
      {confirmUI}
      <Resource {...res} isEmpty={(d) => !d?.events}>
        {(d) => (
          <>
            {!d.hooks.length && <Empty icon="bell" title={tr('No address yet')} hint={tr('Add one, and you will not have to keep this page open.')} />}
            {d.hooks.length > 0 && (
              <ul className="divide-y divide-ink-800">
                {d.hooks.map((h) => (
                  <li key={h.id} className="flex items-start gap-3 py-2 text-[12px]">
                    <div className="min-w-0 flex-1">
                      {h.url
                        ? <div className="break-all font-mono text-slate-300">{h.url}</div>
                        : <div className="text-amber-300">{tr('This address cannot be read: the key that encrypts it has changed. Remove it and add it again.')}</div>}
                      <div className="text-[11px] text-slate-500">{h.events.map(nameOf).join(' · ')}</div>
                      <div className="text-[11px] text-slate-500">
                        {h.hasSecret ? tr('signed') : tr('not signed')} · {h.lastStatus ? tr('last answer: {status}, {when}', { status: h.lastStatus, when: ago(h.lastAt) }) : tr('never called yet')}
                      </div>
                    </div>
                    {canWrite && <button type="button" className="btn-ghost" disabled={busy} onClick={() => remove(h)} aria-label={tr('Remove {name}', { name: h.url || h.id })}><Icon name="trash" /></button>}
                  </li>
                ))}
              </ul>
            )}
            {isAdmin && <Inside key={d.insideHosts?.join()} hosts={d.insideHosts || []} busy={busy} onSave={async (hosts) => { if (await act(() => api.setInsideHosts(hosts), tr('Saved'))) res.refetch(); }} />}
            {canWrite && <Add events={d.events} busy={busy} onAdd={async (body) => { const ok = await act(() => api.addWebhook(body), tr('Address added')); if (ok) res.refetch(); return !!ok; }} />}
          </>
        )}
      </Resource>
    </Panel>
  );
}

const INSIDE_EXAMPLE = 'chat.local, 192.168.1.20:8065';

/** Computers of this network that may be called. Everything else inside is refused, whoever asks. */
function Inside({ hosts, busy, onSave }) {
  const [text, setText] = useState(hosts.join(', '));
  const list = text.split(/[\s,]+/).filter(Boolean);
  return (
    <form className="flex flex-wrap items-end gap-3 border-t border-ink-800 pt-3" onSubmit={(e) => { e.preventDefault(); onSave(list); }}>
      <Field label={tr('Computers of this network that ISL may call')} className="min-w-0 flex-1 basis-56" hint={tr('Without this, an address of this network is refused: otherwise whoever adds one could reach what is behind the firewall. Names or addresses, separated by commas.')}>
        <input className="input" value={text} placeholder={INSIDE_EXAMPLE} onChange={(e) => setText(e.target.value)} />
      </Field>
      <button type="submit" className="btn-ghost" disabled={busy || list.join() === hosts.join()}>{tr('Save')}</button>
    </form>
  );
}

function Add({ events, busy, onAdd }) {
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [chosen, setChosen] = useState(events);
  const submit = async (e) => {
    e.preventDefault();
    if (await onAdd({ url: url.trim(), secret, events: chosen })) { setUrl(''); setSecret(''); setChosen(events); }
  };
  return (
    <form className="space-y-3 border-t border-ink-800 pt-3" onSubmit={submit}>
      <div className="flex flex-wrap gap-3">
        <Field label={tr('Address')} className="min-w-0 flex-1 basis-56"><input type="url" className="input" value={url} placeholder="https://example.com/isl" onChange={(e) => setUrl(e.target.value)} /></Field>
        <Field label={tr('Signing key (optional)')} className="min-w-0 flex-1 basis-44" hint={tr('With a key, whoever receives the call can check that it comes from ISL.')}><input type="password" autoComplete="new-password" className="input" value={secret} onChange={(e) => setSecret(e.target.value)} /></Field>
      </div>
      <fieldset>
        <legend className="mb-1 text-[11px] font-medium text-slate-400">{tr('Call it when')}</legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {events.map((e) => (
            <Check key={e} label={nameOf(e)} hint={HINTS[e] && tr(HINTS[e])} checked={chosen.includes(e)} onChange={(on) => setChosen(on ? [...chosen, e] : chosen.filter((x) => x !== e))} />
          ))}
        </div>
      </fieldset>
      <button type="submit" className="btn-primary" disabled={busy || !url.trim() || !chosen.length}>{tr('Add')}</button>
    </form>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Overlay from '../fleet/Overlay.jsx';
import { Resource } from '../Resource.jsx';
import Icon from '../Icon.jsx';
import { Ago, Empty, filled } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { useAction } from './hooks.js';
import { Note, Panel } from './parts.jsx';
import WebhookForm, { KINDS, nameOf, titleOf } from './WebhookForm.jsx';
import { DigestTime, Inside, MailServer } from './WebhookExtras.jsx';
import More from '../More.jsx';

export default function Webhooks({ toast, canWrite = true, mayConfigure = false }) {
  const res = useResource('governance-webhooks', () => api.webhooks(), { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const [editing, setEditing] = useState(null);
  const [told, setTold] = useState(null); // the address whose messages are shown
  /** Do it, say so, and read the list again. */
  const run = async (request, done, undo) => { const answer = await act(request, done, undo); if (answer) res.refetch(); return !!answer; };
  const remove = (h) => run(() => api.deleteWebhook(h.id), tr('Address removed'), (a) => (a.undo ? () => api.undo(a.undo).then(res.refetch) : null));
  const attempt = async (h) => {
    const answer = await act(() => api.testWebhook(h.id));
    if (!answer) return;
    toast?.(answer.status === 'sent' ? tr('It arrived: {answer}', { answer: say(answer.answer) }) : tr('It did not arrive: {answer}', { answer: say(answer.answer) }), { type: answer.status === 'sent' ? 'success' : 'error' });
    res.refetch();
  };
  return (
    <Panel title={tr('Notify other tools')} subtitle={tr('ISL writes to a chat, to an email address, or calls a program of yours when something happens.')}>
      <Resource {...res} isEmpty={(d) => !d?.events}>
        {(d) => (
          <>
            {!d.hooks.length && <Empty icon="bell" title={tr('No address yet')} hint={tr('Add one, and you will not have to keep this page open.')} />}
            {d.hooks.length > 0 && (
              <ul className="divide-y divide-ink-800">
                {d.hooks.map((h) => (
                  <li key={h.id} className="py-2">
                    <Address hook={h} busy={busy} canWrite={canWrite} onTest={() => attempt(h)} onEdit={() => setEditing(editing === h.id ? null : h.id)} onRemove={() => remove(h)} onHistory={() => setTold(h)}
                      onSwitch={() => run(() => api.updateWebhook(h.id, { enabled: !h.enabled }), h.enabled ? tr('Switched off: nothing is sent there') : tr('Switched on'))} />
                    {editing === h.id && <WebhookForm hook={h} events={d.events} mailReady={d.mailReady} busy={busy} onCancel={() => setEditing(null)} onSave={async (body) => { const ok = await run(() => api.updateWebhook(h.id, body), tr('Saved')); if (ok) setEditing(null); return ok; }} />}
                  </li>
                ))}
              </ul>
            )}
            {canWrite && <WebhookForm events={d.events} mailReady={d.mailReady} busy={busy} onSave={(body) => run(() => api.addWebhook(body), tr('Address added'))} />}
            {d.digest && <DigestTime digest={d.digest} busy={busy} canWrite={canWrite} onSave={(body) => run(() => api.setDigestSending(body), tr('Saved'))} />}
            {mayConfigure && d.mail && <MailServer mail={d.mail} busy={busy} onSave={(body) => run(() => api.setMailServer(body), tr('Saved'))} />}
            {mayConfigure && <Inside key={d.insideHosts?.join()} hosts={d.insideHosts || []} busy={busy} onSave={(hosts) => run(() => api.setInsideHosts(hosts), tr('Saved'))} />}
          </>
        )}
      </Resource>
      {told && <History hook={told} canWrite={canWrite} toast={toast} onClose={() => { setTold(null); res.refetch(); }} />}
    </Panel>
  );
}

function Address({ hook: h, busy, canWrite, onTest, onEdit, onRemove, onHistory, onSwitch }) {
  const name = titleOf(h);
  const off = h.enabled === false;
  return (
    <div className="flex flex-wrap items-start gap-3 text-body">
      <div className="min-w-0 flex-1 basis-56">
        {h.name && <div className="text-slate-200">{h.name}</div>}
        {h.url || h.inVault
          ? <div className="break-all font-mono text-slate-300">{h.url || h.inVault}</div>
          : <div className="text-warn">{tr('This address cannot be read: the key that encrypts it has changed. Remove it and add it again.')}</div>}
        <div className="text-note text-slate-500">{h.events.map(nameOf).join(' · ')}</div>
        <div className="text-note text-slate-500">
          {off && <span className="text-warn">{tr('switched off')} · </span>}
          {h.kind && h.kind !== 'webhook' ? tr(KINDS[h.kind]) : h.hasSecret ? tr('signed') : tr('not signed')} · {h.lastStatus ? filled(tr('last answer: {status}, {when}'), { status: say(String(h.lastStatus)), when: <Ago ts={h.lastAt} /> }) : tr('never called yet')}
          {h.waiting > 0 && <span className="text-warn"> · {h.waiting === 1 ? tr('1 message to try again') : tr('{n} messages to try again', { n: h.waiting })}</span>}
        </div>
      </div>
      <div className="flex gap-1">
        <button type="button" className="btn-ghost" disabled={busy} onClick={onHistory} aria-label={tr('What was sent to {name}', { name })}><Icon name="list" /> {tr('What was sent')}</button>
        {canWrite && (
          <More of={name} actions={[
            { label: tr('Try it'), icon: 'play', disabled: busy, onClick: onTest },
            { label: tr('Correct'), icon: 'edit', disabled: busy, onClick: onEdit },
            { label: off ? tr('Switch on') : tr('Switch off'), icon: 'power', disabled: busy, onClick: onSwitch },
            { label: tr('Remove'), icon: 'trash', disabled: busy, onClick: onRemove, danger: true },
          ]} />
        )}
      </div>
    </div>
  );
}

const HOW = { sent: ['arrived', 'text-good'], waiting: ['will be tried again', 'text-warn'], failed: ['did not arrive', 'text-bad'] };

function History({ hook, canWrite, toast, onClose }) {
  const res = useResource(`webhook-deliveries:${hook.id}`, () => api.webhookDeliveries(hook.id));
  const [busy, act] = useAction(toast);
  return (
    <Overlay side label={tr('What was sent to {name}', { name: titleOf(hook) })} onClose={onClose}>
      <header className="flex items-center gap-2 border-b border-ink-700 p-4">
        <h2 className="min-w-0 flex-1 text-lead font-medium text-white">{tr('What was sent to {name}', { name: titleOf(hook) })}</h2>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <Note>{tr('One that does not arrive is tried again five times in about fifteen hours. The last hundred are kept.')}</Note>
        <Resource {...res} isEmpty={(d) => !d?.list?.length} emptyTitle={tr('Nothing was sent there yet.')} emptyHint={tr('It is called when one of the things chosen for it happens.')}>
          {(d) => (
            <ul className="divide-y divide-ink-800">
              {d.list.map((m) => (
                <li key={m.id} className="flex items-start gap-3 py-2 text-body">
                  <div className="min-w-0 flex-1">
                    <div className="text-slate-200">{m.title || nameOf(m.event)}</div>
                    <div className="text-note text-slate-500">
                      <Ago ts={m.at} /> · <span className={HOW[m.status]?.[1]}>{tr(HOW[m.status]?.[0] || m.status)}</span>{m.answer && ` · ${say(m.answer)}`}{m.tries > 1 && ` · ${tr('{n} attempts', { n: m.tries })}`}
                    </div>
                  </div>
                  {canWrite && m.status !== 'sent' && <button type="button" className="btn-ghost" disabled={busy} onClick={async () => { if (await act(() => api.resendDelivery(m.id))) res.refetch(); }}>{tr('Send again')}</button>}
                </li>
              ))}
            </ul>
          )}
        </Resource>
      </div>
    </Overlay>
  );
}

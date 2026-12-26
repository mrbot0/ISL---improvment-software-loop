import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import { useConfirm } from './ConfirmDialog.jsx';
import Icon from './Icon.jsx';
import { useToast } from './Toast.jsx';
import { Spinner } from './ui.jsx';

/**
 * The same decision for several proposals. One at a time, in the order of the list: each approval commits, and the
 * next one has to be applied on top of it. Only those that passed their checks can be approved from here: approving
 * against a failed check is a choice to make while looking at that proposal.
 */
export default function DecideTogether({ chosen, onDone }) {
  const [busy, setBusy] = useState(null); // { what, done, of }
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();
  const good = chosen.filter((p) => p.status === 'verified');

  const decide = async (what, list, send) => {
    const refused = [];
    for (const [i, p] of list.entries()) {
      setBusy({ what, done: i, of: list.length });
      try {
        await send(p);
      } catch (e) {
        refused.push(`#${p.id}: ${e.message}`);
      }
    }
    setBusy(null);
    invalidateResource('proposals:*');
    const ok = list.length - refused.length;
    if (ok) toast(what === 'approve' ? (ok === 1 ? tr('1 proposal approved') : tr('{n} proposals approved', { n: ok })) : ok === 1 ? tr('1 proposal rejected') : tr('{n} proposals rejected', { n: ok }), { type: 'success' });
    if (refused.length) toast(refused.slice(0, 4).join(' · '), { type: 'error', title: refused.length === 1 ? tr('1 was not decided') : tr('{n} were not decided', { n: refused.length }) });
    onDone();
  };
  const titles = (list) => <>{list.slice(0, 8).map((p) => <span key={p.id} className="mt-1 block truncate">#{p.id} {p.title}</span>)}{list.length > 8 && <span className="mt-1 block">{tr('and {n} more', { n: list.length - 8 })}</span>}</>;
  const approve = async () => {
    if (await confirm({ title: good.length === 1 ? tr('Approve 1 proposal?') : tr('Approve {n} proposals?', { n: good.length }), message: titles(good), confirmLabel: tr('Approve'), tone: 'primary' })) await decide('approve', good, (p) => api.approve(p.id, ''));
  };
  const reject = async () => {
    if (await confirm({ title: chosen.length === 1 ? tr('Reject 1 proposal?') : tr('Reject {n} proposals?', { n: chosen.length }), message: titles(chosen), confirmLabel: tr('Reject') })) await decide('reject', chosen, (p) => api.reject(p.id, ''));
  };

  if (!chosen.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 bg-ink-800/40 px-3 py-2 text-[12px] text-slate-300" role="group" aria-label={tr('The chosen proposals')}>
      {confirmUI}
      <span role="status" className="min-w-0 flex-1">
        {busy ? <><Spinner /> {tr('{done} of {n} decided', { done: busy.done, n: busy.of })}</> : chosen.length === 1 ? tr('1 chosen') : tr('{n} chosen', { n: chosen.length })}
        {!busy && good.length < chosen.length && good.length > 0 && <span className="text-slate-500"> · {good.length === 1 ? tr('1 passed its checks') : tr('{n} passed their checks', { n: good.length })}</span>}
      </span>
      <button type="button" className="btn-ghost" disabled={!!busy} onClick={onDone}>{tr('Choose none')}</button>
      <button type="button" className="btn-danger" disabled={!!busy} onClick={reject}><Icon name="x" /> {tr('Reject')} {chosen.length}</button>
      {good.length > 0 && <button type="button" className="btn-primary" disabled={!!busy} onClick={approve}><Icon name="check" /> {tr('Approve')} {good.length}</button>}
    </div>
  );
}

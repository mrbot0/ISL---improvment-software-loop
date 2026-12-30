import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { dayAndHour } from '../../dates.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import Icon from '../Icon.jsx';
import Table from '../table/Table.jsx';
import { usePages } from '../table/usePages.js';
import { Empty, Spinner } from '../ui.jsx';
import { getLocale, t as tr } from '../../i18n.js';
import { useAction, useDraft } from './hooks.js';
import { Check, Choices, Field, Kept, Note, Panel, SaveButton, State } from './parts.jsx';
import { ChainState } from './Record.jsx';

const MODES = {
  'local-only': ['Only models on this machine', 'Any call to a model on another machine is refused.'],
  'approved-vendors': ['Only the servers you approve', 'Calls go out only to the servers listed here.'],
  any: ['Any server', 'Nothing is refused. Secrets are still removed and every call is still recorded.'],
};
const refresh = () => { invalidateResource('governance-egress*'); invalidateResource('pages:calls:*'); };
export const bytes = (n) => (n >= 1024 ? `${(n / 1024).toLocaleString(getLocale(), { maximumFractionDigits: 1 })} kB` : `${n} B`);

/** What may leave this machine, what is removed first, and the list of what already left. */
export default function DataEgress({ toast, canWrite = true, can = () => true }) {
  const res = useResource('governance-egress', () => api.egress(), { interval: SAFETY_NET_MS });
  return (
    <div className="space-y-3">
      <Resource {...res} rows={5} isEmpty={(d) => !d?.policy}>
        {(d) => (
          <>
            <Rules data={d} toast={toast} canWrite={canWrite && d.mayChange} />
            <Preview toast={toast} notShown={!d.mayChange && d.policy.maskPeople && d.policy.hiddenNames > 0} />
            {can('audit.read') && <Ledger data={d} toast={toast} canWrite={canWrite} />}
          </>
        )}
      </Resource>
    </div>
  );
}

function Rules({ data, toast, canWrite }) {
  const { policy, current } = data;
  const hosts = useDraft({ text: (policy.approvedHosts || []).join('\n') });
  const names = useDraft({ text: (policy.alsoHide || []).join('\n') });
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const save = async (patch) => { if (await act(() => api.setEgress(patch), tr('Saved'))) refresh(); };
  const setMode = async (mode) => {
    if (mode === 'any' && !(await confirm({ title: tr('Allow any server?'), message: tr('The agents send pieces of your code to the model they use. With this choice nothing stops that code from leaving this machine.'), confirmLabel: tr('Allow any server') }))) return;
    await save({ mode });
  };
  return (
    <Panel
      title={tr('Where your code may go')}
      subtitle={tr('The agents send pieces of the code to a model. Here you decide which servers may receive them.')}
      state={<State ok={current.wouldBeAllowed}>{current.destination === 'local' ? tr('stays on this machine') : tr('goes to {host}', { host: current.host })}</State>}
    >
      {confirmUI}
      {!data.mayChange && <Note>{tr('These rules are the same for every project: only who sets the company rules can change them.')}</Note>}
      {!current.wouldBeAllowed && <Note tone="bad" role="alert">{tr('The model in use is on {host}, and these rules refuse it: no agent can work until you change one of the two.', { host: current.host })}</Note>}
      <Choices
        legend={tr('Where your code may go')}
        value={policy.mode}
        options={Object.entries(data.modes).map(([m, text]) => ({ value: m, label: MODES[m] ? tr(MODES[m][0]) : m, hint: MODES[m] ? tr(MODES[m][1]) : text }))}
        onChange={setMode}
        disabled={busy || !canWrite}
      />
      {policy.mode === 'approved-vendors' && (
        <div className="space-y-2" data-edits>
          <Field label={tr('Approved servers, one per line')}>
            <textarea className="input font-mono" rows={3} value={hosts.value.text} disabled={!canWrite} spellCheck={false} placeholder="api.example.com" onChange={(e) => hosts.set({ text: e.target.value })} />
          </Field>
          {canWrite && <SaveButton busy={busy} dirty={hosts.dirty} about="rules:company" parts={['whatLeaves.approvedHosts']} onUndo={hosts.undo} onClick={() => save({ approvedHosts: hosts.value.text.split('\n').map((s) => s.trim()).filter(Boolean) })} />}
        </div>
      )}
      <Check label={tr('Let the research search the web')} hint={tr('Short questions about the kind of product go to a search engine, never your code. It does not depend on the choice above.')} checked={policy.webSearch !== false} disabled={busy || !canWrite} onChange={(webSearch) => save({ webSearch })} />
      <Check label={tr('Remove secrets before sending')} hint={tr('Keys, tokens and passwords are replaced in everything that leaves this machine.')} checked={policy.redact} disabled={busy || !canWrite} onChange={(redact) => save({ redact })} />
      <Check label={tr('Hide people and customers from models elsewhere')} hint={tr('Addresses, telephone numbers, cards, bank accounts and tax codes become a made-up name before they leave, and are put back in the answer. Models on this machine see them as they are.')} checked={policy.maskPeople} disabled={busy || !canWrite} onChange={(maskPeople) => save({ maskPeople })} />
      {policy.maskPeople && canWrite && (
        <div className="space-y-2 pl-6" data-edits>
          <Field label={tr('Hide these words too, one per line')} hint={tr('Names of customers, or codes: a # stands for a digit, so CUST-###### is every customer code of six digits.')}>
            <textarea className="input font-mono" rows={3} value={names.value.text} spellCheck={false} onChange={(e) => names.set({ text: e.target.value })} />
          </Field>
          <SaveButton busy={busy} dirty={names.dirty} about="rules:company" parts={['whatLeaves.alsoHide']} onUndo={names.undo} onClick={() => save({ alsoHide: names.value.text.split('\n').map((s) => s.trim()).filter(Boolean) })} />
        </div>
      )}
      {policy.maskPeople && !canWrite && policy.hiddenNames > 0 && <p className="pl-6 text-note text-slate-500">{policy.hiddenNames === 1 ? tr('1 more word is hidden.') : tr('{n} more words are hidden.', { n: policy.hiddenNames })}</p>}
      <Check label={tr('Keep a copy of what is sent')} hint={tr('Useful for an audit, but it makes a second copy of your code inside ISL.')} checked={policy.capturePayloads} disabled={busy || !canWrite} onChange={(capturePayloads) => save({ capturePayloads })} />
    </Panel>
  );
}

function Preview({ toast, notShown }) {
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState(null);
  const [busy, act] = useAction(toast);
  const run = async (e) => { e.preventDefault(); const r = await act(() => api.egressPreview(text)); if (r) setAnswer(r); };
  return (
    <Panel title={tr('Try what is removed')} subtitle={tr('Paste some text and see it as it would leave this machine. Nothing is sent.')}>
      <form className="space-y-2" data-not-lost onSubmit={run}>
        <Field label={tr('Text to try')}>
          <textarea className="input font-mono" rows={3} value={text} spellCheck={false} onChange={(e) => { setText(e.target.value); setAnswer(null); }} />
        </Field>
        {notShown && <p className="text-note text-slate-500">{tr('The words the company added are hidden too, but this page does not say which.')}</p>}
        <button type="submit" className="btn-ghost" disabled={busy || !text.trim()}>{tr('Try')}</button>
      </form>
      {answer && (
        <div role="status">
          <p className="mb-1 text-body text-slate-400">{!answer.redactions ? tr('No secret was recognised in this text.') : answer.redactions === 1 ? tr('1 secret removed') : tr('{n} secrets removed', { n: answer.redactions })}{answer.masked > 0 && <> {answer.masked === 1 ? tr('1 personal value hidden.') : tr('{n} personal values hidden.', { n: answer.masked })}</>}</p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-ink-800 bg-ink-950/40 p-2 font-mono text-note text-slate-300">{answer.redacted}</pre>
        </div>
      )}
    </Panel>
  );
}

function Ledger({ data, toast, canWrite }) {
  const calls = usePages('calls', api.egressLedger, { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const [kept, setKept] = useState(null); // the last seal: how many calls, and the file they went to
  const { summary: s, chain } = data;
  const seals = calls.data?.checkpoints?.length || 0;

  const seal = async () => {
    const sure = await confirm({
      title: tr('Close the list of calls up to here?'),
      message: tr('All the calls written so far ({n}) leave this list and go to a file in the data folder of ISL. Here only one seal is kept: how many they were and the code that proves they were untouched. This cannot be undone.', { n: s.calls }),
      confirmLabel: tr('Move and seal'),
    });
    if (!sure) return;
    const answer = await act(() => api.sealEgress(null));
    if (!answer) return;
    if (answer.sealed) setKept(answer);
    else toast?.(answer.reason, { type: 'error', title: tr('The list was not sealed') });
    refresh();
  };

  return (
    <Panel
      title={tr('Calls to the models')}
      subtitle={tr('{calls} calls, {remote} to other machines, {denied} refused, {n} secrets removed.', { calls: s.calls, remote: s.remoteCalls, denied: s.denied, n: s.redactions })}
      state={<ChainState chain={chain} />}
      action={canWrite && s.calls > 0 && <button type="button" className="btn-ghost" disabled={busy} onClick={seal}>{busy ? <Spinner /> : <Icon name="lock" />} {tr('Seal the list')}</button>}
    >
      {confirmUI}
      {kept && <Kept seal={kept} />}
      <Resource {...calls} isEmpty={() => false}>
        {() => (
          <Table id="calls" name={tr('Calls to the models')} maxHeight="24rem" rows={calls.rows} more={calls.more}
            empty={<Empty icon="shield" title={tr('No calls yet')} hint={tr('Every call an agent makes to a model is written here, with its size and its fingerprint.')} />}
            columns={[
              { key: 'when', label: tr('When'), filter: 'date', value: (e) => new Date(e.ts), render: (e) => dayAndHour(e.ts), className: 'whitespace-nowrap tabular-nums' },
              { key: 'decision', label: tr('Outcome'), filter: 'choice', choices: [{ id: 'allow', label: tr('sent') }, { id: 'deny', label: tr('refused') }], value: (e) => (e.decision === 'deny' ? tr('refused') : tr('sent')), render: (e) => <span className={e.decision === 'deny' ? 'text-bad' : ''} title={e.reason || undefined}>{e.decision === 'deny' ? tr('refused') : tr('sent')}</span> },
              { key: 'purpose', label: tr('Purpose'), filter: 'text' },
              { key: 'destination', label: tr('Where'), filter: 'choice', choices: [{ id: 'local', label: tr('this machine') }, { id: 'remote', label: tr('another machine') }], value: (e) => (e.destination === 'remote' ? tr('another machine') : tr('this machine')), render: (e) => <span className={e.destination === 'remote' ? 'text-warn' : ''}>{e.destination === 'remote' ? tr('another machine') : tr('this machine')}</span> },
              { key: 'host', label: tr('Server'), filter: 'text', className: 'break-all font-mono' },
              { key: 'model', label: tr('Model'), filter: 'text', className: 'break-all' },
              { key: 'bytes', label: tr('Size'), num: true, render: (e) => bytes(e.bytes) },
              { key: 'redactions', label: tr('Secrets'), num: true, render: (e) => (e.tripwires?.length > 0
                ? <span className="text-bad" title={e.tripwires.join(', ')}>{tr('forbidden file')}</span>
                : !e.redactions ? '—' : e.redactions === 1 ? tr('1 removed') : tr('{n} removed', { n: e.redactions })) },
              { key: 'masked', label: tr('Hidden'), num: true, render: (e) => e.masked || '—' },
            ]} />
        )}
      </Resource>
      {seals > 0 && <p className="text-note text-slate-500">{tr('Older calls were sealed and are no longer in this list.')}</p>}
    </Panel>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import VaultHint, { keptHint } from '../VaultHint.jsx';
import { Ago, filled, Spinner } from '../ui.jsx';
import { Check, Field, Note, Panel, State } from '../rules/parts.jsx';
import { useAction } from './useAction.js';
import Edits from '../Edits.jsx';

const KINDS = {
  syslog: ['Syslog', 'syslog+tls://siem.example.com:6514', 'Lines in the CEF format, which Sentinel, QRadar, ArcSight, Elastic and most of the others read.'],
  splunk: ['Splunk', 'https://splunk.example.com:8088', 'The HTTP Event Collector, with its key.'],
  otlp: ['OpenTelemetry', 'https://collector.example.com:4318', 'Any collector that takes OTLP over HTTP: it can have the measures and the runs too.'],
  json: ['A web address', 'https://example.com/isl', 'A list of entries in JSON, for a program of yours.'],
};
const SENDS = {
  audit: ['Who did what', 'Sign-ins, approvals, changes to the rules and to the rights, with who did them.'],
  egress: ['The calls to the models', 'When, to whom, how much was hidden and the fingerprint. Never what was sent.'],
  metrics: ['The measures', 'The same figures as for Prometheus, once a minute.'],
  runs: ['The runs', 'How long each phase took and how it ended. No titles and no code.'],
};
const ORDER = ['audit', 'egress', 'metrics', 'runs'];
const NEW = { id: null, kind: 'syslog', name: '', address: '', key: '', header: '', sends: ['audit', 'egress'], fromTheStart: false };

/** Where the record goes, so that the company sees ISL together with its other systems. */
export default function AdminForwarding() {
  const res = useResource('admin:forwarding', api.forwarding, { interval: 10_000 });
  const [open, setOpen] = useState(null);
  const saved = () => { setOpen(null); res.refetch(); };
  return (
    <Panel
      title={tr('Systems that receive the record')}
      subtitle={tr('ISL sends each entry a few seconds after it is written, with its hash and the one before: whoever receives them can see that none is missing. While a system does not answer, its entries wait here.')}
      action={!open && <button type="button" className="btn-ghost" onClick={() => setOpen(NEW)}><Icon name="plus" /> {tr('Add a system')}</button>}
    >
      <Resource {...res} rows={4}>
        {(d) => (
          <>
            {open && !open.id && <Form start={open} kinds={d.kinds} onSaved={saved} onClose={() => setOpen(null)} />}
            {!open && !d.destinations.length && <p className="text-body text-slate-500">{tr('The record stays only here, where it was written.')}</p>}
            <ul className="space-y-3">
              {d.destinations.map((x) => (open?.id === x.id
                ? <li key={x.id}><Form start={{ ...x, header: x.header ?? '', key: '' }} kinds={d.kinds} onSaved={saved} onClose={() => setOpen(null)} /></li>
                : <Destination key={x.id} of={x} onEdit={() => setOpen(x)} onChanged={res.refetch} />))}
            </ul>
          </>
        )}
      </Resource>
    </Panel>
  );
}

function Destination({ of: x, onEdit, onChanged }) {
  const [busy, run] = useAction();
  const toast = useToast();
  const [confirm, confirmUI] = useConfirm();
  const attempt = async () => {
    const r = await run('try', () => api.tryForwarding(x.id));
    if (r) toast(r.ok ? tr('It took the test entry') : say(r.error), { type: r.ok ? 'success' : 'error', title: r.ok ? undefined : tr('The test did not arrive') });
  };
  const remove = async () => {
    if (!(await confirm({ title: tr('Stop sending to {name}?', { name: x.name }), message: tr('What it already received stays there. ISL forgets its address and its key.'), confirmLabel: tr('Remove') }))) return;
    if (await run('remove', () => api.removeForwarding(x.id))) onChanged();
  };
  const turn = async (on) => { if (await run('on', () => api.changeForwarding(x.id, { on }))) onChanged(); };
  return (
    <li className="space-y-2 rounded-lg border border-ink-800 p-3">
      {confirmUI}
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="break-words text-lead text-slate-200">{x.name}</h4>
            {!x.on ? <span className="text-body text-slate-500">{tr('off')}</span> : x.error ? <State>{tr('it does not arrive')}</State> : x.sentAt ? <State ok>{filled(tr('last sent {when}'), { when: <Ago ts={x.sentAt} /> })}</State> : <span className="text-body text-slate-500">{tr('nothing sent yet')}</span>}
          </div>
          <p className="break-all font-mono text-note text-slate-500">{x.address}</p>
          <p className="text-body text-slate-400">{x.sends.map((s) => tr(SENDS[s][0])).join(' · ')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={attempt} aria-label={tr('Try {name}', { name: x.name })}>{busy === 'try' && <Spinner />} {tr('Try it')}</button>
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => turn(!x.on)} aria-label={x.on ? tr('Pause {name}', { name: x.name }) : tr('Resume {name}', { name: x.name })}>{x.on ? tr('Pause') : tr('Resume')}</button>
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={onEdit} aria-label={tr('Change {name}', { name: x.name })}><Icon name="edit" /></button>
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={remove} aria-label={tr('Remove {name}', { name: x.name })}><Icon name="trash" /></button>
        </div>
      </div>
      {x.on && x.error && <Note tone="warn" role="status">{say(x.error)}{x.waiting > 0 && <> {tr('Entries that wait: {n}.', { n: x.waiting })}</>}</Note>}
      {x.lost > 0 && <Note tone="warn">{tr('Entries that left for a sealed file before they could be sent: {n}. They are in the archive of ISL, and it is written in the record.', { n: x.lost })}</Note>}
      {x.inTheClear && <Note tone="warn">{tr('The connection is not encrypted: whoever is on the network can read the entries, and the key.')}</Note>}
    </li>
  );
}

function Form({ start, kinds, onSaved, onClose }) {
  const [v, setV] = useState(start);
  const [busy, run] = useAction();
  const set = (patch) => setV((old) => ({ ...old, ...patch }));
  const can = ORDER.filter((s) => kinds.find((k) => k.id === v.kind)?.sends.includes(s));
  const sends = v.sends.filter((s) => can.includes(s));
  const save = async (e) => {
    e.preventDefault();
    const { kind, name, address, key, header, fromTheStart } = v;
    const body = { name, address, header, sends, ...(key.trim() && { key: key.trim() }) };
    if (await run('save', () => (v.id ? api.changeForwarding(v.id, body) : api.addForwarding({ ...body, kind, fromTheStart })))) onSaved();
  };
  return (
    <form onSubmit={save} className="space-y-3 rounded-lg border border-ink-700 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {!v.id && (
          <Field label={tr('What it is')} hint={tr(KINDS[v.kind][2])}>
            <select className="input" value={v.kind} onChange={(e) => set({ kind: e.target.value })}>{Object.entries(KINDS).map(([id, [name]]) => <option key={id} value={id}>{tr(name)}</option>)}</select>
          </Field>
        )}
        <Field label={tr('Name')}><input className="input" required maxLength={60} value={v.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label={tr('Address')}><input className="input" required value={v.address} placeholder={KINDS[v.kind][1]} spellCheck={false} onChange={(e) => set({ address: e.target.value })} /></Field>
        {v.kind !== 'syslog' && (
          <Field label={v.kind === 'splunk' ? tr('Key') : tr('Key (optional)')} hint={keptHint(v.hasKey, v.keyInVault)}>
            <input type="password" className="input" autoComplete="off" value={v.key} onChange={(e) => set({ key: e.target.value })} />
          </Field>
        )}
        {(v.kind === 'otlp' || v.kind === 'json') && <Field label={tr('Header of the key (optional)')} hint={tr('Authorization, if nothing is written.')}><input className="input" value={v.header} spellCheck={false} onChange={(e) => set({ header: e.target.value })} /></Field>}
      </div>
      {v.kind !== 'syslog' && <VaultHint />}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-note font-medium text-slate-400">{tr('What to send')}</legend>
        {can.map((s) => <Check key={s} label={tr(SENDS[s][0])} hint={tr(SENDS[s][1])} checked={sends.includes(s)} onChange={(on) => set({ sends: on ? [...sends, s] : sends.filter((x) => x !== s) })} />)}
      </fieldset>
      {!v.id && <Check label={tr('Also what is already written')} hint={tr('Otherwise it starts from now. What was sealed in a file is not sent.')} checked={v.fromTheStart} onChange={(fromTheStart) => set({ fromTheStart })} />}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={!!busy || !sends.length}>{busy && <Spinner />} {tr('Save')}</button>
        <Edits />
      </div>
    </form>
  );
}

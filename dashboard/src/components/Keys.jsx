import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import Dialog from './Dialog.jsx';
import Icon from './Icon.jsx';
import OnceOnly from './OnceOnly.jsx';
import { Resource } from './Resource.jsx';
import { useToast } from './Toast.jsx';
import { Ago, filled, Spinner } from './ui.jsx';
import { Choices, Field, Note } from './rules/parts.jsx';
import { day } from '../dates.js';

const WHAT = {
  read: ['Only read', 'The state, the figures, the runs and the code of the project. It changes nothing.'],
  work: ['Read and start work', 'It can also start and stop the loop, the checks and the agents, and add to the backlog.'],
  release: ['Read, work and release', 'It can also release what was already approved.'],
};
const HOW_TO_SEND = 'Authorization: Bearer isl_…';
const LASTS = [[7, 'A week'], [30, 'A month'], [90, 'Three months'], [365, 'A year']];

/** Keys for scripts and build servers: a list, a small form, and the new one shown once. */
export default function Keys({ onClose, throughCompany = false }) {
  const res = useResource('my-keys', api.keys);
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [made, setMade] = useState(null);
  const remove = async (k) => {
    try { await api.removeKey(k.id); toast(tr('Key removed: whatever used it no longer gets in'), { type: 'success' }); } catch (e) { toast(e.message, { type: 'error' }); }
    res.refetch();
  };
  return (
    <Dialog wide stay={!!made} title={tr('Keys for scripts')} onClose={onClose} message={made ? null : tr('With a key a program works in your name without your password. It can never approve a change, change a rule or touch an account. All of them end when you change your password.')}>
      {made ? (
        <>
          <p className="mt-3 text-body leading-relaxed text-slate-300">{tr('Copy it now: it is not shown again. The program sends it with every request, like this:')}</p>
          <OnceOnly label={tr('The new key')} lines={[made.key]} />
          <p className="mt-2 break-all font-mono text-note text-slate-500">{HOW_TO_SEND}</p>
          <div className="mt-4 flex justify-end"><button type="button" className="btn-primary" onClick={() => setMade(null)}>{tr('I have saved it')}</button></div>
        </>
      ) : adding ? <NewKey throughCompany={throughCompany} onCancel={() => setAdding(false)} onMade={(k) => { setMade(k); setAdding(false); res.refetch(); }} /> : (
        <div className="mt-3 space-y-3">
          <Resource {...res} rows={2} isEmpty={(d) => !d?.keys?.length} emptyIcon="key" emptyTitle={tr('No key yet')} emptyHint={tr('With a key a script or another program uses ISL in your name, without your password.')}>
            {(d) => <ul className="max-h-72 divide-y divide-ink-800 overflow-y-auto">{d.keys.map((k) => <Key key={k.id} k={k} onRemove={() => remove(k)} />)}</ul>}
          </Resource>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={onClose}>{tr('Close')}</button>
            <button type="button" className="btn-primary" onClick={() => setAdding(true)}><Icon name="plus" /> {tr('New key')}</button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

const Key = ({ k, onRemove }) => (
  <li className="flex items-start gap-3 py-2 text-body">
    <div className="min-w-0 flex-1">
      <div className="text-slate-200">{k.name} <span className="font-mono text-note text-slate-500">…{k.endsWith}</span></div>
      <div className="text-note text-slate-500">
        {tr(WHAT[k.scope]?.[0] || k.scope)}{k.project && ` · ${tr('only for {project}', { project: k.project })}`}
        {' · '}<span className={k.expired ? 'text-bad' : ''}>{k.expired ? filled(tr('ended {when}'), { when: <Ago ts={k.expiresAt} /> }) : tr('until {when}', { when: day(k.expiresAt) })}</span>
        {' · '}{k.usedAt ? filled(tr('last used {when}'), { when: <Ago ts={k.usedAt} /> }) : tr('never used')}
      </div>
    </div>
    <button type="button" className="btn-ghost" onClick={onRemove} aria-label={tr('Remove the key {name}', { name: k.name })} title={tr('Remove the key {name}', { name: k.name })}><Icon name="trash" /></button>
  </li>
);

function NewKey({ throughCompany, onCancel, onMade }) {
  const [v, setV] = useState({ name: '', scope: 'read', days: 90, onlyThisProject: false, password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (patch) => setV({ ...v, ...patch });
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { onMade(await api.makeKey(v)); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <form onSubmit={send} className="mt-3 space-y-3">
      <Field label={tr('What it is for')}><input className="input" required maxLength={60} data-autofocus placeholder={tr('For example: the build server')} value={v.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <Choices legend={tr('What it may do')} value={v.scope} onChange={(scope) => set({ scope })} options={Object.entries(WHAT).map(([value, [label, hint]]) => ({ value, label: tr(label), hint: tr(hint) }))} />
      <div className="flex flex-wrap gap-3">
        <Field label={tr('It lasts')} className="flex-1 basis-32">
          <select className="input" value={v.days} onChange={(e) => set({ days: Number(e.target.value) })}>{LASTS.map(([n, label]) => <option key={n} value={n}>{tr(label)}</option>)}</select>
        </Field>
        <Field label={tr('Good for')} className="flex-1 basis-40">
          <select className="input" value={v.onlyThisProject ? 'one' : 'any'} onChange={(e) => set({ onlyThisProject: e.target.value === 'one' })}>
            <option value="any">{tr('Whichever project is open')}</option>
            <option value="one">{tr('Only the project open now')}</option>
          </select>
        </Field>
      </div>
      {/* Who came in through the company has no password here: they are asked to show it is them when it is sent. */}
      {!throughCompany && <Field label={tr('Your password')}><input type="password" className="input" required autoComplete="current-password" value={v.password} onChange={(e) => set({ password: e.target.value })} /></Field>}
      {error && <Note tone="bad" role="alert">{error}</Note>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner />} {tr('Make the key')}</button>
      </div>
    </form>
  );
}

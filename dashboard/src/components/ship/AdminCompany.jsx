import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { goToTheCompany } from '../../signInWord.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import OnceOnly from '../OnceOnly.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import VaultHint, { keptHint } from '../VaultHint.jsx';
import { Ago, filled, Spinner } from '../ui.jsx';
import { useDraft } from '../rules/hooks.js';
import { Check, Field, Note, Panel, State } from '../rules/parts.jsx';
import { useAction } from './useAction.js';
import Edits from '../Edits.jsx';
import { day } from '../../dates.js';

/** How people of the company get in: with its own sign-in, from its directory, from its network, and with which passwords. */
export default function AdminCompany() {
  return (
    <div className="space-y-3">
      <SignIn />
      <Directory />
      <Rules />
    </div>
  );
}

/** Not being connected is a choice, not a problem. */
const Connected = ({ data }) => (!data ? null : data.on ? <State ok>{tr('connected')}</State> : <span className="text-body text-slate-500">{tr('not connected')}</span>);

const lines = (text) => text.split(/[\s,;]+/).filter(Boolean);

/* ---------------------------- the sign-in of the company -------------------------- */

function SignIn() {
  const res = useResource('admin:sso', api.sso);
  return (
    <Panel
      title={tr('Sign in with the account of the company')}
      subtitle={tr('For Microsoft Entra ID, Google Workspace, Okta, Keycloak and the others that speak OpenID Connect. SAML is not supported.')}
      state={<Connected data={res.data} />}
    >
      <Resource {...res} rows={6}>{(d) => <><SignInForm key={JSON.stringify(d)} saved={d} onSaved={res.refetch} />{d.on && <Mine tied={d.youAreTied} />}</>}</Resource>
    </Panel>
  );
}

/** The account of whoever is here. An address is not enough to become an administrator, so they do it from inside. */
function Mine({ tied }) {
  const [busy, run] = useAction();
  const connect = async () => { const r = await run('mine', () => api.tieMeToTheCompany()); if (r) goToTheCompany(r.location); };
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-ink-800 pt-4">
      <div className="min-w-0 flex-1 basis-64">
        <h4 className="text-lead font-medium text-slate-200">{tr('Your own account')}</h4>
        <p className="text-body text-slate-500">{tied ? tr('It is connected: you can sign in with the company too.') : tr('The address is not enough for an administrator: each one connects their own from here.')}</p>
      </div>
      {!tied && <button type="button" className="btn-ghost" disabled={!!busy} onClick={connect}>{busy && <Spinner />} {tr('Connect my account')}</button>}
    </div>
  );
}

const CREATE = [['no', 'Nobody: an administrator invites them first'], ['viewer', 'Whoever has an address of the company, as view only'], ['user', 'Whoever has an address of the company, as a user']];

function SignInForm({ saved, onSaved }) {
  const { hasSecret, secretInVault, callback, domains, youAreTied, ...rest } = saved;
  const { value: v, dirty, set, undo } = useDraft({ ...rest, address: rest.address || location.origin, domains: domains.join(', '), secret: '' });
  const [busy, run] = useAction();
  const toast = useToast();
  const text = (k) => ({ className: 'input', value: v[k], onChange: (e) => set({ [k]: e.target.value }) });
  const tick = (k) => ({ checked: v[k], onChange: (on) => set({ [k]: on }) });
  const save = async (patch = {}) => {
    const { secret, ...body } = { ...v, ...patch };
    if (!(await run('save', () => api.saveSso({ ...body, domains: lines(v.domains), ...(secret.trim() && { secret: secret.trim() }) })))) return;
    toast(tr('Saved'), { type: 'success' });
    onSaved();
  };
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tr('Address of the sign-in service')} hint={tr('It is called issuer. For Entra ID: https://login.microsoftonline.com/<tenant>/v2.0')}><input type="url" {...text('issuer')} placeholder="https://login.example.com" /></Field>
        <Field label={tr('What to write on the button')} hint={tr('For example the name of the company.')}><input {...text('name')} maxLength={60} /></Field>
        <Field label={tr('Client ID')}><input {...text('clientId')} autoComplete="off" spellCheck={false} /></Field>
        <Field label={tr('Client secret')} hint={keptHint(hasSecret, secretInVault)}><input type="password" {...text('secret')} autoComplete="off" /></Field>
        <Field label={tr('Address people open ISL with')} hint={tr('Write this one in the service, as the address to send people back to: {address}', { address: `${v.address.replace(/\/$/, '')}/api/auth/sso/callback` })}><input type="url" {...text('address')} /></Field>
        <Field label={tr('Domains of the company')} hint={tr('Only these addresses get in, when somebody signs in here for the first time.')}><input {...text('domains')} placeholder="example.com" /></Field>
        <Field label={tr('Who gets an account by signing in')}>
          <select {...text('create')}>{CREATE.map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}</select>
        </Field>
        <Field label={tr('Where it says the groups (optional)')} hint={tr('Usually “groups”. Then the groups tied to a name of the company follow it at each sign-in.')}><input {...text('groupsClaim')} /></Field>
        <Field label={tr('Other things to ask for (optional)')} hint={tr('Extra scopes, when the service wants one to say the groups.')}><input {...text('scopes')} /></Field>
      </div>
      <VaultHint />
      <div className="space-y-3">
        <Check label={tr('Its addresses can be trusted')} hint={tr('For a service that does not say whether an address was checked, such as Entra ID. Only when nobody can choose their own address there.')} {...tick('trustEmail')} />
        <Check label={tr('The second factor is asked there')} hint={tr('Then ISL does not ask for its own from who comes in that way.')} {...tick('asksSecondFactor')} />
        <Check label={tr('Only administrators can use a password')} hint={tr('Everybody else signs in with the company. Administrators keep a way in for the day it does not work.')} {...tick('only')} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {saved.on && <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => save({ on: false })}>{tr('Turn it off')}</button>}
        {!saved.on && <button type="button" className="btn-ghost" disabled={!!busy || !dirty} onClick={() => save()}>{tr('Save without turning it on')}</button>}
        {saved.on ? <button type="submit" className="btn-primary" disabled={!!busy || !dirty}>{busy && <Spinner />} {tr('Save')}</button>
          : <button type="button" className="btn-primary" disabled={!!busy || !v.issuer || !v.clientId} onClick={() => save({ on: true })}>{busy && <Spinner />} {tr('Check it and turn it on')}</button>}
        <Edits dirty={dirty} onUndo={undo} />
      </div>
    </form>
  );
}

/* ---------------------------------- the directory --------------------------------- */

function Directory() {
  const res = useResource('admin:scim', api.scim);
  const [made, setMade] = useState(null);
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const on = res.data?.on;
  const renew = async () => {
    if (on && !(await confirm({ title: tr('Make a new key?'), message: tr('The one in use stops working at once, and the directory cannot reach ISL until it has the new one.'), confirmLabel: tr('Make a new key') }))) return;
    const r = await run('key', () => api.renewScimKey());
    if (r) { setMade(r.key); res.refetch(); }
  };
  const off = async () => {
    if (!(await confirm({ title: tr('Disconnect the directory?'), message: tr('The accounts and the groups stay as they are. Who leaves the company is no longer suspended here by itself.'), confirmLabel: tr('Disconnect') }))) return;
    if (await run('off', () => api.turnOffScim())) { setMade(null); res.refetch(); }
  };
  return (
    <Panel
      title={tr('Accounts from the directory of the company')}
      subtitle={tr('The directory makes, suspends and deletes the accounts by itself (SCIM 2.0). It never touches an administrator and never gives a role: what a group opens is decided in Groups.')}
      state={<Connected data={res.data} />}
    >
      {confirmUI}
      <Resource {...res} rows={3}>
        {(d) => (
          <div className="space-y-3 text-body">
            {made && (
              <Note tone="good">
                <p>{tr('Write this key in the directory now: it is not shown again.')}</p>
                <OnceOnly label={tr('The key of the directory')} lines={[made]} />
              </Note>
            )}
            {d.on && (
              <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                <div><dt className="text-note text-slate-500">{tr('Address to give it')}</dt><dd className="select-all break-all font-mono text-slate-300">{d.address}</dd></div>
                <div><dt className="text-note text-slate-500">{tr('Its key')}</dt><dd className="text-slate-300">…{d.endsWith} · {d.usedAt ? filled(tr('last used {when}'), { when: <Ago ts={d.usedAt} /> }) : tr('never used')} · {tr('made on {date}', { date: day(d.createdAt) })}</dd></div>
              </dl>
            )}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Field label={tr('The accounts it makes are')} className="basis-60">
                <select className="input" value={d.role} disabled={!!busy} onChange={async (e) => { if (await run('role', () => api.setScimRole(e.target.value))) res.refetch(); }}>
                  <option value="viewer">{tr('View only')}</option>
                  <option value="user">{tr('User')}</option>
                </select>
              </Field>
              <div className="flex flex-wrap gap-2">
                {d.on && <button type="button" className="btn-ghost" disabled={!!busy} onClick={off}>{tr('Disconnect')}</button>}
                <button type="button" className={d.on ? 'btn-ghost' : 'btn-primary'} disabled={!!busy} onClick={renew}>{busy === 'key' && <Spinner />} {d.on ? tr('New key') : tr('Connect: make the key')}</button>
              </div>
            </div>
          </div>
        )}
      </Resource>
    </Panel>
  );
}

/* ------------------------------ passwords and network ----------------------------- */

function Rules() {
  const res = useResource('admin:security', api.adminSecurity);
  const [busy, run] = useAction();
  const toast = useToast();
  const save = async (name, body) => { if (await run(name, () => api.setAdminSecurity(body))) { toast(tr('Saved'), { type: 'success' }); res.refetch(); } };
  return (
    <Resource {...res} rows={6}>
      {(d) => (
        <div className="grid gap-3 lg:grid-cols-2">
          <Passwords key={JSON.stringify(d.passwords)} saved={d.passwords} busy={busy === 'passwords'} onSave={(passwords) => save('passwords', { passwords })} />
          <Network key={d.network.join()} saved={d.network} from={d.from} busy={busy === 'network'} onSave={(network) => save('network', { network })} />
        </div>
      )}
    </Resource>
  );
}

function Passwords({ saved, busy, onSave }) {
  const { value: v, dirty, set, undo } = useDraft(saved);
  const number = (k, min, max) => ({ type: 'number', className: 'input', min, max, required: true, value: v[k], onChange: (e) => set({ [k]: e.target.value === '' ? '' : Number(e.target.value) }) });
  return (
    <Panel title={tr('Passwords')} subtitle={tr('For the ones chosen from now on. A long one that never changes, with a second factor, is worth more than one that changes often.')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={tr('At least this long')}><input {...number('min', 8, 64)} /></Field>
          <Field label={tr('Not one of the last')} hint={tr('0: any')}><input {...number('remember', 0, 10)} /></Field>
          <Field label={tr('Changed every (days)')} hint={tr('0: never')}><input {...number('days', 0, 730)} /></Field>
        </div>
        <Check label={tr('With small letters, capital letters and numbers')} checked={v.mixed} onChange={(mixed) => set({ mixed })} />
        {v.days > 0 && v.days !== saved.days && <Note tone="warn">{tr('Whose password is already older than that has to change it as soon as they open a page, you included.')}</Note>}
        <div className="flex flex-wrap justify-end gap-2"><button type="submit" className="btn-primary" disabled={busy || !dirty}>{busy && <Spinner />} {tr('Save')}</button><Edits dirty={dirty} onUndo={undo} /></div>
      </form>
    </Panel>
  );
}

function Network({ saved, from, busy, onSave }) {
  const [text, setText] = useState(saved.join('\n'));
  const now = lines(text);
  return (
    <Panel title={tr('Networks ISL answers to')} subtitle={tr('One address or range for each line. From elsewhere not even the page to sign in opens. The computer ISL runs on always gets in.')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onSave(now); }}>
        <Field label={tr('Allowed addresses')} hint={tr('Empty: from everywhere. Yours now is {address}.', { address: from })}>
          <textarea className="input min-h-24 font-mono" rows={4} spellCheck={false} placeholder={'10.20.0.0/16\n203.0.113.7'} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div className="flex justify-end"><button type="submit" className="btn-primary" disabled={busy || now.join() === saved.join()}>{busy && <Spinner />} {tr('Save')}</button></div>
      </form>
    </Panel>
  );
}

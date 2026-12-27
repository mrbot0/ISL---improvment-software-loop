import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Spinner, ago } from '../ui.jsx';
import Dialog from '../Dialog.jsx';
import OnceOnly from '../OnceOnly.jsx';
import PasswordDialog from './PasswordDialog.jsx';
import { useAction } from './useAction.js';
import { ROLE, USER_STATUS, word } from './words.js';
import { getLocale, t as tr } from '../../i18n.js';

const STATUS_PILL = { active: 'bg-emerald-500/15 text-emerald-300', pending: 'bg-amber-500/15 text-amber-300', disabled: 'bg-rose-500/15 text-rose-300' };

const RoleSelect = ({ className, ...rest }) => (
  <select className={`input ${className}`} {...rest}>
    {Object.keys(ROLE).map((r) => <option key={r} value={r}>{word(ROLE, r)}</option>)}
  </select>
);

/** Who may use ISL, and as what. */
export default function AdminUsers({ me, onChanged }) {
  const res = useResource('admin:users', api.users);
  const [inviting, setInviting] = useState(false);
  const [resetting, setResetting] = useState(null);
  const [invited, setInvited] = useState(null); // the person whose code is on the screen
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();
  const users = res.data || [];
  const admins = users.filter((u) => u.role === 'admin' && u.status !== 'disabled');

  const change = async (u, fn) => { await run(u.id, fn); res.refetch(); onChanged?.(); };
  const again = async (u) => {
    const r = await run(u.id, () => api.inviteAgain(u.id));
    if (r) setInvited(r);
    res.refetch();
  };
  const forgetPhone = async (u) => {
    if (await confirm({
      title: tr('Turn off the second factor of {email}?', { email: u.email }),
      message: tr('For a phone that was lost with its recovery codes. Make sure it is really this person who asks. They are signed out everywhere, and then the password alone is enough.'),
      confirmLabel: tr('Turn it off'),
    })) change(u, () => api.resetSecondFactor(u.id));
  };
  const remove = async (u) => {
    if (await confirm({
      title: tr('Delete {email}?', { email: u.email }),
      message: tr('The account and its sessions are deleted. This cannot be undone. To only block access, suspend it.'),
      confirmLabel: tr('Delete'),
    })) change(u, () => api.deleteUser(u.id));
  };

  return (
    <div className="space-y-3">
      {confirmUI}
      {invited && (
        <Dialog stay title={tr('Invitation for {email}', { email: invited.email })} message={tr('Give this code to {email}. With it, and only once, they choose the password of the account. It is not shown again: if it is lost, make a new one.', { email: invited.email })} onClose={() => setInvited(null)}>
          <OnceOnly label={tr('Invitation code')} lines={[invited.inviteCode]} />
          <p className="mt-2 text-[11px] text-slate-500">{tr('It is good until {date}.', { date: new Date(invited.invitedUntil).toLocaleDateString(getLocale(), { dateStyle: 'medium' }) })}</p>
          <div className="mt-4 flex justify-end"><button type="button" className="btn-primary" onClick={() => setInvited(null)}>{tr('Close')}</button></div>
        </Dialog>
      )}
      {resetting && (
        <PasswordDialog
          title={tr('New password for {email}', { email: resetting.email })}
          message={tr('Tell this person the new password: ISL does not send it. They are signed out everywhere.')}
          username={resetting.email}
          confirmLabel={tr('Set password')}
          onClose={() => setResetting(null)}
          onSubmit={async (_current, password) => {
            await api.updateUser(resetting.id, { password });
            setResetting(null);
            toast(tr('Password changed'), { type: 'success' });
            res.refetch();
          }}
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <WhoNeedsIt onChanged={() => res.refetch()} />
        <button type="button" onClick={() => setInviting((v) => !v)} aria-expanded={inviting} className={inviting ? 'btn-ghost' : 'btn-primary'}>
          <Icon name={inviting ? 'x' : 'plus'} /> {inviting ? tr('Cancel') : tr('Invite someone')}
        </button>
      </div>
      {inviting && <Invite onDone={(person) => { setInviting(false); setInvited(person); res.refetch(); onChanged?.(); }} />}

      <Resource {...res} emptyTitle={tr('No users')}>
        {(list) => (
          <div className="card overflow-x-auto">
            <table className="table min-w-[640px]">
              <thead>
                <tr>
                  <th scope="col">{tr('Email')}</th>
                  <th scope="col">{tr('Role')}</th>
                  <th scope="col">{tr('Status')}</th>
                  <th scope="col">{tr('Last sign-in')}</th>
                  <th scope="col"><span className="sr-only">{tr('Actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {list.map((u) => {
                  const self = u.id === me?.id;
                  const last = u.role === 'admin' && admins.length <= 1 && u.status !== 'disabled';
                  const off = busy === u.id;
                  return (
                    <tr key={u.id} aria-busy={off}>
                      <td>
                        <div className="font-medium text-slate-200">{u.email}{self && <span className="ml-1 text-[11px] text-slate-500">({tr('you')})</span>}</div>
                        {u.name && <div className="text-[11px] text-slate-500">{u.name}</div>}
                      </td>
                      <td>
                        <RoleSelect
                          className="w-auto py-1 text-[12px]"
                          aria-label={tr('Role of {email}', { email: u.email })}
                          title={last ? tr('The last administrator must stay one.') : undefined}
                          value={u.role}
                          disabled={off || last}
                          onChange={(e) => { const role = e.target.value; change(u, () => api.updateUser(u.id, { role })); }}
                        />
                      </td>
                      <td>
                        <span className={`pill ${STATUS_PILL[u.status] || STATUS_PILL.disabled}`}>{word(USER_STATUS, u.status)}</span>
                        {u.secondFactor && <span className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-300"><Icon name="shield" /> {tr('second factor')}</span>}
                        {u.status === 'pending' && !(u.invitedUntil > Date.now()) && <span className="block text-[11px] text-amber-300">{tr('the code is no longer good')}</span>}
                      </td>
                      <td className="text-[11px] text-slate-500">{u.lastLogin ? ago(u.lastLogin) : '—'}</td>
                      <td>
                        <div className="flex justify-end gap-1">
                          {u.status === 'disabled'
                            ? <button type="button" disabled={off} onClick={() => change(u, () => api.updateUser(u.id, { status: 'active' }))} className="btn-ghost">{tr('Give access again')}</button>
                            : (
                              <>
                                {/* Not for a suspended account: a new password alone does not give access back. */}
                                {u.status === 'pending'
                                  ? <button type="button" disabled={off} onClick={() => again(u)} className="btn-ghost">{tr('New code')}</button>
                                  : <button type="button" disabled={off} onClick={() => setResetting(u)} className="btn-ghost">{tr('New password')}</button>}
                                {u.secondFactor && !self && <button type="button" disabled={off} onClick={() => forgetPhone(u)} className="btn-ghost">{tr('Lost phone')}</button>}
                                <button type="button" disabled={off || self || last} onClick={() => change(u, () => api.updateUser(u.id, { status: 'disabled' }))} className="btn-ghost">{tr('Suspend')}</button>
                              </>
                            )}
                          <button type="button" disabled={off || self || last} onClick={() => remove(u)} className="btn-danger">{tr('Delete')}</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Resource>
    </div>
  );
}

const WHO = [['nobody', 'Whoever wants it'], ['admins', 'Required of administrators'], ['everyone', 'Required of everybody']];

/** Who has to have a second factor. Those who have none yet are asked for it at once, before anything else. */
function WhoNeedsIt({ onChanged }) {
  const res = useResource('admin:security', api.adminSecurity);
  const [busy, run] = useAction();
  if (!res.data) return <span />;
  const save = async (e) => {
    const secondFactor = e.target.value;
    await run('policy', () => api.setAdminSecurity({ secondFactor }));
    res.refetch();
    onChanged();
  };
  return (
    <label className="flex flex-wrap items-center gap-2 text-[12px] text-slate-400">
      {tr('Second factor')}
      <select className="input w-auto py-1 text-[12px]" value={res.data.secondFactor} disabled={!!busy} onChange={save}>
        {WHO.map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}
      </select>
    </label>
  );
}

function Invite({ onDone }) {
  const [values, setValues] = useState({ email: '', name: '', role: 'user' });
  const [busy, run] = useAction();
  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const send = async (e) => {
    e.preventDefault();
    const r = await run('invite', () => api.createUser({ email: values.email.trim(), name: values.name.trim(), role: values.role }));
    if (!r) return;
    onDone(r);
  };
  return (
    <form onSubmit={send} className="card p-4">
      <div className="grid gap-3 text-[12px] text-slate-400 sm:grid-cols-3">
        <label className="block sm:col-span-2">{tr('Email')}<input type="email" className="input mt-1" value={values.email} onChange={set('email')} autoComplete="off" /></label>
        <label className="block">{tr('Role')}<RoleSelect className="mt-1" value={values.role} onChange={set('role')} /></label>
        <label className="block sm:col-span-3">{tr('Name (optional)')}<input className="input mt-1" value={values.name} onChange={set('name')} autoComplete="off" /></label>
      </div>
      <p className="mt-2 text-[11px] text-slate-500">{tr('ISL sends no email. It gives you a code to pass on: with it this person chooses the password.')}</p>
      <div className="mt-3 flex justify-end">
        <button type="submit" disabled={!!busy || !values.email.trim()} className="btn-primary">{busy && <Spinner />} {tr('Invite')}</button>
      </div>
    </form>
  );
}

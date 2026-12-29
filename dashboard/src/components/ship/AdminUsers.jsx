import { useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useFilter } from '../../filters.js';
import { useResource } from '../../hooks.js';
import { RIGHTS } from '../../rights.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useConfirm } from '../ConfirmDialog.jsx';
import Table from '../table/Table.jsx';
import { useTogether } from '../table/together.js';
import { Pill, Spinner, When } from '../ui.jsx';
import Dialog from '../Dialog.jsx';
import OnceOnly from '../OnceOnly.jsx';
import { Check } from '../rules/parts.jsx';
import Person from './Person.jsx';
import { useAction } from './useAction.js';
import { ROLE, USER_STATUS, WHAT_KIND, word } from './words.js';
import { getLocale, t as tr } from '../../i18n.js';

/** Who may use ISL, and as what. The list finds a person; everything about them is on their page. */
export default function AdminUsers({ me, onChanged }) {
  const res = useResource('admin:users', api.users);
  const [open, setOpen] = useFilter('person', '');
  const [confirm, confirmUI] = useConfirm();
  const together = useTogether();
  const [inviting, setInviting] = useState(false);
  const [invited, setInvited] = useState(null); // the person whose code is on the screen
  const admin = me?.role === 'admin';
  const users = useMemo(() => res.data || [], [res.data]);
  const admins = users.filter((u) => u.role === 'admin' && u.status !== 'disabled');
  const changed = () => { res.refetch(); onChanged?.(); };
  const each = async (some, fn, done) => { const ok = await together(some, fn, { done, name: (u) => u.name || u.email }); changed(); return ok; };
  const suspend = async (some) => (await confirm({
    title: some.length === 1 ? tr('Suspend 1 person?') : tr('Suspend {n} people?', { n: some.length }),
    message: tr('They are signed out at once and cannot get in until somebody gives them access again. What they did stays.'),
    confirmLabel: tr('Suspend'),
  })) && each(some, (u) => api.updateUser(u.id, { status: 'disabled' }), tr('Suspended'));

  return (
    <div className="space-y-3">
      {invited && (
        <Dialog stay title={tr('Invitation for {email}', { email: invited.email })} message={tr('Give this code to {email}. With it, and only once, they choose the password of the account. It is not shown again: if it is lost, make a new one.', { email: invited.email })} onClose={() => setInvited(null)}>
          <OnceOnly label={tr('Invitation code')} lines={[invited.inviteCode]} />
          <p className="mt-2 text-note text-slate-500">{tr('It is good until {date}.', { date: new Date(invited.invitedUntil).toLocaleDateString(getLocale(), { dateStyle: 'medium' }) })}</p>
          <div className="mt-4 flex justify-end"><button type="button" className="btn-primary" onClick={() => setInvited(null)}>{tr('Close')}</button></div>
        </Dialog>
      )}
      {open ? (
        <Person
          key={open}
          id={open}
          me={me}
          lastAdmin={admins.length <= 1 && admins[0]?.id === open}
          onBack={() => setOpen('')}
          onChanged={changed}
          onInvited={setInvited}
        />
      ) : (
        <>
          {confirmUI}
          <div className="flex flex-wrap items-center justify-end gap-2 text-body">
            <WhoNeedsIt readOnly={!admin} onChanged={res.refetch} />
            <button type="button" onClick={() => setInviting((v) => !v)} aria-expanded={inviting} className={inviting ? 'btn-ghost' : 'btn-primary'}>
              <Icon name={inviting ? 'x' : 'plus'} /> {inviting ? tr('Cancel') : tr('Invite someone')}
            </button>
          </div>
          {inviting && <Invite me={me} onDone={(person) => { setInviting(false); setInvited(person); changed(); }} />}

          <Resource {...res} emptyTitle={tr('No users')}>
            {() => (
              <Table id="accounts" className="card" name={tr('People')} rows={users} onOpen={(u) => setOpen(u.id)} actions={admin && [
                { label: tr('Suspend'), icon: 'pause', when: (u) => u.status !== 'disabled' && u.id !== me?.id, run: suspend },
                { label: tr('Give access again'), icon: 'unlock', when: (u) => u.status === 'disabled', run: (some) => each(some, (u) => api.updateUser(u.id, { status: 'active' }), tr('They have access again')) },
                { label: tr('Sign out everywhere'), icon: 'logout', when: (u) => u.status !== 'disabled' && u.id !== me?.id, run: (some) => each(some, (u) => api.revokeUserSessions(u.id), tr('Signed out everywhere')) },
              ]} columns={[
                { key: 'person', label: tr('Person'), main: true, filter: 'text', value: (u) => [u.name, u.email].filter(Boolean).join(' · '), render: (u) => <>{u.name || u.email}{u.id === me?.id && <span className="ml-1 text-note font-normal text-slate-500">({tr('you')})</span>}{u.name && <span className="block text-note font-normal text-slate-500">{u.email}</span>}</> },
                { key: 'role', label: tr('Kind of account'), filter: 'choice', raw: (u) => u.role, value: (u) => word(ROLE, u.role) },
                { key: 'rights', label: tr('Looks after'), filter: 'text', value: (u) => (u.role === 'admin' ? tr('everything') : (u.rights || []).map((r) => tr(RIGHTS[r]?.[0] ?? r)).join(', ') || null) },
                { key: 'status', label: tr('Status'), filter: 'choice', raw: (u) => u.status, value: (u) => word(USER_STATUS, u.status), render: (u) => (
                  <>
                    <Pill tone={(USER_STATUS[u.status] || USER_STATUS.disabled).tone}>{word(USER_STATUS, u.status)}</Pill>
                    {u.status === 'pending' && !(u.invitedUntil > Date.now()) && <span className="block text-note text-warn">{tr('the code is no longer good')}</span>}
                  </>
                ) },
                { key: 'factor', label: tr('Second factor'), filter: 'choice', raw: (u) => (u.secondFactor ? 'yes' : 'no'), value: (u) => (u.secondFactor ? tr('yes') : tr('no')) },
                { key: 'last', label: tr('Last sign-in'), filter: 'date', value: (u) => (u.lastLogin ? new Date(u.lastLogin) : null), render: (u) => <When ts={u.lastLogin} /> },
              ]} />
            )}
          </Resource>
        </>
      )}
    </div>
  );
}

const WHO = [['nobody', 'Whoever wants it'], ['admins', 'Required of administrators'], ['everyone', 'Required of everybody']];

/** Who has to have a second factor. Those who have none yet are asked for it at once, before anything else. */
function WhoNeedsIt({ readOnly, onChanged }) {
  const res = useResource('admin:security', api.adminSecurity);
  const [busy, run] = useAction();
  if (!res.data) return null;
  const save = async (e) => {
    const secondFactor = e.target.value;
    await run('policy', () => api.setAdminSecurity({ secondFactor }));
    res.refetch();
    onChanged();
  };
  return (
    <label className="flex flex-wrap items-center gap-2 text-body text-slate-400">
      {tr('Second factor')}
      <select className="input w-auto py-1 text-body" value={res.data.secondFactor} disabled={readOnly || !!busy} onChange={save}>
        {WHO.map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}
      </select>
    </label>
  );
}

function Invite({ me, onDone }) {
  const [values, setValues] = useState({ email: '', name: '', role: 'user', rights: [] });
  const [busy, run] = useAction();
  const admin = me?.role === 'admin';
  const mine = Object.keys(RIGHTS).filter((r) => admin || me?.rights?.includes(r));
  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: e.target.value }));
  const send = async (e) => {
    e.preventDefault();
    const r = await run('invite', () => api.createUser({ email: values.email.trim(), name: values.name.trim(), role: values.role, rights: values.role === 'admin' ? [] : values.rights }));
    if (r) onDone(r);
  };
  return (
    <form onSubmit={send} className="card p-4">
      <div className="grid gap-3 text-body text-slate-400 sm:grid-cols-3">
        <label className="block">{tr('Email')}<input type="email" className="input mt-1" value={values.email} onChange={set('email')} autoComplete="off" /></label>
        <label className="block">{tr('Name (optional)')}<input className="input mt-1" value={values.name} onChange={set('name')} autoComplete="off" /></label>
        <label className="block">{tr('Kind of account')}
          <select className="input mt-1" value={values.role} onChange={set('role')}>
            {Object.keys(ROLE).filter((r) => admin || r !== 'admin').map((r) => <option key={r} value={r}>{word(ROLE, r)}</option>)}
          </select>
          <span className="mt-1 block text-note leading-relaxed text-slate-500">{tr(WHAT_KIND[values.role])}</span>
        </label>
      </div>
      {values.role !== 'admin' && (
        <fieldset className="mt-3">
          <legend className="mb-2 text-body text-slate-400">{tr('Also looks after')}</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {mine.map((r) => <Check key={r} label={tr(RIGHTS[r][0])} checked={values.rights.includes(r)} onChange={(on) => setValues((v) => ({ ...v, rights: on ? [...v.rights, r] : v.rights.filter((x) => x !== r) }))} />)}
          </div>
        </fieldset>
      )}
      <p className="mt-3 text-note text-slate-500">{tr('ISL sends no email. It gives you a code to pass on: with it this person chooses the password.')}</p>
      <div className="mt-3 flex justify-end">
        <button type="submit" disabled={!!busy || !values.email.trim()} className="btn-primary">{busy && <Spinner />} {tr('Invite')}</button>
      </div>
    </form>
  );
}

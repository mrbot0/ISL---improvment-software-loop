import { useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useFilter } from '../../filters.js';
import { useResource } from '../../hooks.js';
import { RIGHTS } from '../../rights.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Empty, Spinner, ago } from '../ui.jsx';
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
  const [text, setText] = useFilter('q', '');
  const [kind, setKind] = useFilter('kind', '');
  const [status, setStatus] = useFilter('status', '');
  const [inviting, setInviting] = useState(false);
  const [invited, setInvited] = useState(null); // the person whose code is on the screen
  const admin = me?.role === 'admin';
  const users = useMemo(() => res.data || [], [res.data]);
  const admins = users.filter((u) => u.role === 'admin' && u.status !== 'disabled');
  const shown = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return users.filter((u) => (!kind || (kind === 'rights' ? u.rights?.length > 0 && u.role !== 'admin' : u.role === kind)) && (!status || u.status === status) && words.every((w) => `${u.email} ${u.name || ''}`.toLowerCase().includes(w)));
  }, [users, text, kind, status]);
  const changed = () => { res.refetch(); onChanged?.(); };

  return (
    <div className="space-y-3">
      {invited && (
        <Dialog stay title={tr('Invitation for {email}', { email: invited.email })} message={tr('Give this code to {email}. With it, and only once, they choose the password of the account. It is not shown again: if it is lost, make a new one.', { email: invited.email })} onClose={() => setInvited(null)}>
          <OnceOnly label={tr('Invitation code')} lines={[invited.inviteCode]} />
          <p className="mt-2 text-[11px] text-slate-500">{tr('It is good until {date}.', { date: new Date(invited.invitedUntil).toLocaleDateString(getLocale(), { dateStyle: 'medium' }) })}</p>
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
          <div className="flex flex-wrap items-center gap-2 text-[12px]" role="search">
            <input type="search" className="input w-56 py-1 text-[12px]" aria-label={tr('Find a person')} placeholder={tr('Find a person')} value={text} onChange={(e) => setText(e.target.value)} />
            <select className="input w-auto py-1 text-[12px]" aria-label={tr('Kind of account')} value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">{tr('Every kind')}</option>
              {Object.keys(ROLE).map((r) => <option key={r} value={r}>{word(ROLE, r)}</option>)}
              <option value="rights">{tr('Looks after something')}</option>
            </select>
            <select className="input w-auto py-1 text-[12px]" aria-label={tr('Status')} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">{tr('Any status')}</option>
              {Object.keys(USER_STATUS).map((s) => <option key={s} value={s}>{word(USER_STATUS, s)}</option>)}
            </select>
            <span role="status" className="text-slate-500">{shown.length < users.length ? tr('{n} of {m} shown', { n: shown.length, m: users.length }) : ''}</span>
            <span className="flex-1" />
            <WhoNeedsIt readOnly={!admin} onChanged={res.refetch} />
            <button type="button" onClick={() => setInviting((v) => !v)} aria-expanded={inviting} className={inviting ? 'btn-ghost' : 'btn-primary'}>
              <Icon name={inviting ? 'x' : 'plus'} /> {inviting ? tr('Cancel') : tr('Invite someone')}
            </button>
          </div>
          {inviting && <Invite me={me} onDone={(person) => { setInviting(false); setInvited(person); changed(); }} />}

          <Resource {...res} emptyTitle={tr('No users')}>
            {() => (shown.length ? (
              <div className="card relative overflow-x-auto">
                <table className="table min-w-[560px]">
                  <thead>
                    <tr>
                      <th scope="col">{tr('Person')}</th>
                      <th scope="col">{tr('Kind of account')}</th>
                      <th scope="col">{tr('Status')}</th>
                      <th scope="col">{tr('Last sign-in')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <button type="button" className="text-left font-medium text-slate-200 hover:underline" onClick={() => setOpen(u.id)}>{u.name || u.email}</button>
                          {u.id === me?.id && <span className="ml-1 text-[11px] text-slate-500">({tr('you')})</span>}
                          {u.name && <div className="text-[11px] text-slate-500">{u.email}</div>}
                        </td>
                        <td>
                          {word(ROLE, u.role)}
                          {u.role !== 'admin' && u.rights?.length > 0 && <div className="text-[11px] text-slate-500">{tr('looks after: {what}', { what: u.rights.map((r) => tr(RIGHTS[r]?.[0] ?? r)).join(', ') })}</div>}
                        </td>
                        <td>
                          <span className={`pill ${(USER_STATUS[u.status] || USER_STATUS.disabled).pill}`}>{word(USER_STATUS, u.status)}</span>
                          {u.secondFactor && <span className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-300"><Icon name="shield" /> {tr('second factor')}</span>}
                          {u.status === 'pending' && !(u.invitedUntil > Date.now()) && <span className="block text-[11px] text-amber-300">{tr('the code is no longer good')}</span>}
                        </td>
                        <td className="text-[11px] text-slate-500">{u.lastLogin ? ago(u.lastLogin) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty icon="search" title={tr('Nobody like this')} hint={tr('Change the words or the filters.')} />)}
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
    <label className="flex flex-wrap items-center gap-2 text-[12px] text-slate-400">
      {tr('Second factor')}
      <select className="input w-auto py-1 text-[12px]" value={res.data.secondFactor} disabled={readOnly || !!busy} onChange={save}>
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
      <div className="grid gap-3 text-[12px] text-slate-400 sm:grid-cols-3">
        <label className="block">{tr('Email')}<input type="email" className="input mt-1" value={values.email} onChange={set('email')} autoComplete="off" /></label>
        <label className="block">{tr('Name (optional)')}<input className="input mt-1" value={values.name} onChange={set('name')} autoComplete="off" /></label>
        <label className="block">{tr('Kind of account')}
          <select className="input mt-1" value={values.role} onChange={set('role')}>
            {Object.keys(ROLE).filter((r) => admin || r !== 'admin').map((r) => <option key={r} value={r}>{word(ROLE, r)}</option>)}
          </select>
          <span className="mt-1 block text-[11px] leading-relaxed text-slate-500">{tr(WHAT_KIND[values.role])}</span>
        </label>
      </div>
      {values.role !== 'admin' && (
        <fieldset className="mt-3">
          <legend className="mb-2 text-[12px] text-slate-400">{tr('Also looks after')}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1.5">
            {mine.map((r) => <Check key={r} label={tr(RIGHTS[r][0])} checked={values.rights.includes(r)} onChange={(on) => setValues((v) => ({ ...v, rights: on ? [...v.rights, r] : v.rights.filter((x) => x !== r) }))} />)}
          </div>
        </fieldset>
      )}
      <p className="mt-3 text-[11px] text-slate-500">{tr('ISL sends no email. It gives you a code to pass on: with it this person chooses the password.')}</p>
      <div className="mt-3 flex justify-end">
        <button type="submit" disabled={!!busy || !values.email.trim()} className="btn-primary">{busy && <Spinner />} {tr('Invite')}</button>
      </div>
    </form>
  );
}

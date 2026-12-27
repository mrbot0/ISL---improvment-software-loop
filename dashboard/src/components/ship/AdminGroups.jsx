import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { roleName } from '../../rights.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Empty, Spinner } from '../ui.jsx';
import { Field, Note } from '../rules/parts.jsx';
import { useAction } from './useAction.js';

const FROM = { here: 'who is in it is decided here', sso: 'who is in it is said by the sign-in of the company', scim: 'who is in it is said by the directory of the company' };
const nameOf = (p) => p.name || p.email;

/** People put together, so that a role is given once to all of them. */
export default function AdminGroups({ me }) {
  const res = useResource('admin:groups', api.groups);
  const people = useResource('admin:users', api.users);
  const roles = useResource('admin:roles', api.adminRoles);
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const admin = me?.role === 'admin';
  const act = async (name, fn) => { const r = await run(name, fn); if (r) res.refetch(); return r; };
  const remove = async (g) => {
    if (!(await confirm({ title: tr('Delete the group {name}?', { name: g.name }), message: tr('Nobody loses their account. The {n} people in it go back to the role they had without it.', { n: g.members.length }), confirmLabel: tr('Delete') }))) return;
    if (await act('delete', () => api.deleteGroup(g.id))) setOpen(null);
  };
  return (
    <div className="space-y-3">
      {confirmUI}
      <div className="flex flex-wrap items-start gap-3">
        <p className="min-w-0 max-w-3xl flex-1 basis-72 text-[12px] leading-relaxed text-slate-500">{tr('A role given to a group is of everybody in it. Several groups add up, and a role given to one person counts more than the ones of their groups.')}</p>
        <button type="button" className={adding ? 'btn-ghost' : 'btn-primary'} aria-expanded={adding} onClick={() => setAdding(!adding)}><Icon name={adding ? 'x' : 'plus'} /> {adding ? tr('Cancel') : tr('New group')}</button>
      </div>
      {adding && <NewGroup admin={admin} busy={busy === 'new'} onSave={async (body) => { if (await act('new', () => api.createGroup(body))) setAdding(false); }} />}
      <Resource {...res} rows={4}>
        {(d) => (!d.groups.length ? <Empty icon="users" title={tr('No group yet')} hint={tr('Make one for each team, and give it its role in the projects.')} /> : (
          <ul className="space-y-2">
            {d.groups.map((g) => (
              <li key={g.id} className="card">
                <button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 p-3 text-left" aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? null : g.id)}>
                  <Icon name={open === g.id ? 'chevron-down' : 'chevron-right'} />
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block text-[13px] font-medium text-slate-200">{g.name}</span>
                    <span className="block text-[11px] text-slate-500">{[g.description, tr(FROM[g.source])].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="text-[12px] text-slate-400">{g.members.length === 1 ? tr('1 person') : tr('{n} people', { n: g.members.length })}</span>
                </button>
                {open === g.id && <Group g={g} data={d} admin={admin} people={people.data || []} roles={roles.data?.roles || []} busy={!!busy} act={act} onDelete={() => remove(g)} />}
              </li>
            ))}
          </ul>
        ))}
      </Resource>
    </div>
  );
}

function NewGroup({ admin, busy, onSave }) {
  const [v, setV] = useState({ name: '', description: '', externalId: '' });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  return (
    <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); onSave({ name: v.name.trim(), description: v.description.trim(), ...(v.externalId.trim() && { externalId: v.externalId.trim() }) }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tr('Name')}><input className="input" required maxLength={120} data-autofocus value={v.name} onChange={set('name')} /></Field>
        <Field label={tr('What it is for (optional)')}><input className="input" maxLength={300} value={v.description} onChange={set('description')} /></Field>
        {admin && <Field className="sm:col-span-2" label={tr('Its name in the sign-in of the company (optional)')} hint={tr('With it, who is in the group is what the company says each time somebody signs in, and is not changed here.')}><input className="input" maxLength={300} value={v.externalId} onChange={set('externalId')} /></Field>}
      </div>
      <div className="flex justify-end"><button type="submit" className="btn-primary" disabled={busy || !v.name.trim()}>{busy && <Spinner />} {tr('Create the group')}</button></div>
    </form>
  );
}

function Group({ g, data, admin, people, roles, busy, act, onDelete }) {
  const [who, setWho] = useState('');
  const [where, setWhere] = useState('');
  const [role, setRole] = useState('');
  const outside = people.filter((p) => !g.members.some((m) => m.id === p.id));
  const places = [...(data.everywhere ? [{ id: '*', name: tr('Every project that is not closed'), mayGive: true }] : []), ...data.projects].filter((p) => p.mayGive);
  const here = (r) => (r.projectId === '*' ? tr('Every project that is not closed') : r.projectName);
  const may = (r) => places.some((p) => p.id === r.projectId);
  return (
    <div className="grid gap-4 border-t border-ink-800 p-4 lg:grid-cols-2">
      <section className="space-y-2">
        <h4 className="text-[12px] font-medium text-slate-300">{tr('Who is in it')}</h4>
        {!g.members.length && <p className="text-[12px] text-slate-500">{tr('Nobody yet.')}</p>}
        <ul className="max-h-64 divide-y divide-ink-800 overflow-y-auto">
          {g.members.map((m) => (
            <li key={m.id} className="flex items-center gap-2 py-1.5 text-[12px]">
              <span className="min-w-0 flex-1 truncate text-slate-300" title={m.email}>{nameOf(m)}{m.status === 'disabled' && <span className="text-slate-500"> ({tr('suspended')})</span>}</span>
              {g.source === 'here' && <button type="button" className="btn-ghost" disabled={busy} aria-label={tr('Take {who} out of the group', { who: nameOf(m) })} onClick={() => act('member', () => api.leaveGroup(g.id, m.id))}><Icon name="x" /></button>}
            </li>
          ))}
        </ul>
        {g.source !== 'here' ? <Note>{tr('People come and go as the company says: there is nothing to change here.')}</Note> : outside.length > 0 && (
          <form className="flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act('member', () => api.joinGroup(g.id, who))) setWho(''); }}>
            <Field label={tr('Person')} className="min-w-0 flex-1">
              <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
                <option value="" disabled>{tr('Choose a person')}</option>
                {outside.map((p) => <option key={p.id} value={p.id}>{p.name ? `${p.name} (${p.email})` : p.email}</option>)}
              </select>
            </Field>
            <button type="submit" className="btn-primary" disabled={busy || !who}>{tr('Add')}</button>
          </form>
        )}
      </section>
      <section className="space-y-2">
        <h4 className="text-[12px] font-medium text-slate-300">{tr('What it opens')}</h4>
        {!g.roles.length && !g.others && <p className="text-[12px] text-slate-500">{tr('Nothing yet: people in it have their usual role.')}</p>}
        <ul className="divide-y divide-ink-800">
          {g.roles.map((r) => (
            <li key={r.projectId} className="flex flex-wrap items-center gap-2 py-1.5 text-[12px]">
              <span className="min-w-0 flex-1 basis-32 text-slate-300">{here(r)}</span>
              <span className="text-slate-400">{roleName(r.role, r.roleName)}</span>
              {may(r) && <button type="button" className="btn-ghost" disabled={busy} aria-label={tr('Take away the role in {project}', { project: here(r) })} onClick={() => act('role', () => api.takeGroupRole(g.id, r.projectId))}><Icon name="x" /></button>}
            </li>
          ))}
        </ul>
        {g.others > 0 && <p className="text-[11px] text-slate-500">{tr('And {n} more, in projects you do not see.', { n: g.others })}</p>}
        {places.length > 0 && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act('role', () => api.giveGroupRole(g.id, where, role))) { setWhere(''); setRole(''); } }}>
            <Field label={tr('Project')} className="min-w-0 flex-1 basis-36">
              <select className="input" value={where} onChange={(e) => setWhere(e.target.value)}>
                <option value="" disabled>{tr('Choose a project')}</option>
                {places.map((p) => <option key={p.id} value={p.id}>{p.name}{p.closed ? ` (${tr('closed')})` : ''}</option>)}
              </select>
            </Field>
            <Field label={tr('Role')} className="min-w-0 flex-1 basis-32">
              <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="" disabled>{tr('Choose a role')}</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{roleName(r.id, r.name)}</option>)}
              </select>
            </Field>
            <button type="submit" className="btn-primary" disabled={busy || !where || !role}>{tr('Give')}</button>
          </form>
        )}
      </section>
      <div className="flex flex-wrap items-end justify-between gap-3 border-t border-ink-800 pt-3 lg:col-span-2">
        {admin && g.source !== 'scim' ? <Tie key={g.externalId || ''} g={g} busy={busy} onSave={(externalId) => act('tie', () => api.updateGroup(g.id, { externalId }))} /> : <span />}
        <button type="button" className="btn-danger" disabled={busy} onClick={onDelete}>{tr('Delete the group')}</button>
      </div>
    </div>
  );
}

function Tie({ g, busy, onSave }) {
  const [v, setV] = useState(g.externalId || '');
  return (
    <form className="flex min-w-0 flex-1 basis-72 items-end gap-2" onSubmit={(e) => { e.preventDefault(); onSave(v.trim()); }}>
      <Field label={tr('Its name in the sign-in of the company (optional)')} className="min-w-0 flex-1"><input className="input" maxLength={300} value={v} onChange={(e) => setV(e.target.value)} /></Field>
      <button type="submit" className="btn-ghost" disabled={busy || v.trim() === (g.externalId || '')}>{tr('Save')}</button>
    </form>
  );
}

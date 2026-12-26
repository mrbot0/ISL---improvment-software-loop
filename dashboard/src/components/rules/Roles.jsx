import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import { Empty, ago } from '../ui.jsx';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { useAction } from './hooks.js';
import { Field, Note, Panel } from './parts.jsx';

const ROLES = { viewer: 'Can look', operator: 'Runs the fleet', approver: 'Approves', owner: 'Sets the rules', auditor: 'Checks the record' };
const CAPABILITIES = {
  'project.read': 'see the project and its results',
  'code.read': 'read the code and the changes',
  'loop.run': 'start and stop the fleet and the checks',
  'backlog.write': 'add and order the work to do',
  'scope.write': 'choose what the fleet works on, when and with which models',
  'review.decide': 'approve or refuse changes',
  'deploy.promote': 'release the changes',
  'governance.write': 'change the rules of this page',
  'roles.write': 'give and take away roles',
  'audit.read': 'read the record of what was done',
  'evidence.read': 'read the evidence of each change',
};
export const roleName = (r) => (ROLES[r] ? tr(ROLES[r]) : r);
const personName = (p) => p.name || p.email || p.userId || p.id;

export default function Roles({ toast }) {
  const res = useResource('governance-roles', () => api.roles());
  const mine = res.data?.capabilities?.[res.data?.you?.role] || [];
  const canGrant = mine.includes('roles.write');
  return (
    <div className="space-y-3">
      <Resource {...res} rows={5} isEmpty={(d) => !d?.roles}>
        {(d) => (
          <>
            <People data={d} canGrant={canGrant} toast={toast} onChanged={res.refetch} />
            <Panel title={tr('What each role can do')}>
              <div className="grid gap-3 sm:grid-cols-2">
                {d.roles.map((r) => (
                  <div key={r} className={`rounded-lg border p-3 ${r === d.you?.role ? 'border-brand/50' : 'border-ink-800'}`}>
                    <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-slate-200">{roleName(r)} <span className="font-mono text-[11px] font-normal text-slate-500">{r}</span>{r === d.you?.role && <span className="text-[11px] font-normal text-brand-light">{tr('this is you')}</span>}</div>
                    <ul className="mt-1.5 space-y-0.5 text-[11px] leading-relaxed text-slate-400">
                      {(d.capabilities[r] || []).map((c) => <li key={c}>{CAPABILITIES[c] ? tr(CAPABILITIES[c]) : c}</li>)}
                    </ul>
                  </div>
                ))}
              </div>
            </Panel>
          </>
        )}
      </Resource>
    </div>
  );
}

function People({ data, canGrant, toast, onChanged }) {
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const grants = data.grants || [];
  const grant = async (userId, role) => { if (await act(() => api.grantRole(userId, role), tr('Role given'))) onChanged(); };
  const revoke = async (g) => {
    const sure = await confirm({
      title: tr('Take the role away from {who}?', { who: personName(g) }),
      message: tr('Without a role of their own, people go back to the usual one: they run the fleet, or only look if their account is a viewer.'),
      confirmLabel: tr('Take away'),
    });
    if (sure && (await act(() => api.revokeRole(g.userId), tr('Role taken away')))) onChanged();
  };
  return (
    <Panel title={tr('People in this project')} subtitle={tr('Who may do what, in this project only. Administrators can do everything in every project. Nobody can approve a change they wrote themselves.')}>
      {confirmUI}
      {!canGrant && <Note>{tr('Your role is “{role}”: you can read this page. To change a role, ask who sets the rules of this project.', { role: roleName(data.you?.role) })}</Note>}
      {!grants.length && <Empty icon="users" title={tr('No role has been given yet')} hint={tr('Everybody has the usual one: users run the fleet, viewers only look, administrators do the rest.')} />}
      {grants.length > 0 && (
        <ul className="divide-y divide-ink-800">
          {grants.map((g) => (
            <li key={g.userId} className="flex flex-wrap items-center gap-2 py-2">
              <div className="min-w-0 flex-1 basis-40">
                <div className="truncate text-[12px] text-slate-200">{personName(g)}</div>
                <div className="truncate text-[11px] text-slate-500">{tr('given by {who}, {when}', { who: g.grantedBy || '—', when: ago(g.grantedAt) })}</div>
              </div>
              {canGrant ? (
                <>
                  <select className="input w-44" aria-label={tr('Role of {who}', { who: personName(g) })} value={g.role} disabled={busy} onChange={(e) => grant(g.userId, e.target.value)}>
                    {data.roles.map((r) => <option key={r} value={r}>{roleName(r)}</option>)}
                  </select>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => revoke(g)} aria-label={tr('Take the role away from {who}', { who: personName(g) })}><Icon name="trash" /></button>
                </>
              ) : <span className="text-[12px] text-slate-300">{roleName(g.role)}</span>}
            </li>
          ))}
        </ul>
      )}
      {canGrant && <Give data={data} grants={grants} busy={busy} onGive={grant} />}
    </Panel>
  );
}

/** The list of accounts is for administrators; an owner who is not one can still change the roles above. */
function Give({ data, grants, busy, onGive }) {
  const users = useResource('governance-users', () => api.users());
  const [who, setWho] = useState('');
  const [role, setRole] = useState('approver');
  if (users.error) {
    return <Note>{users.error.status === 403 ? tr('Only an administrator sees the list of people. Ask one to add somebody here.') : tr('The list of people could not be read: {why}', { why: users.error.message })}</Note>;
  }
  const people = (Array.isArray(users.data) ? users.data : []).filter((u) => u.role !== 'admin' && u.status !== 'disabled' && !grants.some((g) => g.userId === u.id));
  if (!users.data) return null;
  if (!people.length) return <p className="text-[12px] text-slate-500">{tr('There is nobody else to give a role to. New people are invited in Admin.')}</p>;
  const chosen = people.some((u) => u.id === who) ? who : '';
  return (
    <form className="flex flex-wrap items-end gap-2 border-t border-ink-800 pt-3" onSubmit={(e) => { e.preventDefault(); onGive(chosen, role); setWho(''); }}>
      <Field label={tr('Person')} className="min-w-0 flex-1 basis-44">
        <select className="input" value={chosen} onChange={(e) => setWho(e.target.value)}>
          <option value="" disabled>{tr('Choose a person')}</option>
          {people.map((u) => <option key={u.id} value={u.id}>{personName(u)}</option>)}
        </select>
      </Field>
      <Field label={tr('Role')} className="min-w-0 flex-1 basis-44">
        <select className="input" value={role} onChange={(e) => setRole(e.target.value)}>{data.roles.map((r) => <option key={r} value={r}>{roleName(r)}</option>)}</select>
      </Field>
      <button type="submit" className="btn-primary" disabled={busy || !chosen}>{tr('Give the role')}</button>
    </form>
  );
}

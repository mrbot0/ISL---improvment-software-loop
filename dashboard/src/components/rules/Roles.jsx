import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { lookAs } from '../../lookingAs.js';
import { CAPABILITIES, GROUPS, roleName } from '../../rights.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import RoleUntil, { untilWords } from '../RoleUntil.jsx';
import { ago, Empty, Pill } from '../ui.jsx';
import { useAction } from './hooks.js';
import { Field, Note, Panel } from './parts.jsx';

const personName = (p) => p.name || p.email || p.userId || p.id;

/** Who may do what in the project that is open. */
export default function Roles({ toast }) {
  const res = useResource('governance-roles', () => api.roles());
  const canGrant = !!res.data?.you?.capabilities?.includes('roles.write');
  return (
    <Resource {...res} rows={5} isEmpty={(d) => !d?.roles}>
      {(d) => (
        <div className="space-y-3">
          <Doors closed={d.closed} projectId={d.projectId} canGrant={canGrant} toast={toast} onChanged={res.refetch} />
          <People data={d} canGrant={canGrant} toast={toast} onChanged={res.refetch} />
          {d.groupRoles?.length > 0 && <GroupsHere data={d} />}
          <WhatTheyDo data={d} canGrant={canGrant} />
        </div>
      )}
    </Resource>
  );
}

/** Whether the project is there for everybody, or only for who was given a role in it. */
function Doors({ closed, projectId, canGrant, toast, onChanged }) {
  const [busy, act] = useAction(toast);
  const change = async () => {
    if (!(await act(() => api.closeProject(projectId, !closed), closed ? tr('Everybody sees the project again') : tr('Only who has a role sees the project')))) return;
    onChanged();
    invalidateResource('projects');
  };
  return (
    <Panel
      title={tr('Who sees this project')}
      subtitle={closed
        ? tr('Closed: only the people below and the administrators. For the others it is not even in the list.')
        : tr('Open: everybody has the usual role of their kind of account. Users run the fleet, viewers only look.')}
      state={closed ? <Pill icon="lock">{tr('closed')}</Pill> : null}
      action={canGrant && <button type="button" className="btn-ghost" disabled={busy} onClick={change}><Icon name={closed ? 'unlock' : 'lock'} /> {closed ? tr('Open it to everybody') : tr('Close it')}</button>}
    />
  );
}

function People({ data, canGrant, toast, onChanged }) {
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const [editing, setEditing] = useState(null);
  const roles = data.roles.map((id) => ({ id, name: data.names?.[id] }));
  const called = (id) => roleName(id, data.names?.[id]);
  const grants = data.grants || [];
  const grant = async (userId, role, until) => { const ok = await act(() => api.grantRole(userId, role, until), tr('Role given')); if (ok) { setEditing(null); onChanged(); } return ok; };
  const revoke = async (g) => {
    const sure = await confirm({
      title: tr('Take the role away from {who}?', { who: personName(g) }),
      message: data.closed
        ? tr('The project is closed: without a role this person does not see it any more.')
        : tr('Without a role of their own, people go back to the usual one: they run the fleet, or only look if their account is a viewer.'),
      confirmLabel: tr('Take away'),
    });
    if (sure && (await act(() => api.revokeRole(g.userId), tr('Role taken away')))) onChanged();
  };
  return (
    <Panel title={tr('People in this project')} subtitle={tr('Who may do what, in this project only. Administrators can do everything in every project. Who starts a change does not approve it, unless nobody else could.')}>
      {confirmUI}
      {!canGrant && <Note>{tr('Your role is “{role}”: you can read this page. To change a role, ask who sets the rules of this project.', { role: called(data.you?.role) })}</Note>}
      {!grants.length && <Empty icon="users" title={tr('No role has been given yet')} hint={data.closed ? tr('Only administrators see the project.') : tr('Everybody has the usual one: users run the fleet, viewers only look, administrators do the rest.')} />}
      {grants.length > 0 && (
        <ul className="divide-y divide-ink-800">
          {grants.map((g) => (
            <li key={g.userId} className="py-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1 basis-40">
                  <div className="truncate text-body text-slate-200">{personName(g)}</div>
                  <div className="truncate text-note text-slate-500">
                    {tr('given by {who}, {when}', { who: g.grantedBy || '—', when: ago(g.grantedAt) })}
                    {g.until && <> · {g.ended ? <span className="text-warn">{tr('ended {when}', { when: ago(g.until) })}</span> : untilWords(g.until)}</>}
                  </div>
                </div>
                <span className={`text-body ${g.ended ? 'text-slate-500 line-through' : 'text-slate-300'}`}>{called(g.role)}</span>
                {canGrant && (
                  <>
                    <button type="button" className="btn-ghost" disabled={busy} aria-expanded={editing === g.userId} onClick={() => setEditing(editing === g.userId ? null : g.userId)} aria-label={tr('Change the role of {who}', { who: personName(g) })}>{tr('Change')}</button>
                    <button type="button" className="btn-ghost" disabled={busy} onClick={() => revoke(g)} aria-label={tr('Take the role away from {who}', { who: personName(g) })}><Icon name="trash" /></button>
                  </>
                )}
              </div>
              {editing === g.userId && (
                <div className="mt-2 rounded-lg border border-ink-800 p-3">
                  <RoleUntil roles={roles} value={g.role} until={g.ended ? null : g.until} busy={busy} label={tr('Save')} onCancel={() => setEditing(null)} onSave={(role, until) => grant(g.userId, role, until)} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canGrant && <Give people={data.people || []} roles={roles} grants={grants} busy={busy} onGive={grant} />}
    </Panel>
  );
}

/** The groups of the company that open this project. They are looked after in Admin, by whoever looks after the people. */
const GroupsHere = ({ data }) => (
  <Panel title={tr('Groups in this project')} subtitle={tr('Everybody in the group has the role, unless they were given one of their own. Groups are changed in Admin.')}>
    <ul className="divide-y divide-ink-800">
      {data.groupRoles.map((g) => (
        <li key={`${g.id}|${g.everywhere}`} className="flex flex-wrap items-center gap-2 py-2 text-body">
          <span className="min-w-0 flex-1 basis-40">
            <span className="block truncate text-slate-200">{g.name}</span>
            <span className="block text-note text-slate-500">{g.people === 1 ? tr('1 person') : tr('{n} people', { n: g.people })}{g.everywhere && ` · ${tr('in every project that is not closed')}`}</span>
          </span>
          <span className="text-slate-300">{roleName(g.role, data.names?.[g.role])}</span>
        </li>
      ))}
    </ul>
  </Panel>
);

function Give({ people: all, roles, grants, busy, onGive }) {
  const [who, setWho] = useState('');
  const people = all.filter((u) => !grants.some((g) => g.userId === u.id));
  if (!people.length) return <p className="text-body text-slate-500">{tr('There is nobody else to give a role to. New people are invited in Admin.')}</p>;
  const chosen = people.some((u) => u.id === who) ? who : '';
  return (
    <div className="border-t border-ink-800 pt-3">
      <RoleUntil key={grants.length} roles={roles} busy={busy || !chosen} label={tr('Give the role')} onSave={(role, until) => onGive(chosen, role, until)}>
        <Field label={tr('Person')} className="min-w-0 flex-1 basis-44">
          <select className="input" value={chosen} onChange={(e) => setWho(e.target.value)}>
            <option value="" disabled>{tr('Choose a person')}</option>
            {people.map((u) => <option key={u.id} value={u.id}>{u.name ? `${u.name} (${u.email})` : u.email}</option>)}
          </select>
        </Field>
      </RoleUntil>
    </div>
  );
}

/** One role at a time, with all that can be allowed: what is missing says as much as what is there. */
function WhatTheyDo({ data, canGrant }) {
  const [shown, setShown] = useState(data.roles.includes(data.you?.role) ? data.you.role : data.roles[0]);
  const has = data.capabilities[shown] || [];
  // A role can be put on by who could give it, and nobody gives more than they have.
  const mayPutOn = canGrant && has.every((c) => data.you.capabilities.includes(c));
  return (
    <Panel title={tr('What each role can do')} subtitle={tr('A company can make its own roles, in Admin, Roles.')}
      action={mayPutOn && <button type="button" className="btn-ghost" onClick={() => lookAs(shown)}><Icon name="eye" /> {tr('Look at ISL as this role')}</button>}
    >
      <div role="group" aria-label={tr('Roles')} className="flex flex-wrap gap-2">
        {data.roles.map((r) => (
          <button key={r} type="button" aria-pressed={r === shown} onClick={() => setShown(r)} className={`rounded-lg border px-2.5 py-1 text-body ${r === shown ? 'border-ink-500 bg-ink-800 text-white' : 'border-ink-800 text-slate-400 hover:text-slate-200'}`}>
            {roleName(r, data.names?.[r])}{r === data.you?.role && <span className="ml-1.5 text-note text-slate-500">({tr('yours')})</span>}
          </button>
        ))}
      </div>
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(data.groups || {}).map(([group, list]) => (
          <div key={group}>
            <h4 className="text-body font-medium text-slate-200">{tr(GROUPS[group] ?? group)}</h4>
            <ul className="mt-1 space-y-1 text-body">
              {list.map((c) => {
                const yes = has.includes(c);
                return (
                  <li key={c} className={`flex items-start gap-2 ${yes ? 'text-slate-300' : 'text-slate-500'}`}>
                    <span className={`mt-0.5 ${yes ? 'text-good' : ''}`}><Icon name={yes ? 'check' : 'minus'} label={yes ? tr('yes') : tr('no')} /></span>
                    {tr(CAPABILITIES[c] ?? c)}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </Panel>
  );
}

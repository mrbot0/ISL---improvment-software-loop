import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { CAPABILITIES, GROUPS, roleName } from '../../rights.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Spinner } from '../ui.jsx';
import { Field, Note } from '../rules/parts.jsx';
import { useAction } from './useAction.js';
import More from '../More.jsx';
import Edits from '../Edits.jsx';
import { lookAs } from '../../lookingAs.js';
import { nameOfACopy } from '../../words.js';

/** The roles that can be given in the projects: the ones of ISL, and the ones made here by copying one and ticking. */
export default function AdminRoles({ me }) {
  const res = useResource('admin:roles', api.adminRoles);
  const [editing, setEditing] = useState(null); // {id?, name, description, capabilities}
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();
  const admin = me?.role === 'admin';
  const again = () => { res.refetch(); invalidateResource('governance-roles'); };
  const save = async ({ id, ...body }) => {
    if (!(await run('save', () => (id ? api.updateRole(id, body) : api.createRole(body))))) return;
    toast(id ? tr('The role has changed for everybody who has it') : tr('Role created'), { type: 'success' });
    setEditing(null);
    again();
  };
  const remove = async (r) => {
    if (!(await confirm({ title: tr('Delete the role {name}?', { name: r.name }), message: tr('Nobody has it now. This cannot be undone.'), confirmLabel: tr('Delete') }))) return;
    if (await run(r.id, () => api.deleteRole(r.id))) again();
  };
  return (
    <div className="space-y-3">
      {confirmUI}
      <p className="max-w-3xl text-body leading-relaxed text-slate-500">{tr('A role says what somebody may do in a project. It is given in the page of a person, or in Policy, Roles. The five that come with ISL do not change: copy the one that is closest, and tick what is missing.')}</p>
      <Resource {...res} rows={8} isEmpty={(d) => !d?.roles?.length}>
        {(d) => (
          <>
            {editing && <Editor key={editing.id || editing.from} role={editing} data={d} busy={busy === 'save'} onSave={save} onCancel={() => setEditing(null)} />}
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {d.roles.map((r) => (
                <li key={r.id} className="card flex items-start gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-lead font-medium text-slate-200">{roleName(r.id, r.name)}</div>
                    {r.description && <p className="mt-0.5 text-body leading-relaxed text-slate-400">{r.description}</p>}
                    <p className="mt-0.5 text-note leading-relaxed text-slate-500">
                      {tr('allows {n} things of {all}', { n: r.capabilities.length, all: Object.keys(CAPABILITIES).length })}
                      <br />
                      {r.builtIn ? tr('comes with ISL') : tr('made here')} · {!r.held ? tr('given to nobody') : r.held === 1 ? tr('1 person has it') : tr('{n} people have it', { n: r.held })}
                    </p>
                  </div>
                  {admin && (
                    <More of={roleName(r.id, r.name)} actions={[
                      { label: tr('Look at ISL as this role'), icon: 'eye', hint: tr('You see ISL as somebody with this role and no other right. Nothing can be changed until you go back.'), onClick: () => lookAs(r.id) },
                      !r.builtIn && { label: tr('Change'), icon: 'edit', disabled: !!busy, onClick: () => setEditing(r) },
                      { label: tr('Duplicate'), icon: 'copy', hint: tr('A new role that starts from this one'), disabled: !!busy, onClick: () => setEditing({ from: r.id, name: nameOfACopy(roleName(r.id, r.name), d.roles.map((x) => roleName(x.id, x.name))), description: r.description || '', capabilities: r.capabilities }) },
                      !r.builtIn && !r.held && { label: tr('Delete'), icon: 'trash', disabled: !!busy, onClick: () => remove(r), danger: true },
                    ]} />
                  )}
                </li>
              ))}
            </ul>
            <Matrix data={d} />
          </>
        )}
      </Resource>
    </div>
  );
}

/** What each role may do, side by side. */
const Matrix = ({ data }) => (
  <div className="card relative overflow-x-auto" tabIndex={0} role="region" aria-label={tr('What each role may do')}>
    <table className="table" style={{ minWidth: 260 + data.roles.length * 96 }}>
      <caption className="sr-only">{tr('What each role may do')}</caption>
      <thead>
        <tr><th scope="col">{tr('What it allows')}</th>{data.roles.map((r) => <th key={r.id} scope="col" className="text-center">{roleName(r.id, r.name)}</th>)}</tr>
      </thead>
      {Object.entries(data.groups).map(([group, list]) => (
        <tbody key={group}>
          <tr><th scope="rowgroup" colSpan={data.roles.length + 1} className="bg-ink-850 px-3 py-1.5 text-left text-note font-semibold text-slate-300">{tr(GROUPS[group] ?? group)}</th></tr>
          {list.map((c) => (
            <tr key={c}>
              <th scope="row" className="border-b border-ink-800/60 px-3 py-2 text-left font-normal text-slate-300">{tr(CAPABILITIES[c] ?? c)}</th>
              {data.roles.map((r) => {
                const yes = r.capabilities.includes(c);
                return <td key={r.id} className={`text-center ${yes ? 'text-good' : 'text-slate-500'}`}><Icon name={yes ? 'check' : 'minus'} label={yes ? tr('yes') : tr('no')} /></td>;
              })}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  </div>
);

function Editor({ role, data, busy, onSave, onCancel }) {
  const [v, setV] = useState({ name: role.name, description: role.description || '', capabilities: role.capabilities });
  const has = (c) => v.capabilities.includes(c);
  // What one cannot do without comes with it, and cannot be taken away while it is needed.
  const wantedBy = (c) => (c === 'project.read' ? ['*'] : v.capabilities.filter((x) => data.needs[x] === c));
  const tick = (c, on) => setV((now) => ({ ...now, capabilities: on ? [...new Set([...now.capabilities, c, data.needs[c]].filter(Boolean))] : now.capabilities.filter((x) => x !== c) }));
  return (
    <form className="card-main space-y-4 p-4" onSubmit={(e) => { e.preventDefault(); onSave({ ...(role.id && { id: role.id }), ...v, name: v.name.trim() }); }}>
      <h3 className="text-lead font-semibold text-white">{role.id ? tr('Change {name}', { name: role.name }) : tr('A new role, from “{role}”', { role: roleName(role.from, data.roles.find((r) => r.id === role.from)?.name) })}</h3>
      {role.held > 0 && <Note tone="warn">{role.held === 1 ? tr('1 person has it: the change is good for them at once.') : tr('{n} people have it: the change is good for them at once.', { n: role.held })}</Note>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tr('Name')}><input className="input" required maxLength={60} data-autofocus placeholder={tr('For example: release manager')} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label={tr('What it is for (optional)')}><input className="input" maxLength={300} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(data.groups).map(([group, list]) => (
          <fieldset key={group} className="min-w-0">
            <legend className="mb-1.5 text-body font-medium text-slate-200">{tr(GROUPS[group] ?? group)}</legend>
            <div className="space-y-2">
              {list.map((c) => {
                const needed = has(c) && wantedBy(c).length > 0;
                return (
                  <label key={c} className={`flex items-start gap-2 text-body ${needed ? 'text-slate-500' : 'cursor-pointer text-slate-300'}`} title={needed ? tr('Something else that is ticked needs it') : undefined}>
                    <input type="checkbox" className="mt-0.5 accent-pick" checked={has(c)} disabled={needed} onChange={(e) => tick(c, e.target.checked)} />
                    {tr(CAPABILITIES[c] ?? c)}
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {role.id && <Edits />}
        <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || !v.name.trim()}>{busy && <Spinner />} {role.id ? tr('Save') : tr('Create the role')}</button>
      </div>
    </form>
  );
}

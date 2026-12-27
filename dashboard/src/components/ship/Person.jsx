import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { getLocale, t as tr } from '../../i18n.js';
import { RIGHTS, roleName } from '../../rights.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import RoleUntil, { untilWords } from '../RoleUntil.jsx';
import { SessionList } from '../Sessions.jsx';
import { useToast } from '../Toast.jsx';
import { Spinner, ago } from '../ui.jsx';
import { useDraft } from '../rules/hooks.js';
import { Check, Field, Note, Panel } from '../rules/parts.jsx';
import PasswordDialog from './PasswordDialog.jsx';
import { useAction } from './useAction.js';
import { ROLE, USER_STATUS, WHAT_KIND, word } from './words.js';

/** One account: who they are, what they open and why, where they are signed in, and what they did last. */
export default function Person({ id, me, lastAdmin, onBack, onChanged, onInvited }) {
  const res = useResource(`admin:user:${id}`, () => api.person(id));
  const roles = useResource('admin:roles', api.adminRoles);
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const [resetting, setResetting] = useState(false);
  const toast = useToast();
  const change = async (name, fn, done) => {
    const r = await run(name, fn);
    if (r && done) toast(done, { type: 'success' });
    res.refetch();
    onChanged();
    return r;
  };

  return (
    <div className="space-y-3">
      {confirmUI}
      <button type="button" className="btn-ghost" onClick={onBack}><Icon name="chevron-left" /> {tr('All the people')}</button>
      <Resource {...res} rows={8}>
        {(d) => {
          const u = d.user;
          const self = u.id === me?.id;
          const off = !!busy;
          const again = async () => { const r = await change('invite', () => api.inviteAgain(u.id)); if (r) onInvited(r); };
          const forgetPhone = async () => {
            if (await confirm({
              title: tr('Turn off the second factor of {email}?', { email: u.email }),
              message: tr('For a phone that was lost with its recovery codes. Make sure it is really this person who asks. They are signed out everywhere, and then the password alone is enough.'),
              confirmLabel: tr('Turn it off'),
            })) change('factor', () => api.resetSecondFactor(u.id));
          };
          const remove = async () => {
            if (!(await confirm({
              title: tr('Delete {email}?', { email: u.email }),
              message: tr('The account and its sessions are deleted. This cannot be undone. To only block access, suspend it.'),
              confirmLabel: tr('Delete'),
            }))) return;
            if (await run('delete', () => api.deleteUser(u.id))) { onChanged(); onBack(); }
          };
          return (
            <>
              {resetting && (
                <PasswordDialog
                  title={tr('New password for {email}', { email: u.email })}
                  message={tr('Tell this person the new password: ISL does not send it. They are signed out everywhere.')}
                  username={u.email}
                  confirmLabel={tr('Set password')}
                  onClose={() => setResetting(false)}
                  onSubmit={async (_current, password) => {
                    await api.updateUser(u.id, { password });
                    setResetting(false);
                    toast(tr('Password changed'), { type: 'success' });
                    res.refetch();
                  }}
                />
              )}
              <section className="card flex flex-wrap items-start gap-x-4 gap-y-3 p-4">
                <div className="min-w-0 flex-1 basis-60">
                  <h3 className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-white">
                    <span className="break-all">{u.name || u.email}</span>
                    <span className={`pill ${(USER_STATUS[u.status] || USER_STATUS.disabled).pill}`}>{word(USER_STATUS, u.status)}</span>
                    {self && <span className="text-[11px] font-normal text-slate-500">{tr('you')}</span>}
                  </h3>
                  <p className="mt-0.5 text-[12px] text-slate-500">
                    {[u.name && u.email, u.lastLogin ? tr('last signed in {time}', { time: ago(u.lastLogin) }) : tr('never signed in'), u.secondFactor ? tr('second factor on') : tr('no second factor')].filter(Boolean).join(' · ')}
                  </p>
                  {u.status === 'pending' && !(u.invitedUntil > Date.now()) && <p className="text-[12px] text-amber-300">{tr('the code is no longer good')}</p>}
                </div>
                {d.may.change && (
                  <div className="flex flex-wrap gap-1.5">
                    {u.status === 'disabled' ? <button type="button" disabled={off} onClick={() => change('status', () => api.updateUser(u.id, { status: 'active' }))} className="btn-primary">{tr('Give access again')}</button> : (
                      <>
                        {/* Not for a suspended account: a new password alone does not give access back. */}
                        {d.may.takeOver && (u.status === 'pending'
                          ? <button type="button" disabled={off} onClick={again} className="btn-ghost">{tr('New code')}</button>
                          : <button type="button" disabled={off} onClick={() => setResetting(true)} className="btn-ghost">{tr('New password')}</button>)}
                        {d.may.takeOver && u.secondFactor && !self && <button type="button" disabled={off} onClick={forgetPhone} className="btn-ghost">{tr('Lost phone')}</button>}
                        {!self && !lastAdmin && <button type="button" disabled={off} onClick={() => change('status', () => api.updateUser(u.id, { status: 'disabled' }))} className="btn-ghost">{tr('Suspend')}</button>}
                      </>
                    )}
                    {d.may.takeOver && !self && !lastAdmin && <button type="button" disabled={off} onClick={remove} className="btn-danger">{tr('Delete')}</button>}
                  </div>
                )}
              </section>
              {!d.may.change && <Note>{tr('This person may do more than you: only an administrator can change this account.')}</Note>}

              <Account key={`${u.role}|${u.updatedAt}`} data={d} lastAdmin={lastAdmin} busy={busy} onSave={(patch) => change('account', () => api.updateUser(u.id, patch), tr('Saved'))} />
              <Belongs data={d} busy={off} onUntie={async () => {
                if (await confirm({ title: tr('Untie {email} from the account of the company?', { email: u.email }), message: tr('They are signed out everywhere, and the keys of their scripts stop working. The next time, whoever signs in there with this address gets this account.'), confirmLabel: tr('Untie') })) change('untie', () => api.untieCompany(u.id));
              }} />
              <Projects data={d} roles={roles.data?.roles || []} busy={off} onGive={(p, role, until) => change(p.id, () => (role ? api.givePersonRole(u.id, p.id, role, until) : api.takePersonRole(u.id, p.id)), role ? tr('Role given') : tr('Role taken away'))} />

              <div className="grid gap-3 lg:grid-cols-2">
                <Panel
                  title={tr('Where they are signed in')}
                  action={d.may.change && d.sessions.length > 1 && <button type="button" className="btn-ghost" disabled={off} onClick={() => change('sessions', () => api.revokeUserSessions(u.id), tr('Signed out everywhere'))}>{tr('Sign out everywhere')}</button>}
                >
                  {d.sessions.length ? <SessionList sessions={d.sessions} busy={off} onEnd={d.may.change ? (s) => change('session', () => api.endPersonSession(u.id, s.id), tr('Signed out there')) : null} /> : <p className="text-[12px] text-slate-500">{tr('Nowhere now.')}</p>}
                </Panel>
                <Panel title={tr('Keys for scripts')}>
                  {!d.keys.length && <p className="text-[12px] text-slate-500">{tr('No key yet')}</p>}
                  <ul className="divide-y divide-ink-800">
                    {d.keys.map((k) => (
                      <li key={k.id} className="flex items-center gap-3 py-2 text-[12px]">
                        <span className="min-w-0 flex-1">
                          <span className="text-slate-200">{k.name} <span className="font-mono text-[11px] text-slate-500">…{k.endsWith}</span></span>
                          <span className="block text-[11px] text-slate-500">{k.expired ? tr('ended {when}', { when: ago(k.expiresAt) }) : untilWords(k.expiresAt)} · {k.usedAt ? tr('last used {when}', { when: ago(k.usedAt) }) : tr('never used')}</span>
                        </span>
                        {d.may.change && <button type="button" className="btn-ghost" disabled={off} onClick={() => change('key', () => api.removePersonKey(u.id, k.id), tr('Key removed: whatever used it no longer gets in'))} aria-label={tr('Remove the key {name}', { name: k.name })}><Icon name="trash" /></button>}
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>
              <Panel title={tr('What they did last')}>
                {!d.activity.length && <p className="text-[12px] text-slate-500">{tr('Nothing recorded yet')}</p>}
                <ul className="max-h-64 divide-y divide-ink-800 overflow-y-auto" tabIndex={d.activity.length ? 0 : undefined} aria-label={tr('What they did last')}>
                  {d.activity.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5 text-[11px]">
                      <span className="w-24 shrink-0 text-slate-500" title={new Date(a.ts).toLocaleString(getLocale())}>{ago(a.ts)}</span>
                      <span className="font-mono text-slate-300">{a.action}</span>
                      <span className="min-w-0 break-all text-slate-500">{a.target}</span>
                    </li>
                  ))}
                </ul>
              </Panel>
              {d.may.administer && <PersonalData user={u} mayErase={!self && !lastAdmin} busy={off} onErase={async (email) => { if (await run('erase', () => api.erasePerson(u.id, email))) { toast(tr('Deleted, with their name'), { type: 'success' }); onChanged(); onBack(); } }} />}
            </>
          );
        }}
      </Resource>
    </div>
  );
}

/** The name, the kind of account, and what they may do with ISL itself. */
function Account({ data, lastAdmin, busy, onSave }) {
  const { user: u, may } = data;
  // An administrator has every right without any being written down: none is there to keep when they stop being one.
  const { value, dirty, set } = useDraft({ name: u.name || '', role: u.role, rights: u.role === 'admin' ? [] : u.rights });
  const wasAdmin = u.role === 'admin' && value.role !== 'admin';
  const save = (e) => {
    e.preventDefault();
    const changed = (k) => JSON.stringify(value[k]) !== JSON.stringify(u[k] || '');
    onSave({
      ...(changed('name') && { name: value.name.trim() }),
      ...(changed('role') && { role: value.role }),
      ...(value.role !== 'admin' && (wasAdmin || changed('rights')) && { rights: value.rights }),
    });
  };
  const kinds = Object.keys(ROLE).filter((r) => may.administer || r !== 'admin' || r === u.role);
  return (
    <Panel title={tr('Account')} subtitle={tr('What this person is in every project, before a role of their own, and what they may do with ISL itself.')}>
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={tr('Name')}><input className="input" maxLength={80} autoComplete="off" disabled={!may.change} value={value.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label={tr('Kind of account')} hint={lastAdmin ? tr('The last administrator must stay one.') : tr(WHAT_KIND[value.role])}>
            <select className="input" disabled={!may.change || lastAdmin} value={value.role} onChange={(e) => set({ role: e.target.value })}>
              {kinds.map((r) => <option key={r} value={r}>{word(ROLE, r)}</option>)}
            </select>
          </Field>
        </div>
        {value.role !== 'admin' && (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-[12px] text-slate-400">{tr('Also looks after')}</legend>
            <div className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
              {Object.entries(RIGHTS).map(([id, [label, hint]]) => (
                <Check key={id} label={tr(label)} hint={tr(hint)} checked={value.rights.includes(id)} disabled={!may.change || !may.rights.includes(id)} onChange={(on) => set({ rights: Object.keys(RIGHTS).filter((r) => (r === id ? on : value.rights.includes(r))) })} />
              ))}
            </div>
          </fieldset>
        )}
        {may.change && <div className="flex justify-end"><button type="submit" className="btn-primary" disabled={!dirty || !!busy}>{busy === 'account' && <Spinner />} {tr('Save')}</button></div>}
      </form>
    </Panel>
  );
}

const SOURCE = { sso: 'signed in with the account of the company', scim: 'made by the directory of the company' };
const hostOf = (url) => { try { return new URL(url).hostname; } catch { return url; } };

/** Their groups, and the account of the company they sign in with. Nothing to say, nothing shown. */
function Belongs({ data, busy, onUntie }) {
  const { groups = [], company = [], user, may } = data;
  if (!groups.length && !company.length && !SOURCE[user.source]) return null;
  return (
    <Panel title={tr('In the company')}>
      <dl className="grid gap-x-6 gap-y-3 text-[12px] sm:grid-cols-2">
        <div>
          <dt className="text-[11px] text-slate-500">{tr('Groups')}</dt>
          <dd className="mt-1 flex flex-wrap gap-1.5 text-slate-300">{groups.length ? groups.map((g) => <span key={g.id} className="pill bg-ink-800 text-slate-300">{g.name}</span>) : tr('none')}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-500">{tr('Account of the company')}</dt>
          <dd className="mt-1 text-slate-300">
            {!company.length && (SOURCE[user.source] ? tr(SOURCE[user.source]) : tr('none'))}
            {company.map((c) => <span key={c.issuer} className="block">{hostOf(c.issuer)} <span className="text-slate-500">· {tr('since {date}', { date: new Date(c.linkedAt).toLocaleDateString(getLocale()) })}</span></span>)}
            {company.length > 0 && may.administer && <button type="button" className="btn-ghost mt-1" disabled={busy} onClick={onUntie}>{tr('Untie')}</button>}
          </dd>
        </div>
      </dl>
    </Panel>
  );
}

/** What the law lets people ask for: a copy of what ISL knows about them, and to be taken away. */
function PersonalData({ user, mayErase, busy, onErase }) {
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  return (
    <Panel title={tr('Personal data')} subtitle={tr('For who asks what ISL knows about them, or asks to be deleted.')} action={<a className="btn-ghost" href={`/api/admin/users/${user.id}/data`} download><Icon name="download" /> {tr('Download a copy')}</a>}>
      {mayErase && !asking && <button type="button" className="btn-danger" disabled={busy} onClick={() => setAsking(true)}>{tr('Delete the person and their name')}</button>}
      {mayErase && asking && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); onErase(typed.trim()); }}>
          <Note tone="warn">
            <p>{tr('The account goes away, and in what ISL keeps their name becomes a code. This cannot be undone.')}</p>
            <p>{tr('It stays where it cannot be changed: in the sealed record of who did what until that is thrown away, in the history of git, and in the backups already made.')}</p>
          </Note>
          <Field label={tr('Write {email} to confirm', { email: user.email })}><input className="input" autoComplete="off" data-autofocus value={typed} onChange={(e) => setTyped(e.target.value)} /></Field>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => { setAsking(false); setTyped(''); }}>{tr('Cancel')}</button>
            <button type="submit" className="btn-danger" disabled={busy || typed.trim().toLowerCase() !== user.email}>{tr('Delete for ever')}</button>
          </div>
        </form>
      )}
    </Panel>
  );
}

const WHY = {
  administrator: 'administrators do everything, in every project',
  usual: 'the usual one, from the kind of account',
  closed: 'the project is closed to who has no role in it',
};

/** The role in every project, and where it comes from. */
function Projects({ data, roles, busy, onGive }) {
  const [editing, setEditing] = useState(null);
  return (
    <Panel title={tr('In the projects')} subtitle={tr('A role given here is good for one project. Without one, people have the usual role of their kind of account.')}>
      {!data.projects.length && <p className="text-[12px] text-slate-500">{tr('No project you can see.')}</p>}
      <ul className="divide-y divide-ink-800">
        {data.projects.map((p) => (
          <li key={p.id} className="py-2 text-[12px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="min-w-0 flex-1 basis-40">
                <span className="font-medium text-slate-200">{p.name}</span>
                {p.closed && <span className="pill ml-2 bg-ink-800 text-slate-400"><Icon name="lock" /> {tr('closed')}</span>}
                <span className="block text-[11px] text-slate-500">{p.from === 'given' ? (p.until ? tr('given, {until}', { until: untilWords(p.until) }) : tr('given to this person')) : p.from === 'group' ? tr('from their groups: {names}', { names: (p.groups || []).join(', ') }) : tr(WHY[p.from])}</span>
              </span>
              <span className={p.role ? 'text-slate-300' : 'text-slate-500'}>{roleName(p.role, p.roleName)}</span>
              {p.mayChange && editing !== p.id && <button type="button" className="btn-ghost" onClick={() => setEditing(p.id)} aria-label={tr('Change the role in {project}', { project: p.name })}>{tr('Change')}</button>}
            </div>
            {editing === p.id && (
              <div className="mt-2 rounded-lg border border-ink-800 p-3">
                <RoleUntil
                  roles={roles}
                  value={p.from === 'given' ? p.role : ''}
                  until={p.until}
                  usual={!p.usual ? tr('None: the project is closed') : p.usualGroups?.length ? tr('The one of their groups: {role}', { role: roleName(p.usual, p.usualName) }) : tr('The usual one: {role}', { role: roleName(p.usual, p.usualName) })}
                  busy={busy}
                  label={tr('Save')}
                  onCancel={() => setEditing(null)}
                  onSave={async (role, until) => { if (await onGive(p, role, until)) setEditing(null); }}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

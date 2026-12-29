import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import Table from '../table/Table.jsx';
import { useTogether } from '../table/together.js';
import { usePages } from '../table/usePages.js';
import { CardHead, Empty, Pill, When } from '../ui.jsx';
import { useAction } from './useAction.js';
import { ROLE, word } from './words.js';
import { browserName } from '../Sessions.jsx';
import { hasRight } from '../../rights.js';
import { getLocale, t as tr } from '../../i18n.js';

/** Every codebase ISL knows, with the archived ones. */
export function AdminProjects({ onNavigate }) {
  const res = useResource('admin:projects', api.projects);
  const [busy, run] = useAction();
  const toast = useToast();
  const active = res.data?.active?.id;
  const open = async (id) => {
    const r = await run(id, () => api.switchProject(id));
    if (r) toast(tr('Project switched'), { type: 'success' });
    res.refetch();
  };
  return (
    <section className="card">
      <CardHead title={tr('Projects')}>
        <button type="button" onClick={() => onNavigate?.('projects')} className="btn-ghost">{tr('Manage projects')}</button>
      </CardHead>
      <Resource {...res} isEmpty={(d) => !d?.list?.length} emptyIcon="projects" emptyTitle={tr('No projects yet')} emptyHint={tr('They are made from the Projects page.')}>
        {(d) => (
          <Table id="codebases" name={tr('Projects')} rows={d.list} columns={[
            { key: 'name', label: tr('Project'), main: true, filter: 'text' },
            { key: 'state', label: tr('Status'), filter: 'choice', value: (p) => (p.id === active ? tr('in use') : p.archived ? tr('archived') : tr('active')), raw: (p) => (p.id === active ? 'used' : p.archived ? 'archived' : 'active'), render: (p) => (
              <span className="flex flex-wrap gap-2">
                {p.id === active ? <Pill tone="good">{tr('in use')}</Pill> : p.archived ? <Pill tone="quiet">{tr('archived')}</Pill> : !p.closed && '—'}
                {p.closed && <Pill icon="lock">{tr('closed')}</Pill>}
              </span>
            ) },
            { key: 'codePath', label: tr('Folder'), className: 'break-all font-mono text-note' },
            { key: 'baseBranch', label: tr('Branch') },
            { key: 'context', label: tr('Context'), value: (p) => (p.contextReady ? tr('ready') : tr('to be built')) },
            { key: 'use', label: tr('Actions'), hideLabel: true, sortable: false, filter: false, file: false, fixed: true, className: 'text-right', render: (p) => p.id !== active && !p.archived && <button type="button" disabled={!!busy} onClick={() => open(p.id)} className="btn-ghost">{tr('Use this one')}</button> },
          ]} />
        )}
      </Resource>
    </section>
  );
}

/** Who is signed in now. */
export function AdminSessions({ me }) {
  const res = useResource('admin:sessions', api.adminSessions, { interval: SAFETY_NET_MS });
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const together = useTogether();
  const toast = useToast();
  const until = (ts) => new Date(ts).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
  const endThese = async (some) => {
    if (!(await confirm({
      title: some.length === 1 ? tr('End this session?') : tr('End {n} sessions?', { n: some.length }),
      message: some.some((s) => s.userId === me?.id) ? tr('Some are yours: if this browser is one of them, you will have to sign in again.') : tr('Those browsers have to sign in again. Nothing of what was saved is lost.'),
      confirmLabel: tr('End them'),
    }))) return false;
    const ok = await together(some, (s) => api.endPersonSession(s.userId, s.id), { done: tr('Signed out there'), name: (s) => s.email });
    res.refetch();
    return ok;
  };
  const end = async (s) => {
    if (!(await confirm({
      title: tr('Sign {email} out everywhere?', { email: s.email }),
      message: s.userId === me?.id ? tr('This is your account: you will have to sign in again here too.') : tr('Every browser of this person has to sign in again.'),
      confirmLabel: tr('Sign out'),
    }))) return;
    if (await run(s.userId, () => api.revokeUserSessions(s.userId))) toast(tr('Signed out everywhere'), { type: 'success' });
    res.refetch();
  };
  return (
    <section className="card">
      {confirmUI}
      <CardHead title={tr('Open sessions')} />
      <Resource {...res}>
        {(rows) => (
          <Table id="sessions" name={tr('Open sessions')} rows={rows}
            actions={hasRight(me, 'users.manage') && [{ label: tr('End these sessions'), icon: 'logout', run: endThese }]}
            columns={[
              { key: 'email', label: tr('Who'), main: true, filter: 'text' },
              { key: 'role', label: tr('Kind of account'), filter: 'choice', raw: (s) => s.role, value: (s) => word(ROLE, s.role) },
              { key: 'browser', label: tr('Browser'), value: (s) => (s.agent ? browserName(s.agent) : null), render: (s) => (s.agent ? <span title={s.agent}>{browserName(s.agent)}</span> : '—') },
              { key: 'ip', label: tr('Address') },
              { key: 'since', label: tr('Since'), value: (s) => new Date(s.createdAt), render: (s) => <When ts={s.createdAt} /> },
              { key: 'ends', label: tr('Ends'), value: (s) => new Date(s.expiresAt), render: (s) => until(s.expiresAt) },
              hasRight(me, 'users.manage') && { key: 'out', label: tr('Sign out'), hideLabel: true, sortable: false, filter: false, file: false, fixed: true, className: 'text-right', render: (s) => <button type="button" disabled={!!busy} onClick={() => end(s)} aria-label={tr('Sign {email} out', { email: s.email })} className="btn-ghost">{tr('Sign out')}</button> },
            ]} />
        )}
      </Resource>
    </section>
  );
}

/** Who did what on the platform, newest first. */
export function AdminAudit() {
  const res = usePages('audit', api.auditPage, { interval: SAFETY_NET_MS });
  return (
    <section className="card">
      <CardHead title={tr('Who did what')} />
      <Resource {...res} isEmpty={() => false} rows={6}>
        {() => (
          <Table id="audit" name={tr('Who did what')} maxHeight="60vh" rows={res.rows} more={res.more} empty={<Empty icon="report" title={tr('Nothing recorded yet')} hint={tr('What somebody changes is written here, with who did it and when.')} />} columns={[
            { key: 'when', label: tr('When'), filter: 'date', value: (r) => new Date(r.ts), render: (r) => <When ts={r.ts} /> },
            { key: 'who', label: tr('Who'), filter: 'text', value: (r) => r.actor, className: 'break-words' },
            { key: 'what', label: tr('What'), filter: 'text', value: (r) => r.action, className: 'break-all font-mono text-note' },
            { key: 'target', label: tr('On what'), filter: 'text', className: 'break-all' },
          ]} />
        )}
      </Resource>
    </section>
  );
}

/** The facts of the installation, for whoever looks after it. */
export function AdminServer() {
  const res = useResource('admin:system', api.adminSystem, { interval: SAFETY_NET_MS });
  return (
    <section className="card">
      <CardHead title={tr('Server')} />
      <Resource {...res} rows={6}>
        {(s) => {
          const hours = Math.floor(s.uptimeSec / 3600);
          const rows = [
            [tr('Version'), s.version], ['Node', s.node], [tr('Up for'), `${hours} h ${Math.floor((s.uptimeSec % 3600) / 60)} min`], [tr('Memory in use'), `${s.memoryMB} MB`],
            [tr('Project in use'), s.activeProject], [tr('Projects'), s.projects], [tr('Users'), s.users], [tr('Open sessions'), s.activeSessions],
            [tr('Rules in the catalogue'), s.bestPractices], [tr('Model for the work'), s.ollama?.model], [tr('Model for the chat'), s.ollama?.chatModel], [tr('Model server'), s.ollama?.host],
          ];
          return (
            <dl className="grid gap-x-6 gap-y-1 p-4 text-body sm:grid-cols-2">
              {rows.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-3 border-b border-ink-800/50 py-1">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="break-all text-right text-slate-300">{v ?? '—'}</dd>
                </div>
              ))}
            </dl>
          );
        }}
      </Resource>
    </section>
  );
}

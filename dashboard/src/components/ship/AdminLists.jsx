import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { CardHead, ago } from '../ui.jsx';
import { useAction } from './useAction.js';
import { ROLE, word } from './words.js';
import { browserName } from '../Sessions.jsx';
import { hasRight } from '../../rights.js';
import Icon from '../Icon.jsx';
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
      <Resource {...res} isEmpty={(d) => !d?.list?.length} emptyIcon="projects" emptyTitle={tr('No projects yet')}>
        {(d) => (
          <div className="relative overflow-x-auto">
            <table className="table min-w-[640px]">
              <thead>
                <tr>
                  <th scope="col">{tr('Project')}</th><th scope="col">{tr('Folder')}</th><th scope="col">{tr('Branch')}</th><th scope="col">{tr('Context')}</th>
                  <th scope="col"><span className="sr-only">{tr('Actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {d.list.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span className="font-medium text-slate-200">{p.name}</span>
                      {p.id === active && <span className="pill ml-2 bg-emerald-500/15 text-emerald-300">{tr('in use')}</span>}
                      {p.archived && <span className="pill ml-2 bg-ink-800 text-slate-500">{tr('archived')}</span>}
                      {p.closed && <span className="pill ml-2 bg-ink-800 text-slate-400"><Icon name="lock" /> {tr('closed')}</span>}
                    </td>
                    <td className="break-all font-mono text-[11px]">{p.codePath}</td>
                    <td>{p.baseBranch || '—'}</td>
                    <td>{p.contextReady ? tr('ready') : tr('to be built')}</td>
                    <td className="text-right">{p.id !== active && !p.archived && <button type="button" disabled={!!busy} onClick={() => open(p.id)} className="btn-ghost">{tr('Use this one')}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
  const toast = useToast();
  const until = (ts) => new Date(ts).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });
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
      <Resource {...res} emptyTitle={tr('Nobody is signed in')}>
        {(rows) => (
          <ul className="divide-y divide-ink-800">
            {rows.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[12px]">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="font-medium text-slate-200">{s.email}</span>
                  <span className="block text-[11px] text-slate-500">{[s.ip, tr('since {time}', { time: ago(s.createdAt) }), tr('ends {date}', { date: until(s.expiresAt) })].filter(Boolean).join(' · ')}</span>
                  {s.agent && <span className="block truncate text-[11px] text-slate-500" title={s.agent}>{browserName(s.agent)}</span>}
                </span>
                <span className="text-[11px] text-slate-400">{word(ROLE, s.role)}</span>
                {hasRight(me, 'users.manage') && <button type="button" disabled={!!busy} onClick={() => end(s)} aria-label={tr('Sign {email} out', { email: s.email })} className="btn-ghost">{tr('Sign out')}</button>}
              </li>
            ))}
          </ul>
        )}
      </Resource>
    </section>
  );
}

/** Who did what on the platform, newest first. */
export function AdminAudit() {
  const res = useResource('admin:audit', () => api.audit(300), { interval: SAFETY_NET_MS });
  return (
    <section className="card">
      <CardHead title={tr('Who did what')} />
      <Resource {...res} emptyTitle={tr('Nothing recorded yet')} rows={6}>
        {(rows) => (
          <div className="relative max-h-[60vh] overflow-auto" tabIndex={0} role="region" aria-label={tr('Who did what')}>
            <table className="table min-w-[560px]">
              <thead><tr><th scope="col">{tr('When')}</th><th scope="col">{tr('Who')}</th><th scope="col">{tr('What')}</th><th scope="col">{tr('On what')}</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap text-[11px]" title={new Date(r.ts).toLocaleString(getLocale())}>{ago(r.ts)}</td>
                    <td className="text-[11px]">{r.actor}</td>
                    <td className="font-mono text-[11px]">{r.action}</td>
                    <td className="break-all text-[11px]">{r.target || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
            <dl className="grid gap-x-6 gap-y-1 p-4 text-[12px] sm:grid-cols-2">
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

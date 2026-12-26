import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import { CreateProject, EditProject } from '../components/project/ProjectForms.jsx';
import { PageHeader, ago } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

/**
 * The folders ISL can work on, one at a time. Adding, changing and archiving is for administrators.
 * Opening another one moves the whole fleet, for everybody.
 */
export default function Projects({ user, activeId, onSwitch, toast }) {
  const res = useResource('projects', api.projects, { interval: SAFETY_NET_MS });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmUI] = useConfirm();
  const isAdmin = user?.role === 'admin';
  const current = activeId ?? res.data?.active?.id;
  const root = res.data?.active?.codePath;

  const run = async (fn, done) => {
    setBusy(true);
    try {
      await fn();
      toast?.(done, { type: 'success' });
    } catch (e) {
      toast?.(tr(e.message), { type: 'error' });
    } finally {
      invalidateResource('projects');
      setBusy(false);
    }
  };

  const archive = async (p) => {
    const sure = await confirm({
      title: tr('Archive {name}?', { name: p.name }),
      message: tr('It leaves this list, and that is all. Nothing is deleted: the code folder, the runs and what ISL has learned about it stay where they are. You can bring it back whenever you want.'),
      confirmLabel: tr('Archive'),
      tone: 'primary',
    });
    if (sure) await run(() => api.archiveProject(p.id), tr('Project archived'));
  };

  return (
    <>
      <div className="mx-auto max-w-5xl space-y-4">
        <PageHeader title={tr('Projects')} subtitle={tr('The codebases ISL can improve. It works on one at a time.')}>
          {isAdmin && !creating && <button type="button" onClick={() => setCreating(true)} className="btn-primary"><Icon name="plus" /> {tr('New project')}</button>}
        </PageHeader>

        {creating && <CreateProject root={root} onClose={() => setCreating(false)} toast={toast} />}

        <Resource {...res} isEmpty={(d) => !d?.list?.length} emptyIcon="projects" emptyTitle={tr('No projects yet')} emptyHint={tr('Add one to tell ISL which folder to work on.')}>
          {({ list }) => {
            const archived = list.filter((p) => p.archived);
            return (
              <>
                <ul className="card divide-y divide-ink-800">
                  {list.filter((p) => !p.archived).map((p) => (
                    <li key={p.id}>
                      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                        <div className="min-w-0 flex-1 basis-60">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="min-w-0 break-words text-[13px] font-medium text-slate-200">{p.name}</h3>
                            {p.id === current && <span className="pill bg-sky-500/15 text-sky-300">{tr('open now')}</span>}
                            <span className={`pill ${p.contextReady ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>{p.contextReady ? tr('Context ready') : tr('Context to complete')}</span>
                          </div>
                          <div className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{p.codePath}</div>
                          {p.description && <p className="mt-0.5 text-[12px] text-slate-400">{say(p.description)}</p>}
                          <p className="mt-0.5 text-[11px] text-slate-500">
                            {tr('Added {when}', { when: ago(p.createdAt) })}{p.baseBranch && <> · {tr('Base branch: {name}', { name: p.baseBranch })}</>}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {isAdmin && <button type="button" aria-expanded={editing === p.id} aria-label={`${tr('Edit')}: ${p.name}`} onClick={() => setEditing(editing === p.id ? null : p.id)} className="btn-ghost"><Icon name="edit" /> {tr('Edit')}</button>}
                          {isAdmin && p.id !== current && <button type="button" disabled={busy} aria-label={`${tr('Archive')}: ${p.name}`} onClick={() => archive(p)} className="btn-ghost">{tr('Archive')}</button>}
                          {p.id !== current && <button type="button" disabled={busy} aria-label={`${tr('Open')}: ${p.name}`} onClick={() => run(() => onSwitch(p.id), tr('Project switched'))} className="btn-primary">{tr('Open')}</button>}
                        </div>
                      </div>
                      {isAdmin && editing === p.id && <EditProject project={p} isActive={p.id === current} root={root} onReopen={onSwitch} onClose={() => setEditing(null)} toast={toast} />}
                    </li>
                  ))}
                </ul>

                {archived.length > 0 && (
                  <details className="card">
                    <summary className="cursor-pointer px-4 py-3 text-[13px] text-slate-400">{archived.length === 1 ? tr('1 archived project') : tr('{n} archived projects', { n: archived.length })}</summary>
                    <ul className="divide-y divide-ink-800 border-t border-ink-800">
                      {archived.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                          <div className="min-w-0 flex-1 basis-60">
                            <div className="break-words text-[12px] text-slate-300">{p.name}</div>
                            <div className="break-all font-mono text-[11px] text-slate-500">{p.codePath}</div>
                          </div>
                          {isAdmin && <button type="button" disabled={busy} aria-label={`${tr('Bring back')}: ${p.name}`} onClick={() => run(() => api.updateProject(p.id, { archived: false }), tr('The project is back in the list'))} className="btn-ghost"><Icon name="undo" /> {tr('Bring back')}</button>}
                        </li>
                      ))}
                    </ul>
                    <p className="border-t border-ink-800 px-4 py-2 text-[11px] text-slate-500">{tr('An archived project is only out of sight: its code and everything ISL recorded about it are still there.')}</p>
                  </details>
                )}
              </>
            );
          }}
        </Resource>
      </div>
      {confirmUI}
    </>
  );
}

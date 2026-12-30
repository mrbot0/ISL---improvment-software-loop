import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import FirstRun from '../components/project/FirstRun.jsx';
import NewProject from '../components/project/NewProject.jsx';
import { EditProject } from '../components/project/ProjectForms.jsx';
import ProjectPlaces from '../components/project/ProjectPlaces.jsx';
import ProjectFigures from '../components/project/ProjectFigures.jsx';
import { Ago, filled, PageHeader, Pill } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';
import { hasRight } from '../rights.js';
import ChangeHistory from '../components/ChangeHistory.jsx';
import More from '../components/More.jsx';

/**
 * The folders ISL can work on. Adding one is for who looks after the projects, changing and archiving it for who is responsible
 * for it too (`mayChange`, which the server decides). Opening another one moves the
 * main team, for everybody; or it gets a team of its own, and the two work together.
 */
export default function Projects({ user, activeId, events, onSwitch, onNavigate, toast }) {
  const res = useResource('projects', api.projects, { interval: SAFETY_NET_MS });
  const figures = useResource('projects-overview', api.projectsOverview, { interval: SAFETY_NET_MS });
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [starting, setStarting] = useState(null); // the project being taken to its first run
  const [looking, setLooking] = useState(null); // the project whose history is open
  const [busy, setBusy] = useState(false);
  const mayManage = hasRight(user, 'projects.manage');
  const current = activeId ?? res.data?.active?.id;
  const administers = user?.role === 'admin';
  const root = administers ? res.data?.active?.codePath : ''; // the others start from the folders they can choose among
  const teamOf = (id) => res.data?.teams?.find((t) => t.id === id);
  const reopen = (id) => (teamOf(id) ? api.startTeam(id) : id !== current && id === res.data?.open ? api.switchProject(id) : onSwitch(id));

  const run = async (fn, done, undo) => {
    setBusy(true);
    try {
      await fn();
      toast?.(done, { type: 'success', undo });
    } catch (e) {
      toast?.(tr(e.message), { type: 'error' });
    } finally {
      invalidateResource('projects');
      setBusy(false);
    }
  };

  // Nothing is deleted: the code, the runs and what ISL has learned stay where they are, and it can come back.
  const archive = (p) => run(() => api.archiveProject(p.id), tr('Project archived'), () => api.updateProject(p.id, { archived: false }).then(() => invalidateResource('projects')));

  return (
    <>
      <div className="page">
        <PageHeader title={tr('Projects')} subtitle={tr('The codebases ISL can improve. Opening one moves the main team there; another one can have a team of its own, and they work together.')}>
          {mayManage && !creating && <button type="button" data-key="n" onClick={() => setCreating(true)} className="btn-primary"><Icon name="plus" /> {tr('New project')}</button>}
        </PageHeader>

        {creating && <NewProject root={root} onClose={() => setCreating(false)} onCreated={(p) => { setCreating(false); setStarting(p); }} toast={toast} />}
        {starting && <FirstRun key={starting.id} project={starting} activeId={current} events={events} onSwitch={onSwitch} onNavigate={onNavigate} onClose={() => setStarting(null)} toast={toast} />}

        <Resource {...res} shape="page" isEmpty={(d) => !d?.list?.length} emptyIcon="projects" emptyTitle={tr('No projects yet')} emptyHint={tr('Add one to tell ISL which folder to work on.')}>
          {({ list }) => {
            const archived = list.filter((p) => p.archived);
            return (
              <>
                <ul className="card divide-y divide-ink-800">
                  {list.filter((p) => !p.archived).map((p) => {
                    const team = teamOf(p.id);
                    const taken = team || p.id === res.data.open;
                    return (
                    <li key={p.id}>
                      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                        <div className="min-w-0 flex-1 basis-60">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="min-w-0 break-words text-lead font-medium text-slate-200">{p.name}</h3>
                            {p.id === current && <Pill tone="info">{tr('open now')}</Pill>}
                            {p.id !== current && taken && <Pill tone="info">{team?.state === 'starting' ? tr('its team is starting') : tr('has a team')}</Pill>}
                            <Pill tone={p.contextReady ? 'good' : 'warn'}>{p.contextReady ? tr('Context ready') : tr('Context to complete')}</Pill>
                            {p.closed && <Pill icon="lock" title={tr('Only who has a role in it sees this project')}>{tr('closed')}</Pill>}
                          </div>
                          <div className="mt-0.5 break-all font-mono text-note text-slate-500">{p.codePath}</div>
                          {p.description && <p className="mt-0.5 text-body text-slate-400">{say(p.description)}</p>}
                          <p className="mt-0.5 text-note text-slate-500">
                            {filled(tr('Added {when}'), { when: <Ago ts={p.createdAt} /> })}{p.baseBranch && <> · {tr('Base branch: {name}', { name: p.baseBranch })}</>}
                          </p>
                        </div>
                        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:shrink-0">
                          {!taken && p.id !== current && <button type="button" disabled={busy} aria-label={`${tr('Give it a team')}: ${p.name}`} onClick={() => run(() => api.startTeam(p.id), tr('Its team is ready: open it to start the work'))} className="btn-ghost">{tr('Give it a team')}</button>}
                          {team && <button type="button" disabled={busy} aria-label={`${tr('Send the team home')}: ${p.name}`} onClick={() => run(() => api.stopTeam(p.id), tr('The team went home. Its work is where it left it.'))} className="btn-ghost">{tr('Send the team home')}</button>}
                          {p.id !== current && <button type="button" disabled={busy} aria-label={`${tr('Open')}: ${p.name}`} onClick={() => run(() => onSwitch(p.id), tr('Project switched'))} className="btn-ghost">{tr('Open')}</button>}
                          <More of={p.name} actions={[
                            { label: tr('What was changed'), icon: 'clock', onClick: () => setLooking(p) },
                            p.mayChange && { label: tr('Edit'), icon: 'edit', onClick: () => setEditing(editing === p.id ? null : p.id) },
                            p.mayChange && !taken && p.id !== current && { label: tr('Archive'), icon: 'box', disabled: busy, onClick: () => archive(p) },
                          ]} />
                        </div>
                      </div>
                      <div className="-mt-2 px-4 pb-3"><ProjectFigures f={figures.data?.projects.find((f) => f.id === p.id)} /></div>
                      {p.mayChange && editing === p.id && <EditProject project={p} isActive={p.id === current || !!taken} root={root} onReopen={reopen} onClose={() => setEditing(null)} toast={toast} />}
                    </li>
                    );
                  })}
                </ul>

                {archived.length > 0 && (
                  <details className="card">
                    <summary className="cursor-pointer px-4 py-3 text-lead text-slate-400">{archived.length === 1 ? tr('1 archived project') : tr('{n} archived projects', { n: archived.length })}</summary>
                    <ul className="divide-y divide-ink-800 border-t border-ink-800">
                      {archived.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2">
                          <div className="min-w-0 flex-1 basis-60">
                            <div className="break-words text-body text-slate-300">{p.name}</div>
                            <div className="break-all font-mono text-note text-slate-500">{p.codePath}</div>
                          </div>
                          {p.mayChange && <button type="button" disabled={busy} aria-label={`${tr('Bring back')}: ${p.name}`} onClick={() => run(() => api.updateProject(p.id, { archived: false }), tr('The project is back in the list'))} className="btn-ghost"><Icon name="undo" /> {tr('Bring back')}</button>}
                        </li>
                      ))}
                    </ul>
                    <p className="border-t border-ink-800 px-4 py-2 text-note text-slate-500">{tr('An archived project is only out of sight: its code and everything ISL recorded about it are still there.')}</p>
                  </details>
                )}
              </>
            );
          }}
        </Resource>
        {administers && <ProjectPlaces root={root} />}
        {looking && <ChangeHistory about={`project:${looking.id}`} title={tr('What was changed in {name}', { name: looking.name })} onClose={() => setLooking(null)} />}
      </div>
    </>
  );
}

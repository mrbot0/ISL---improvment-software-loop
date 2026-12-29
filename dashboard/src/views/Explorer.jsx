import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import FileTree from '../components/FileTree.jsx';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import FileEditor from '../components/project/FileEditor.jsx';
import FileSearch from '../components/project/FileSearch.jsx';
import { useFileDrafts } from '../components/project/drafts.js';
import Skeleton from '../components/Skeletons.jsx';
import { CardHead, Empty, PageHeader } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';

/** Git's letters, in words. Two letters mean the change is partly staged: the first that says something wins. */
const CHANGES = { M: 'changed', A: 'new', D: 'deleted', T: 'changed', U: 'in conflict' };
const changeOf = (code) => CHANGES[[...(code || 'M')].find((c) => CHANGES[c])] || 'changed';

/**
 * The files of the project. What somebody comes here for is usually what changed, so that is what opens
 * first, and each changed file opens on its difference.
 */
export default function Explorer(props) {
  const { data, loading } = useResource('projects', api.projects);
  // What is typed before the project is known would be lost with the page drawn for "no project".
  if (!data && loading) return <Skeleton rows={6} />;
  // The same path in another project is another file: nothing typed or selected may cross over.
  const project = data?.active?.id ?? 'none';
  return <Files key={project} project={project} {...props} />;
}

function Files({ project, proposals, onOpenProposal, toast }) {
  const status = useResource('files:status', api.filesStatus, { interval: SAFETY_NET_MS });
  const [gitRef, setGitRef] = useState('main');
  const [open, setOpen] = useState(null); // { path, view: 'file' | 'change' }
  const { drafts, unsaved, setDraft } = useFileDrafts(project, (n) => toast?.(
    n === 1 ? tr('ISL keeps your text while this browser tab stays open. To save it, go back to the Explorer.') : tr('ISL keeps your texts while this browser tab stays open. To save them, go back to the Explorer.'),
    { type: 'warn', title: n === 1 ? tr('1 file is not saved') : tr('{n} files are not saved', { n }) },
  ));

  const modified = status.data?.modified || [];
  const openFile = (path, view = 'file') => setOpen({ path, view });
  const openChange = (path) => { setGitRef('main'); openFile(path, 'change'); };
  const mark = gitRef === 'main' ? unsaved : [];

  return (
    <div className="flex min-h-full flex-col gap-3 lg:h-full">
      <PageHeader title={tr('Explorer')} subtitle={tr('The files of the project: what changed, what the agents wrote, and everything else.')}>
        <span role="group" aria-label={tr('Which files')} className="flex rounded-lg border border-ink-700 p-0.5">
          {[['main', tr('On this machine')], ['work', tr('From the agents')]].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={gitRef === id} onClick={() => setGitRef(id)} className={`rounded px-2.5 py-1 text-body transition-colors ${gitRef === id ? 'bg-ink-700 font-medium text-white' : 'text-slate-400 hover:text-slate-200'}`}>{label}</button>
          ))}
        </span>
      </PageHeader>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-3 lg:content-stretch lg:grid-cols-[280px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
        <div className="card flex max-h-80 min-h-0 flex-col lg:max-h-none">
          <CardHead title={tr('Files')} level={3}>
            {open && <button type="button" className="btn-ghost" onClick={() => setOpen(null)}>{tr('What changed')}</button>}
          </CardHead>
          <p className="border-b border-ink-800 px-3 py-1.5 text-note text-slate-500">
            {gitRef === 'main' ? tr('You can open and change them.') : tr('The branch {name}, only to read.', { name: status.data?.workBranch || tr('of the agents') })}
          </p>
          <FileSearch gitRef={gitRef} selected={open?.path} unsaved={mark} onSelect={(path) => openFile(path)}>
            <FileTree gitRef={gitRef} selected={open?.path} unsaved={mark} onSelect={(path) => openFile(path)} />
          </FileSearch>
        </div>

        {open ? (
          <FileEditor
            key={`${gitRef}:${open.path}`}
            path={open.path}
            gitRef={gitRef}
            changed={gitRef === 'main' ? modified.find((f) => f.path === open.path) : null}
            view={open.view}
            onView={(view) => openFile(open.path, view)}
            draft={gitRef === 'main' ? drafts[open.path] : undefined}
            onDraft={setDraft(open.path)}
            toast={toast}
          />
        ) : (
          <div className="min-h-0 space-y-3 lg:overflow-auto">
            {unsaved.length > 0 && (
              <section className="card">
                <CardHead title={tr('Not saved yet')} level={3} />
                <ul className="p-1.5">{unsaved.map((path) => <li key={path}><FileRow path={path} onClick={() => { setGitRef('main'); openFile(path); }} /></li>)}</ul>
              </section>
            )}
            <Changed status={status} modified={modified} onOpen={openChange} onSeeWork={() => setGitRef('work')} />
            <Drafted proposals={proposals} onOpen={onOpenProposal} />
          </div>
        )}
      </div>
    </div>
  );
}

const FileRow = ({ path, note, tone = 'text-slate-500', onClick }) => (
  <button type="button" onClick={onClick} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-ink-800">
    <span className="text-slate-500"><Icon name="file" /></span>
    <span className="min-w-0 flex-1 break-all font-mono text-note text-slate-300">{path}</span>
    {note && <span className={`shrink-0 text-note ${tone}`}>{note}</span>}
    <span className="text-slate-500"><Icon name="chevron-right" /></span>
  </button>
);

function Changed({ status, modified, onOpen, onSeeWork }) {
  const { branch, workAhead } = status.data || {};
  return (
    <section className="card">
      <CardHead title={tr('Changed and not committed')} level={3}>{branch && <code className="font-mono text-note text-slate-500">{branch}</code>}</CardHead>
      <div className="p-1.5">
        <Resource {...status} shape="page" isEmpty={(d) => !d?.modified?.length} emptyIcon="check" emptyTitle={tr('Nothing is waiting for a commit')} emptyHint={tr('Files you or a tool change show up here, with the difference.')}>
          {() => <ul>{modified.map((f) => <li key={f.path}><FileRow path={f.path} note={tr(changeOf(f.code))} tone={changeOf(f.code) === 'deleted' ? 'text-bad' : 'text-warn'} onClick={() => onOpen(f.path)} /></li>)}</ul>}
        </Resource>
      </div>
      {workAhead > 0 && (
        <p className="flex flex-wrap items-center gap-2 border-t border-ink-800 px-3 py-2 text-body text-slate-400">
          <span className="min-w-0 flex-1 basis-40">{workAhead === 1 ? tr('The agents have 1 commit you have not released.') : tr('The agents have {n} commits you have not released.', { n: workAhead })}</span>
          <button type="button" className="btn-ghost" onClick={onSeeWork}>{tr('See their files')}</button>
        </p>
      )}
    </section>
  );
}

function Drafted({ proposals, onOpen }) {
  const waiting = (proposals || []).filter((p) => ['verified', 'failed', 'verifying'].includes(p.status));
  return (
    <section className="card">
      <CardHead title={tr('Written by an agent, waiting for you')} level={3} />
      {!waiting.length ? <Empty title={tr('No proposal is waiting')} hint={tr('When an agent writes a change that needs your yes, it is listed here.')} /> : (
        <ul className="p-1.5">
          {waiting.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onOpen(p.id)} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-ink-800">
                <span className="mt-px text-slate-500"><Icon name="proposal" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-body text-slate-300">{p.title}</span>
                  {p.paths?.[0] && <span className="block break-all font-mono text-note text-slate-500">{p.paths[0]}</span>}
                </span>
                <span className="text-slate-500"><Icon name="chevron-right" /></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

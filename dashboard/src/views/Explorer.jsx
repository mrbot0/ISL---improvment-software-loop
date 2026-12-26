import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import FileTree from '../components/FileTree.jsx';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import FileEditor, { isUnsaved } from '../components/project/FileEditor.jsx';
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
  const { data } = useResource('projects', api.projects);
  // The same path in another project is another file: nothing typed or selected may cross over.
  return <Files key={data?.active?.id ?? 'none'} {...props} />;
}

function Files({ proposals, onOpenProposal, toast }) {
  const status = useResource('files:status', api.filesStatus, { interval: SAFETY_NET_MS });
  const [gitRef, setGitRef] = useState('main');
  const [open, setOpen] = useState(null); // { path, view: 'file' | 'change' }
  const [drafts, setDrafts] = useState({});

  const modified = status.data?.modified || [];
  const unsaved = Object.keys(drafts).filter((p) => isUnsaved(drafts[p]));
  const openFile = (path, view = 'file') => setOpen({ path, view });
  const openChange = (path) => { setGitRef('main'); openFile(path, 'change'); };
  const setDraft = (path) => (change) => setDrafts((all) => {
    const next = change(all[path]);
    if (next) return { ...all, [path]: next };
    const { [path]: _, ...rest } = all;
    return rest;
  });

  return (
    <div className="flex min-h-full flex-col gap-3 lg:h-full">
      <PageHeader title={tr('Explorer')} subtitle={tr('The files of the project: what changed, what the agents wrote, and everything else.')}>
        <span role="group" aria-label={tr('Which files')} className="flex rounded-lg border border-ink-700 p-0.5">
          {[['main', tr('On this machine')], ['work', tr('From the agents')]].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={gitRef === id} onClick={() => setGitRef(id)} className={`rounded-md px-2.5 py-1 text-[12px] transition-colors ${gitRef === id ? 'bg-ink-700 font-medium text-white' : 'text-slate-400 hover:text-slate-200'}`}>{label}</button>
          ))}
        </span>
      </PageHeader>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-3 lg:content-stretch lg:grid-cols-[280px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
        <div className="card flex max-h-80 min-h-0 flex-col lg:max-h-none">
          <CardHead title={tr('Files')} level={3}>
            {open && <button type="button" className="btn-ghost" onClick={() => setOpen(null)}>{tr('What changed')}</button>}
          </CardHead>
          <p className="border-b border-ink-800 px-3 py-1.5 text-[11px] text-slate-500">
            {gitRef === 'main' ? tr('You can open and change them.') : tr('The branch {name}, only to read.', { name: status.data?.workBranch || tr('of the agents') })}
          </p>
          <div className="min-h-0 flex-1 overflow-auto"><FileTree gitRef={gitRef} selected={open?.path} unsaved={gitRef === 'main' ? unsaved : []} onSelect={(path) => openFile(path)} /></div>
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
    <span className="min-w-0 flex-1 break-all font-mono text-[11px] text-slate-300">{path}</span>
    {note && <span className={`shrink-0 text-[11px] ${tone}`}>{note}</span>}
    <span className="text-slate-500"><Icon name="chevron-right" /></span>
  </button>
);

function Changed({ status, modified, onOpen, onSeeWork }) {
  const { branch, workAhead } = status.data || {};
  return (
    <section className="card">
      <CardHead title={tr('Changed and not committed')} level={3}>{branch && <code className="font-mono text-[11px] text-slate-500">{branch}</code>}</CardHead>
      <div className="p-1.5">
        <Resource {...status} isEmpty={(d) => !d?.modified?.length} emptyIcon="check" emptyTitle={tr('Nothing is waiting for a commit')} emptyHint={tr('Files you or a tool change show up here, with the difference.')}>
          {() => <ul>{modified.map((f) => <li key={f.path}><FileRow path={f.path} note={tr(changeOf(f.code))} tone={changeOf(f.code) === 'deleted' ? 'text-rose-300' : 'text-amber-300'} onClick={() => onOpen(f.path)} /></li>)}</ul>}
        </Resource>
      </div>
      {workAhead > 0 && (
        <p className="flex flex-wrap items-center gap-2 border-t border-ink-800 px-3 py-2 text-[12px] text-slate-400">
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
      {!waiting.length ? <Empty title={tr('No proposal is waiting')} /> : (
        <ul className="p-1.5">
          {waiting.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onOpen(p.id)} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-ink-800">
                <span className="mt-px text-slate-500"><Icon name="proposal" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[12px] text-slate-300">{p.title}</span>
                  {p.paths?.[0] && <span className="block break-all font-mono text-[11px] text-slate-500">{p.paths[0]}</span>}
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

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useAction } from '../ship/useAction.js';
import FolderField, { useFolderCheck } from './FolderField.jsx';

/** For an administrator: the folders among which everybody else, with the right to add projects, chooses. */
export default function ProjectPlaces({ root }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="card" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer px-4 py-3 text-[13px] text-slate-400">{tr('Where others can add projects')}</summary>
      <div className="space-y-3 border-t border-ink-800 px-4 py-3">
        <p className="text-[12px] text-slate-400">{tr('Who adds a project can read its files and run its commands. So who is not an administrator chooses only among these folders and what they contain, never the one of ISL or of a project that is not theirs.')}</p>
        {open && <Named root={root} />}
      </div>
    </details>
  );
}

function Named({ root }) {
  const res = useResource('project-folders', api.projectFolders);
  return <Resource {...res} rows={2}>{(d) => <Places folders={d.folders} root={root} onSaved={res.refetch} />}</Resource>;
}

function Places({ folders, root, onSaved }) {
  const [path, setPath] = useState('');
  const folder = useFolderCheck(path);
  const [busy, run] = useAction();
  const save = async (next) => { const done = await run('save', () => api.saveProjectFolders(next)); if (done) onSaved(); return done; };
  return (
    <>
      {folders.length ? (
        <ul className="divide-y divide-ink-800 rounded-lg border border-ink-800">
          {folders.map((f) => (
            <li key={f} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 basis-60 break-all font-mono text-[11px] text-slate-300">{f}</span>
              <button type="button" disabled={!!busy} aria-label={`${tr('Remove')}: ${f}`} onClick={() => save(folders.filter((x) => x !== f))} className="btn-ghost">{tr('Remove')}</button>
            </li>
          ))}
        </ul>
      ) : <p className="text-[12px] text-slate-500">{tr('None yet: only an administrator can add projects.')}</p>}
      <form onSubmit={async (e) => { e.preventDefault(); if (await save([...folders, path.trim()])) setPath(''); }}>
        <FolderField value={path} onChange={setPath} folder={folder} root={root} label={tr('Another folder')} />
        <button type="submit" disabled={!path.trim() || folder.refused || !!busy} className="btn-primary mt-2"><Icon name="plus" /> {tr('Add this folder')}</button>
      </form>
    </>
  );
}

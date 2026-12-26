import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Spinner } from '../ui.jsx';
import FolderField, { useFolderCheck } from './FolderField.jsx';

const Text = ({ label, className = '', ...rest }) => (
  <label className={`block ${className}`}>
    <span className="stat-label">{label}</span>
    <input className="input mt-1" autoComplete="off" {...rest} />
  </label>
);

export function CreateProject({ root, onClose, toast }) {
  const [v, setV] = useState({ name: '', codePath: '', baseBranch: '', description: '' });
  const [busy, setBusy] = useState(false);
  const folder = useFolderCheck(v.codePath);
  const set = (key) => (e) => setV((x) => ({ ...x, [key]: e.target.value }));

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.createProject({ name: v.name.trim(), codePath: v.codePath.trim(), baseBranch: v.baseBranch.trim() || null, description: v.description.trim() });
      invalidateResource('projects');
      toast?.(tr('Project added. Open it when you want ISL to work on it.'), { type: 'success' });
      onClose();
    } catch (err) {
      toast?.(err.message, { type: 'error' });
      setBusy(false);
    }
  };

  return (
    <form onSubmit={create} className="card p-4">
      <h3 className="mb-3 text-[13px] font-medium text-slate-200">{tr('New project')}</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Text label={tr('Name')} value={v.name} onChange={set('name')} autoFocus required />
        <Text label={tr('Base branch (optional)')} value={v.baseBranch} onChange={set('baseBranch')} placeholder={tr('the branch checked out now')} />
        <div className="sm:col-span-2">
          <FolderField label={tr('Code folder')} value={v.codePath} onChange={(codePath) => setV((x) => ({ ...x, codePath }))} folder={folder} root={root} />
        </div>
        <Text className="sm:col-span-2" label={tr('Description (optional)')} value={v.description} onChange={set('description')} />
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn-ghost">{tr('Cancel')}</button>
        <button type="submit" disabled={busy || !v.name.trim() || !v.codePath.trim() || folder.refused} className="btn-primary">{busy && <Spinner />} {tr('Add the project')}</button>
      </div>
    </form>
  );
}

/**
 * Name, description and branch are saved together. The folder has its own button: changing it throws away
 * everything ISL worked out about the old one.
 */
export function EditProject({ project, isActive, root, onReopen, onClose, toast }) {
  const saved = { name: project.name || '', baseBranch: project.baseBranch || '', description: project.description || '' };
  const [v, setV] = useState(saved);
  const [codePath, setCodePath] = useState(project.codePath || '');
  const [busy, setBusy] = useState(null);
  const [confirm, confirmUI] = useConfirm();
  const folder = useFolderCheck(codePath);
  const set = (key) => (e) => setV((x) => ({ ...x, [key]: e.target.value }));
  const changed = Object.keys(saved).filter((k) => v[k].trim() !== saved[k]);
  const newFolder = codePath.trim() && codePath.trim() !== project.codePath;

  const save = async (e) => {
    e.preventDefault();
    setBusy('save');
    try {
      const patch = Object.fromEntries(changed.map((k) => [k, v[k].trim()]));
      // No branch means "the one checked out", which the server writes as null.
      if ('baseBranch' in patch) patch.baseBranch ||= null;
      await api.updateProject(project.id, patch);
      invalidateResource('projects');
      // The branch is read when a project is opened, so the open one has to be opened again.
      if (isActive && 'baseBranch' in patch) {
        try {
          await onReopen(project.id);
        } catch (err) {
          toast?.(err.message, { type: 'warn', title: tr('Saved, but the new base branch is not in use yet') });
          onClose();
          return;
        }
      }
      toast?.(tr('Saved'), { type: 'success' });
      onClose();
    } catch (err) {
      toast?.(err.message, { type: 'error' });
      setBusy(null);
    }
  };

  const changeFolder = async () => {
    const sure = await confirm({
      title: tr('Start again from another folder?'),
      message: isActive
        ? tr('ISL analyses the new folder from scratch. It deletes the backlog, what it understood of the project and your answers to its questions. The files in both folders are not touched, and past runs stay in the history. If the pipeline is running it stops: start it again when you are ready.')
        : tr('The next time you open this project, ISL analyses the new folder from scratch. It deletes the backlog, what it understood of the project and your answers to its questions. The files in both folders are not touched, and past runs stay in the history.'),
      confirmLabel: tr('Change the folder'),
    });
    if (!sure) return;
    setBusy('folder');
    try {
      const r = await api.changeSource(project.id, codePath.trim());
      invalidateResource('projects');
      toast?.(r.reanalyzing ? tr('Folder changed. ISL is analysing it now.') : tr('Folder changed. ISL analyses it when you open the project.'), { type: 'success' });
      onClose();
    } catch (err) {
      toast?.(err.message, { type: 'error' });
      setBusy(null);
    }
  };

  return (
    <>
      <div className="space-y-4 border-t border-ink-800 bg-ink-950/40 px-4 py-4">
        <form onSubmit={save} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Text label={tr('Name')} value={v.name} onChange={set('name')} required />
            <Text label={tr('Base branch (optional)')} value={v.baseBranch} onChange={set('baseBranch')} placeholder={tr('the branch checked out now')} />
            <Text className="sm:col-span-2" label={tr('Description (optional)')} value={v.description} onChange={set('description')} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">{tr('Cancel')}</button>
            <button type="submit" disabled={!!busy || !changed.length || !v.name.trim()} className="btn-primary">{busy === 'save' && <Spinner />} {tr('Save')}</button>
          </div>
        </form>
        <div className="border-t border-ink-800 pt-3">
          <FolderField label={tr('Code folder')} value={codePath} onChange={setCodePath} folder={folder} root={root} />
          {newFolder && (
            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              <p className="min-w-0 flex-1 basis-60 text-[12px] text-amber-300"><Icon name="alert" /> {tr('A new folder means a new analysis from scratch.')}</p>
              <button type="button" disabled={!!busy || folder.refused} onClick={changeFolder} className="btn-danger">{busy === 'folder' && <Spinner />} {tr('Change the folder')}</button>
            </div>
          )}
        </div>
      </div>
      {confirmUI}
    </>
  );
}

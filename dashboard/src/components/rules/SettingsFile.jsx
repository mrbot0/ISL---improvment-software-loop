import { useRef, useState } from 'react';
import { api } from '../../api.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { fileName, saveFile } from '../saving.js';
import { Spinner } from '../ui.jsx';
import { useAction, useRights } from './hooks.js';
import { Note, Panel } from './parts.jsx';

const PARTS = {
  checks: 'Checks', approvals: 'Approvals', protectedPaths: 'Protected paths', autonomy: 'How far it goes by itself', schedule: 'When it works', work: 'What it works on',
  managers: 'Managers', agents: 'Agents and their instructions', handbook: 'How much of the handbook the agents read first', models: 'Smaller models for simple work', language: 'Language of what is written',
};

/** The settings of a project in one file: to begin another one from them, or to keep them with the code. */
export default function SettingsFile({ toast, canWrite }) {
  const [busy, act] = useAction(toast);
  const [read, setRead] = useState(null); // { name, text, parts } of the file that was opened
  const [taken, setTaken] = useState([]);
  const input = useRef(null);
  const { can } = useRights();
  const allowed = (p) => (p.needs || []).every(can);

  const save = async () => {
    const file = await act(() => api.settingsFile());
    if (file) saveFile(fileName(`isl settings ${file.project || ''}`, 'json'), JSON.stringify(file, null, 2), 'application/json');
  };
  const open = async (e) => {
    const [file] = e.target.files;
    e.target.value = ''; // the same file can be chosen again after it was corrected
    if (!file) return;
    const text = await file.text();
    const answer = await act(() => api.previewSettingsFile(text));
    if (!answer) return setRead(null);
    const parts = answer.parts.filter((p) => p.changes.length);
    setRead({ name: file.name, text, parts });
    setTaken(parts.filter(allowed).map((p) => p.name));
  };
  const bring = async () => {
    const answer = await act(() => api.importSettingsFile(read.text, taken), tr('The settings of the file are in use'), (a) => (a.undo ? () => api.undo(a.undo) : null));
    if (answer) setRead(null);
  };

  return (
    <>
      <Panel title={tr('Save the settings')} subtitle={tr('Checks, approvals, protected paths, managers, agents with their instructions and the hours of work, in one file. People, roles, passwords and addresses are not in it.')}
        action={<button type="button" className="btn-ghost" disabled={busy} onClick={save}><Icon name="download" /> {tr('Save to a file')}</button>} />
      {canWrite && (
        <Panel title={tr('Bring in the settings of another project')} subtitle={tr('First you see what would change, and choose what to take.')}
          action={(
            <>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => input.current.click()}>{busy ? <Spinner /> : <Icon name="file" />} {tr('Open a file')}</button>
              <input ref={input} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label={tr('Settings file')} onChange={open} />
            </>
          )}>
          {read && !read.parts.length && <Note tone="good" role="status">{tr('{file} says what is already set here: there is nothing to change.', { file: read.name })}</Note>}
          {read?.parts.length > 0 && (
            <>
              <ul className="space-y-2">{read.parts.map((p) => <Part key={p.name} part={p} allowed={allowed(p)} on={taken.includes(p.name)} onToggle={(on) => setTaken(on ? [...taken, p.name] : taken.filter((n) => n !== p.name))} />)}</ul>
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-ghost" onClick={() => setRead(null)}>{tr('Cancel')}</button>
                <button type="button" className="btn-primary" disabled={busy || !taken.length} onClick={bring}>{tr('Use these settings')}</button>
              </div>
            </>
          )}
        </Panel>
      )}
    </>
  );
}

const Part = ({ part, allowed, on, onToggle }) => (
  <li className="rounded-lg border border-ink-800 px-3 py-2">
    <label className={`flex items-center gap-2.5 text-[12px] ${allowed ? 'cursor-pointer text-slate-200' : 'text-slate-500'}`}>
      <input type="checkbox" className="accent-brand" checked={on} disabled={!allowed} onChange={(e) => onToggle(e.target.checked)} />
      {tr(PARTS[part.name] || part.name)} <span className="text-slate-500">{part.changes.length === 1 ? tr('1 difference') : tr('{n} differences', { n: part.changes.length })}</span>
    </label>
    {!allowed && <p className="pl-6 text-[11px] text-amber-300">{tr('Your role does not allow changing this part.')}</p>}
    <details className="mt-1 pl-6 text-[11px]">
      <summary className="cursor-pointer text-slate-400">{tr('What changes')}</summary>
      <ul className="mt-1 max-h-64 space-y-1.5 overflow-y-auto">
        {part.changes.map((c) => (
          <li key={c.what} className="break-words">
            <span className="font-mono text-slate-400">{c.what || tr('all of it')}</span>
            <div className="text-rose-300">− {c.from ?? tr('nothing')}</div>
            <div className="text-emerald-300">+ {c.to ?? tr('nothing')}</div>
          </li>
        ))}
      </ul>
    </details>
  </li>
);

import { useState } from 'react';
import { api } from '../../api.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { FolderBrowser } from '../project/FolderField.jsx';
import { Note } from '../rules/parts.jsx';
import { Spinner } from '../ui.jsx';
import Overlay from './Overlay.jsx';

const STATE = { new: 'a new one', changed: 'to update', yours: 'changed here', same: 'already here' };
const CAN = ['new', 'changed'];

/** The skills in a folder of the machine: first what there is, then the ones that are chosen come in. */
export default function ImportSkills({ onClose, onDone, toast }) {
  const [folder, setFolder] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const [found, setFound] = useState(null);
  const [chosen, setChosen] = useState(new Set());
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // 'look' | 'import'

  const during = async (what, fn) => {
    setBusy(what);
    setError(null);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(null); }
  };
  const change = (where) => { setFolder(where); setFound(null); setError(null); };
  const look = (where) => during('look', async () => {
    setFound(null);
    const { skills } = await api.lookAtSkills(where);
    setFound(skills);
    setChosen(new Set(skills.filter((s) => CAN.includes(s.state) && !s.strange.length).map((s) => s.name)));
  });
  const take = () => during('import', async () => {
    const done = await api.importSkills(folder.trim(), [...chosen]);
    toast?.(tr('Skills: {added} added, {updated} updated', { added: done.added.length, updated: done.updated.length }), { type: 'success' });
    onDone(done);
  });
  const toggle = (name) => setChosen((c) => { const next = new Set(c); if (!next.delete(name)) next.add(name); return next; });
  const programs = found?.some((s) => s.programs > 0);

  return (
    <Overlay side wide label={tr('Skills from a folder')} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <div className="min-w-0 flex-1 text-[12px] leading-relaxed text-slate-400">
          <h2 className="text-[13px] font-semibold text-white">{tr('Skills from a folder')}</h2>
          <p className="mt-1">{tr('Each skill is a folder with a file “SKILL.md”, as Claude Code and others write them. The folder is only read: nothing in it is changed, and none of its programs is run.')}</p>
        </div>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[12px] text-slate-400">
        <form onSubmit={(e) => { e.preventDefault(); look(folder.trim()); }}>
          <label className="block">
            {tr('Folder of the skills, or one that contains them')}
            <input className="input mt-1 font-mono" value={folder} onChange={(e) => change(e.target.value)} placeholder={tr('full path of the folder')} spellCheck={false} autoComplete="off" />
          </label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" aria-expanded={browsing} onClick={() => setBrowsing((b) => !b)}><Icon name="folder" /> {tr('Choose from the folders')}</button>
            <button type="submit" className={found ? 'btn-ghost' : 'btn-primary'} disabled={!folder.trim() || !!busy}>{busy === 'look' ? <Spinner /> : <Icon name="search" />} {tr('Look inside')}</button>
          </div>
          {browsing && <FolderBrowser start={folder.trim()} onPick={(where) => { change(where); setBrowsing(false); look(where); }} />}
        </form>
        <div role="status" className="space-y-4 empty:hidden">
          {error && <p className="text-rose-300"><Icon name="alert" /> {tr(error)}</p>}
          {found && (
            <ul className="divide-y divide-ink-800 rounded-lg border border-ink-800" aria-label={tr('Skills in the folder')}>
              {found.map((s) => (
                <li key={s.name}>
                  <label className="flex items-start gap-3 px-3 py-2">
                    <input type="checkbox" className="mt-0.5 accent-brand" checked={chosen.has(s.name)} disabled={!CAN.includes(s.state)} onChange={() => toggle(s.name)} />
                    <span className="min-w-0 flex-1">
                      <span className="text-slate-200">{s.title}</span> <span className="text-[11px] text-sky-300">{tr(STATE[s.state])}</span>
                      <span className="line-clamp-2 leading-relaxed text-slate-500">{s.about}</span>
                      {s.pages.length > 0 && <span className="block text-[11px] text-slate-500">{tr('with its pages: {names}', { names: s.pages.join(', ') })}</span>}
                      {s.strange.map((x) => <span key={x.kind} className="mt-1 block break-words text-amber-300"><Icon name="alert" /> {tr('A sentence in it looks written to give orders to an agent: “{text}”', { text: x.excerpt })}</span>)}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {programs && <Note><p>{tr('Some come with programs. They stay in the folder: here an agent can only read.')}</p></Note>}
          {found?.some((s) => s.state === 'yours') && <Note tone="warn"><p>{tr('The ones changed here keep your words.')}</p></Note>}
        </div>
      </div>
      <footer className="flex items-center justify-end gap-3 border-t border-ink-800 px-5 py-3">
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="button" className={found ? 'btn-primary' : 'btn-ghost'} disabled={!found || !chosen.size || !!busy} onClick={take}>{busy === 'import' && <Spinner />} {tr('Bring in the chosen ones ({n})', { n: chosen.size })}</button>
      </footer>
    </Overlay>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import Icon from '../Icon.jsx';
import { FolderBrowser } from '../project/FolderField.jsx';
import { Note } from '../rules/parts.jsx';
import { Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import Overlay from './Overlay.jsx';
import { TRADES } from './trades.js';

/** The team that comes with ISL has this in place of a folder. */
const TEAM = 'isl:team';

const STATE = { new: 'new', changed: 'to update', yours: 'rewritten here', same: 'already here' };

/** The agents of a Claude Code plugin: first what is in the folder, then all of them come in. */
export default function ImportPlugin({ start = '', onClose, onDone, toast }) {
  const [folder, setFolder] = useState(start === TEAM ? '' : start);
  const [browsing, setBrowsing] = useState(false);
  const [found, setFound] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // 'look' | 'import'

  const during = async (what, fn) => {
    setBusy(what);
    setError(null);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(null); }
  };
  const look = (where) => during('look', async () => { setFound(null); setFound(await api.lookAtPlugin(where)); });
  const change = (where) => { setFolder(where); setFound(null); setError(null); };
  const take = () => during('import', async () => {
    const done = await api.importPlugin(found.plugin.root);
    toast?.(tr('Agents of {name}: {added} added, {updated} updated', { name: done.plugin, added: done.added.length, updated: done.updated.length }), { type: 'success' });
    onDone(done);
  });

  const count = (state) => found?.agents.filter((a) => a.state === state).length ?? 0;
  const toDo = count('new') + count('changed') + count('yours');
  return (
    <Overlay side wide label={tr('Agents of a plugin')} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <div className="min-w-0 flex-1 text-[12px] leading-relaxed text-slate-400">
          <h2 className="text-[13px] font-semibold text-white">{tr('Agents of a plugin')}</h2>
          <p className="mt-1">{tr('The team of a Claude Code plugin comes to work on this project. The folder is only read: nothing in it is changed, and none of its programs is run.')}</p>
        </div>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-[12px] text-slate-400">
        <form onSubmit={(e) => { e.preventDefault(); look(folder.trim()); }}>
          <label className="block">
            {tr('Folder of the plugin, or one that contains it')}
            <input className="input mt-1 font-mono" value={folder} onChange={(e) => change(e.target.value)} placeholder={tr('full path of the folder')} spellCheck={false} autoComplete="off" />
          </label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <button type="button" className="btn-ghost" aria-expanded={browsing} onClick={() => setBrowsing((b) => !b)}><Icon name="folder" /> {tr('Choose from the folders')}</button>
            <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => { change(''); setBrowsing(false); look(TEAM); }}><Icon name="agents" /> {tr('The team that comes with ISL')}</button>
            <button type="submit" className={found ? 'btn-ghost' : 'btn-primary'} disabled={!folder.trim() || !!busy}>{busy === 'look' ? <Spinner /> : <Icon name="search" />} {tr('Look inside')}</button>
          </div>
          {browsing && <FolderBrowser start={folder.trim()} onPick={(where) => { change(where); setBrowsing(false); look(where); }} />}
        </form>
        <div role="status" className="space-y-4 empty:hidden">
          {error && <p className="text-rose-300"><Icon name="alert" /> {tr(error)}</p>}
          {found && <Inside found={found} count={count} onOther={(root) => { change(root); look(root); }} />}
        </div>
      </div>
      <footer className="flex items-center justify-end gap-3 border-t border-ink-800 px-5 py-3">
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="button" className={found ? 'btn-primary' : 'btn-ghost'} disabled={!found || !toDo || !!busy} onClick={take}>
          {busy === 'import' && <Spinner />} {!found || count('new') === found.agents.length ? tr('Bring them all in') : tr('Update them')}
        </button>
      </footer>
    </Overlay>
  );
}

function Inside({ found, count, onOther }) {
  const { plugin, plugins, agents, leftBehind = [], doneHere = [], gone } = found;
  const long = agents.filter((a) => a.leftOut.length);
  const known = agents.length - count('new');
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="text-[13px] font-medium text-slate-200">{plugin.title}</h3>
        {plugin.version && <span>{tr('version {n}', { n: plugin.version })}</span>}
        <span>{tr('{n} agents', { n: agents.length })}</span>
        {known > 0 && <span className="text-sky-300">{count('changed') || count('yours') || count('new')
          ? tr('{added} new, {updated} to update, {same} already here', { added: count('new'), updated: count('changed') + count('yours'), same: count('same') })
          : tr('They are all here, as the plugin has them')}</span>}
      </div>
      {plugins.length > 1 && (
        <label className="block">
          {tr('There is more than one plugin in this folder')}
          <select className="input mt-1" value={plugin.root} onChange={(e) => onOther(e.target.value)}>{plugins.map((p) => <option key={p.root} value={p.root}>{p.title} ({p.agents})</option>)}</select>
        </label>
      )}
      {Object.entries(TRADES).map(([trade, t]) => <Group key={trade} trade={t} agents={agents.filter((a) => a.role === trade)} />)}
      <Note>
        <p>{tr('What they know comes in as it is written. How that team works together does not: here the tasks, the checks and the approvals are those of ISL.')}</p>
        {leftBehind.length > 0 && <p>{tr('Left out for this reason: {names}.', { names: leftBehind.join(', ') })}</p>}
        {long.length > 0 && <p>{tr('Too long to be read whole at every step: {names}. The parts left out can be opened by the agent while it works.', { names: long.map((a) => a.called).join(', ') })}</p>}
      </Note>
      {doneHere.length > 0 && (
        <details className="rounded-lg border border-ink-800 px-3 py-2">
          <summary className="cursor-pointer">{tr('{n} are not brought in: somebody here already does their work', { n: doneHere.length })}</summary>
          <ul className="mt-2 grid gap-x-4 gap-y-0.5 text-[11px] sm:grid-cols-2">{doneHere.map((d) => <li key={d.name}><span className="text-slate-400">{d.name}</span> → {d.by}</li>)}</ul>
        </details>
      )}
      {count('yours') > 0 && <Note tone="warn"><p>{tr('Some were rewritten here: your words stay in use, and those of the plugin are added to their versions.')}</p></Note>}
      {gone.length > 0 && <Note tone="warn"><p>{tr('No longer in the plugin, and still here: {names}. If you do not need them, delete them from their page.', { names: gone.map((g) => g.name).join(', ') })}</p></Note>}
    </>
  );
}

function Group({ trade, agents }) {
  if (!agents.length) return null;
  return (
    <details className="rounded-lg border border-ink-800" open>
      <summary className="cursor-pointer px-3 py-2">
        <span className="text-slate-200">{tr(trade.group)}</span> <span className="tabular-nums">({agents.length})</span>
        <span className="mt-0.5 block leading-relaxed text-slate-500">{tr(trade.says)}</span>
      </summary>
      <ul className="max-h-72 divide-y divide-ink-800 overflow-y-auto border-t border-ink-800" tabIndex={0} aria-label={tr(trade.group)}>
        {agents.map((a) => (
          <li key={a.file} className="px-3 py-1.5">
            <span className="text-slate-300">{a.called}</span>
            {a.state !== 'new' && <span className="ml-2 text-[11px] text-sky-300">{tr(STATE[a.state])}</span>}
            <span className="line-clamp-2 text-[11px] leading-relaxed text-slate-500">{a.description}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

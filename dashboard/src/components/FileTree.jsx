import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from './Icon.jsx';
import { Resource } from './Resource.jsx';

const ICONS = {
  json: 'sliders', yml: 'sliders', yaml: 'sliders', toml: 'sliders', ini: 'sliders', env: 'key', md: 'report', rst: 'report', txt: 'report', html: 'globe', sql: 'database', tf: 'cloud', sh: 'terminal', ps1: 'terminal',
  png: 'file', jpg: 'file', svg: 'file', pdf: 'file', lock: 'lock',
};
const iconOf = (name) => (name.includes('.') ? ICONS[name.split('.').pop().toLowerCase()] || 'code' : 'file');

/** What is inside one folder. Asked for when the folder is opened, and never before. */
function Entries({ path, gitRef, depth, ...rest }) {
  const res = useResource(`files:tree:${gitRef}:${path}`, () => api.filesTree(path, gitRef), { interval: SAFETY_NET_MS });
  return (
    <Resource {...res} rows={depth ? 1 : 4} isEmpty={() => false}>
      {(d) => (d.entries?.length
        ? <ul>{d.entries.map((e) => <li key={e.path}><Entry entry={e} gitRef={gitRef} depth={depth} {...rest} /></li>)}</ul>
        : <p className="py-1 text-[11px] text-slate-500" style={{ paddingLeft: depth * 12 + 24 }}>{tr('Nothing in here.')}</p>)}
    </Resource>
  );
}

function Entry({ entry, depth, selected, unsaved, onSelect, ...rest }) {
  const [open, setOpen] = useState(false);
  const row = 'flex w-full items-center gap-1.5 rounded px-1 py-1 text-left text-[12px] hover:bg-ink-800';

  if (entry.type === 'dir') {
    return (
      <>
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${row} text-slate-300`} style={{ paddingLeft: depth * 12 + 4 }}>
          <span className="shrink-0 text-slate-500"><Icon name={open ? 'chevron-down' : 'chevron-right'} /></span>
          <span className="shrink-0 text-slate-500"><Icon name="folder" /></span>
          <span className="truncate">{entry.name}</span>
        </button>
        {open && <Entries path={entry.path} depth={depth + 1} selected={selected} unsaved={unsaved} onSelect={onSelect} {...rest} />}
      </>
    );
  }
  const here = selected === entry.path;
  return (
    <button type="button" aria-current={here || undefined} onClick={() => onSelect(entry.path)} className={`${row} ${here ? 'bg-ink-800 text-white' : 'text-slate-400'}`} style={{ paddingLeft: depth * 12 + 22 }}>
      <span className="shrink-0 text-slate-500"><Icon name={iconOf(entry.name)} /></span>
      <span className="min-w-0 truncate">{entry.name}</span>
      {unsaved?.includes(entry.path) && <span className="shrink-0 text-amber-300"><Icon name="dot" label={tr('not saved')} /></span>}
    </button>
  );
}

/** The files of the project, on the disk or on the branch of the agents. */
export default function FileTree({ gitRef, selected, unsaved, onSelect }) {
  return <div className="p-1"><Entries key={gitRef} path="" gitRef={gitRef} depth={0} selected={selected} unsaved={unsaved} onSelect={onSelect} /></div>;
}

import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useFocusTrap } from '../../useFocusTrap.js';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';

/** Finds the file that describes the containers of the app, when it is not one of those ISL found. */
export default function BrowseCompose({ current, onClose, onPick }) {
  const trap = useFocusTrap(true, onClose);
  const [node, setNode] = useState(null);
  const [error, setError] = useState(null);
  const go = (dir) => api.runtimeBrowse(dir).then((n) => { setNode(n); setError(null); }, (e) => setError(e.message));
  useEffect(() => { go(''); }, []);

  const at = (name) => (node.cwd ? `${node.cwd}/${name}` : name);
  const dirs = node?.dirs || [];
  const files = node?.files || [];
  const row = 'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] hover:bg-ink-800';

  return (
    <div ref={trap} tabIndex={-1} role="dialog" aria-modal="true" aria-label={tr('Choose the file that starts the app')} className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <div className="card flex max-h-[70vh] w-full max-w-xl flex-col" style={{ boxShadow: 'var(--elev-3)' }} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-ink-800 px-3 py-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-[13px] font-semibold text-white">{tr('Choose the file that starts the app')}</h2>
            <p className="truncate font-mono text-[11px] text-slate-500">/{node?.cwd || ''}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={tr('Close')} title={tr('Close')} className="rounded p-1 text-slate-500 hover:bg-ink-800 hover:text-slate-200"><Icon name="x" /></button>
        </div>
        {error && <p role="alert" className="px-3 py-2 text-[11px] text-rose-300">{error}</p>}
        <div className="min-h-0 flex-1 overflow-auto p-2">
          {node?.cwd && node.parent != null && <button type="button" onClick={() => go(node.parent)} className={`${row} text-slate-400`}><Icon name="up" /> {tr('Folder above')}</button>}
          {dirs.map((d) => <button key={d} type="button" onClick={() => go(at(d))} className={`${row} text-slate-300`}><Icon name="folder" /> {d}</button>)}
          {files.map((f) => {
            const chosen = at(f.name) === current;
            return (
              <button key={f.name} type="button" aria-pressed={chosen} onClick={() => onPick(at(f.name))} className={`${row} ${chosen ? 'text-brand-light' : f.isCompose ? 'text-emerald-300' : 'text-slate-400'}`}>
                <Icon name={f.isCompose ? 'box' : 'file'} />
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="text-[11px] text-slate-500">{chosen ? tr('in use') : f.isCompose ? tr('describes containers') : ''}</span>
              </button>
            );
          })}
          {node && !dirs.length && !files.length && <p className="px-2 py-6 text-center text-[11px] text-slate-500">{tr('No folders and no YAML files here.')}</p>}
        </div>
      </div>
    </div>
  );
}

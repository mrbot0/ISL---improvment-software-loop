import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';

const SHORTEST = 2;

/** Finds a file by a piece of its name. While nothing is written, the tree (`children`) is there instead. */
export default function FileSearch({ gitRef, selected, unsaved, onSelect, children }) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const typed = text.trim();
  useEffect(() => {
    const wait = setTimeout(() => setQuery(typed), typed ? 250 : 0);
    return () => clearTimeout(wait);
  }, [typed]);
  const searching = typed.length >= SHORTEST;

  return (
    <>
      <div className="border-b border-ink-800 p-2">
        <input type="search" className="input" value={text} onChange={(e) => setText(e.target.value)} aria-label={tr('Find a file by name')} placeholder={tr('Find a file by name')} spellCheck={false} autoComplete="off" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {searching && query.length >= SHORTEST && <Found query={query} gitRef={gitRef} selected={selected} unsaved={unsaved} onSelect={onSelect} />}
        {/* Hidden and not removed: the folders somebody opened are still open afterwards. */}
        <div hidden={searching}>{children}</div>
      </div>
    </>
  );
}

function Found({ query, gitRef, selected, unsaved, onSelect }) {
  const res = useResource(`files:search:${gitRef}:${query}`, () => api.filesSearch(query, gitRef));
  return (
    <div className="p-1">
      <Resource {...res} rows={4} isEmpty={(d) => !d}>
        {({ files, more, partial }) => (
          <>
            <p role="status" className="px-2 py-1 text-[11px] text-slate-500">
              {!files.length ? tr('No file has that name.') : more ? tr('Only the first {n} are shown: write more of the name.', { n: files.length }) : files.length === 1 ? tr('1 file') : tr('{n} files', { n: files.length })}
              {partial && <> {tr('The project is very large, and part of it was not searched.')}</>}
            </p>
            <ul>
              {files.map((path) => {
                const cut = path.lastIndexOf('/') + 1;
                return (
                  <li key={path}>
                    <button type="button" aria-current={selected === path || undefined} onClick={() => onSelect(path)} className={`flex w-full items-start gap-1.5 rounded px-2 py-1 text-left text-[12px] hover:bg-ink-800 ${selected === path ? 'bg-ink-800 text-white' : 'text-slate-300'}`}>
                      <span className="mt-0.5 shrink-0 text-slate-500"><Icon name="file" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block break-all">{path.slice(cut)}</span>
                        {cut > 0 && <span className="block break-all font-mono text-[11px] text-slate-500">{path.slice(0, cut - 1)}</span>}
                      </span>
                      {unsaved?.includes(path) && <span className="shrink-0 text-amber-300"><Icon name="dot" label={tr('not saved')} /></span>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Resource>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Spinner } from '../ui.jsx';

/** `rel` inside `root`, written the way `root` is written. */
export function inside(root, rel) {
  if (!rel) return root;
  const sep = root.includes('\\') ? '\\' : '/';
  return `${root.replace(/[\\/]+$/, '')}${sep}${rel.split('/').join(sep)}`;
}

/**
 * What ISL finds in a folder. The answer is only given for the path it was asked about: an old "does not
 * exist" must not keep blocking a path that has been corrected since.
 */
export function useFolderCheck(path) {
  const [answer, setAnswer] = useState(null);
  const [checking, setChecking] = useState(false);
  const latest = useRef(null);
  const wanted = path.trim();

  const check = async (value = wanted) => {
    const asked = value.trim();
    if (!asked) return;
    latest.current = asked;
    setChecking(true);
    let found;
    try {
      found = await api.validatePath(asked);
    } catch (e) {
      found = { error: e.message };
    }
    if (latest.current !== asked) return;
    setAnswer({ path: asked, ...found });
    setChecking(false);
  };

  const result = answer?.path === wanted ? answer : null;
  return { check, checking, result, refused: !!result && !result.error && !result.isDirectory };
}

/** The folder of a project: typed, or chosen by opening folders. */
export default function FolderField({ value, onChange, folder, root, label }) {
  const [browsing, setBrowsing] = useState(false);
  const pick = (path) => {
    onChange(path);
    setBrowsing(false);
    folder.check(path);
  };

  return (
    <div>
      <label className="block">
        <span className="stat-label">{label}</span>
        <input
          className="input mt-1 font-mono"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => folder.check()}
          placeholder={tr('full path of the folder')}
          spellCheck={false}
          autoComplete="off"
        />
      </label>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {root && (
          <button type="button" className="btn-ghost" aria-expanded={browsing} onClick={() => setBrowsing((b) => !b)}>
            <Icon name="folder" /> {tr('Choose from the folders')}
          </button>
        )}
        <button type="button" className="btn-ghost" disabled={!value.trim() || folder.checking} onClick={() => folder.check()}>
          {folder.checking ? <Spinner /> : <Icon name="search" />} {tr('Check this folder')}
        </button>
      </div>
      {browsing && <FolderBrowser root={root} onPick={pick} />}
      <FolderAnswer result={folder.result} />
    </div>
  );
}

function FolderAnswer({ result: r }) {
  const problem = r && (r.error || (!r.exists ? tr('This folder does not exist.') : !r.isDirectory ? tr('This is a file, not a folder.') : null));
  const whole = r?.productDirs?.length === 1 && r.productDirs[0] === '.';
  return (
    <div role="status" className="mt-2 text-[12px] leading-relaxed empty:hidden">
      {r && problem && <p className="text-rose-300"><Icon name="alert" /> {problem}</p>}
      {r && !problem && (
        <>
          <p className="text-emerald-300"><Icon name="check" /> {tr('ISL can work on this folder.')}</p>
          <ul className="mt-0.5 space-y-0.5 text-slate-400">
            {r.language && <li>{tr('Main language: {name}', { name: r.language })}</li>}
            {r.baseBranch && <li>{tr('Base branch: {name}', { name: r.baseBranch })}</li>}
            <li>{whole || !r.productDirs?.length ? tr('It looks at the whole folder.') : tr('It looks at: {names}', { names: r.productDirs.join(', ') })}</li>
            {r.services?.length > 0 && <li>{tr('Services: {names}', { names: r.services.join(', ') })}</li>}
          </ul>
        </>
      )}
    </div>
  );
}

/** The server lists folders inside the open project only, so this says so instead of looking broken. */
function FolderBrowser({ root, onPick }) {
  const [dir, setDir] = useState('');
  const here = useRef(null);
  const moved = useRef(false);
  // The button that was pressed is gone with its folder: the focus goes to where it led.
  useEffect(() => { if (moved.current) here.current?.focus(); moved.current = true; }, [dir]);
  const full = inside(root, dir);

  return (
    <div className="mt-2 rounded-lg border border-ink-700 bg-ink-950/40 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost" disabled={!dir} onClick={() => setDir(dir.split('/').slice(0, -1).join('/'))}>
          <Icon name="up" /> {tr('Up')}
        </button>
        <span ref={here} tabIndex={-1} className="min-w-0 flex-1 basis-40 break-all font-mono text-[11px] text-slate-300">{full}</span>
        <button type="button" className="btn-ghost" onClick={() => onPick(full)}>{tr('Use this folder')}</button>
      </div>
      <FolderList key={dir} dir={dir} onOpen={setDir} />
      <p className="mt-1.5 px-1 text-[11px] text-slate-500">{tr('Only the folders of the open project can be browsed. For any other folder, type its full path.')}</p>
    </div>
  );
}

function FolderList({ dir, onOpen }) {
  const res = useResource(`folders:${dir}`, () => api.runtimeBrowse(dir));
  return (
    <div className="mt-2 max-h-52 overflow-auto">
      <Resource {...res} rows={2} isEmpty={(d) => !d?.dirs} emptyTitle={tr('No folders to show')}>
        {(d) => (d.dirs.length ? (
          <ul>
            {d.dirs.map((name) => (
              <li key={name}>
                <button type="button" onClick={() => onOpen(d.cwd ? `${d.cwd}/${name}` : name)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[12px] text-slate-300 hover:bg-ink-800">
                  <span className="text-slate-500"><Icon name="folder" /></span><span className="truncate">{name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="px-2 py-2 text-[12px] text-slate-500">{tr('There are no folders in here.')}</p>)}
      </Resource>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Spinner } from '../ui.jsx';

/** `rel` inside `root`, written the way `root` is written. */
export function inside(root, rel) {
  if (!rel) return root;
  const sep = root.includes('\\') ? '\\' : '/';
  return `${root.replace(/[\\/]+$/, '')}${sep}${rel.split('/').join(sep)}`;
}

/** The folder that holds `dir`, or nothing for the top of a disk. */
export const above = (dir) => /^(.*[\\/])[^\\/]+[\\/]*$/.exec(dir || '')?.[1] ?? '';

/**
 * What ISL finds in a folder. The answer is only given for the path it was asked about: an old "does not
 * exist" must not keep blocking a path that has been corrected since.
 * @param {boolean} fresh  the folder is to be made: what is asked is whether the place is free
 */
export function useFolderCheck(path, fresh = false) {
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
      found = await api.validatePath(asked, fresh);
    } catch (e) {
      found = { error: e.message };
    }
    if (latest.current === asked) {
      setAnswer({ path: asked, asFresh: fresh, ...found });
      setChecking(false);
    }
    return found;
  };

  const result = answer?.path === wanted && answer.asFresh === fresh ? answer : null;
  return { check, checking, result, refused: !!result && (fresh ? !!result.error : !result.error && !result.isDirectory) };
}

/**
 * The folder of a project: chosen by opening folders, or typed. `root` is where the open project is.
 * @param {string} [toMake]  the name of the folder to make in the chosen one, for a software that does not exist yet
 */
export default function FolderField({ value, onChange, folder, root, label, toMake }) {
  const [browsing, setBrowsing] = useState(false);
  const pick = (dir) => {
    const path = toMake ? inside(dir, toMake) : dir;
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
        <button type="button" className="btn-ghost" aria-expanded={browsing} onClick={() => setBrowsing((b) => !b)}>
          <Icon name="folder" /> {tr('Choose from the folders')}
        </button>
        <button type="button" className="btn-ghost" disabled={!value.trim() || folder.checking} onClick={() => folder.check()}>
          {folder.checking ? <Spinner /> : <Icon name="search" />} {tr('Check this folder')}
        </button>
      </div>
      {/* A new project is often next to the open one. */}
      {browsing && <FolderBrowser start={(toMake ? above(value.trim()) : value.trim()) || above(root)} onPick={pick} pickLabel={toMake && tr('Make it in here')} />}
      <FolderAnswer result={folder.result} />
    </div>
  );
}

function FolderAnswer({ result: r }) {
  const problem = r && !r.fresh && ((r.error && say(r.error)) || (!r.exists ? tr('This folder does not exist.') : !r.isDirectory ? tr('This is a file, not a folder.') : null));
  const whole = r?.productDirs?.length === 1 && r.productDirs[0] === '.';
  return (
    <div role="status" className="mt-2 text-[12px] leading-relaxed empty:hidden">
      {r && problem && <p className="text-rose-300"><Icon name="alert" /> {problem}</p>}
      {r?.fresh && <p className="text-emerald-300"><Icon name="check" /> {tr('This place is free: ISL makes the folder here.')}</p>}
      {r && !problem && !r.fresh && (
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

/** The folders of the machine ISL runs on, one at a time. */
export function FolderBrowser({ start, onPick, pickLabel }) {
  const [dir, setDir] = useState(start);
  const res = useResource(`folders:${dir}`, () => api.browseFolders(dir));
  const at = res.data;
  // From a folder that cannot be read the way out is the top, or there would be none.
  const up = res.error ? (dir ? '' : null) : at?.parent ?? null;
  const here = useRef(null);
  const moved = useRef(false);
  // The button that was pressed is gone with its folder: the focus goes to where it led.
  useEffect(() => { if (moved.current) here.current?.focus(); moved.current = true; }, [dir]);

  return (
    <div className="mt-2 rounded-lg border border-ink-700 bg-ink-950/40 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost" disabled={up === null} onClick={() => setDir(up)}>
          <Icon name="up" /> {tr('Up')}
        </button>
        <span ref={here} tabIndex={-1} className="min-w-0 flex-1 basis-40 break-all font-mono text-[11px] text-slate-300">{at?.cwd || dir || tr('This computer')}</span>
        {at?.isRepo && <span className="pill bg-emerald-500/15 text-emerald-300">{tr('git repository')}</span>}
        <button type="button" className="btn-ghost" disabled={!at?.cwd || !!res.error} onClick={() => onPick(at.cwd)}>{pickLabel || tr('Use this folder')}</button>
      </div>
      <div className="mt-2 max-h-52 overflow-auto">
        <Resource {...res} error={res.error && tr(res.error.message)} rows={2} isEmpty={(d) => !d?.dirs} emptyTitle={tr('No folders to show')}>
          {(d) => (d.dirs.length ? (
            <ul>
              {d.dirs.map((name) => (
                <li key={name}>
                  <button type="button" onClick={() => setDir(d.cwd ? inside(d.cwd, name) : name)} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[12px] text-slate-300 hover:bg-ink-800">
                    <span className="text-slate-500"><Icon name="folder" /></span><span className="truncate">{name}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="px-2 py-2 text-[12px] text-slate-500">{tr('There are no folders in here.')}</p>)}
        </Resource>
      </div>
      <p className="mt-1.5 px-1 text-[11px] text-slate-500">{tr('These are the folders of the computer ISL runs on. Hidden and system folders are left out: for one of those, type its path.')}</p>
    </div>
  );
}

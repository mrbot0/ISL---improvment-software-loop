import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Spinner } from '../ui.jsx';
import { FileList, Note } from './PromotionNotes.jsx';
import RecoveryPatch from './RecoveryPatch.jsx';
import { useAction } from './useAction.js';
import { getLocale, t as tr } from '../../i18n.js';

const FEW = 5;
const day = (s) => { const d = new Date(s); return Number.isNaN(d.getTime()) ? String(s || '').slice(0, 10) : d.toLocaleDateString(getLocale()); };

/**
 * Work that never reached the release branch, and the way to start again without losing it.
 *
 * Commits ahead are counted by identity, so a branch can look fifty commits ahead and have nothing new in
 * it. What matters is which files hold something the release branch has not got. Starting again keeps the old branch under a dated name.
 */
export default function UnlandedWork({ base, onChanged }) {
  const res = useResource('unlanded', () => api.unlanded(), { interval: SAFETY_NET_MS });
  const [reading, setReading] = useState(null); // the branch whose patch is open
  const [preview, setPreview] = useState(null); // what starting again would do
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();

  const ask = async () => {
    const r = await run('ask', () => api.parkBranch({ dryRun: true }));
    if (r) setPreview(r);
  };
  const park = async () => {
    const left = preview.unlanded?.length || 0;
    if (!(await confirm({
      title: tr('Start again from {base}?', { base }),
      message: left === 1
        ? tr('1 file is not on {base} yet. It stays only on the branch that is set aside.', { base })
        : left ? tr('{n} files are not on {base} yet. They stay only on the branch that is set aside.', { n: left, base })
        : tr('The old commits stay on the branch that is set aside. Nothing is deleted.'),
      confirmLabel: tr('Start again'),
      tone: left ? 'danger' : 'primary',
    }))) return;
    const r = await run('park', () => api.parkBranch(left ? { force: true } : {}));
    if (!r) return;
    setPreview(null);
    if (r.ok) toast(tr('The old branch is now {branch}', { branch: r.parked }), { type: 'success', title: tr('Started again') });
    else toast(tr(r.error), { type: 'error' });
    res.refetch();
    onChanged?.();
  };

  return (
    <section className="card p-4 sm:p-5">
      {confirmUI}
      <h2 className="text-sm font-semibold text-white">{tr('Work that never reached {base}', { base })}</h2>
      <p className="mt-1 text-[12px] text-slate-500">{tr('Changes that exist only on a work branch. You can read them, save them as a patch, or start again without losing them.')}</p>
      <div className="mt-3">
        <Resource {...res} isEmpty={(d) => !d} rows={2}>
          {(d) => (
            <>
              <Current
                state={d}
                base={base}
                busy={busy}
                onRead={() => setReading(d.workBranch)}
                onAsk={ask}
              />
              {preview && <Preview preview={preview} base={base} busy={busy} onPark={park} onClose={() => setPreview(null)} />}
              <Parked items={d.parked || []} onRead={setReading} reading={reading} />
              {reading && <RecoveryPatch key={reading} branch={reading} base={base} onClose={() => setReading(null)} />}
            </>
          )}
        </Resource>
      </div>
    </section>
  );
}

function Current({ state: d, base, busy, onRead, onAsk }) {
  const [all, setAll] = useState(false);
  if (d.ok === false) return <p className="text-[12px] text-slate-400">{tr('There is no work branch yet: the first run creates it.')}</p>;
  const files = d.files || [];
  if (!files.length && !d.ahead) return <p className="text-[12px] text-slate-400">{tr('The work branch and {base} are the same. Nothing is missing.', { base })}</p>;
  return (
    <>
      <p className="text-[12px] text-slate-300">
        {files.length === 0
          ? tr('Everything the work branch did is already on {base}.', { base })
          : files.length === 1 ? tr('1 file has work that is not on {base} yet.', { base }) : tr('{n} files have work that is not on {base} yet.', { n: files.length, base })}
      </p>
      {files.length > 0 && <FileList files={all ? files : files.slice(0, FEW)} />}
      <div className="mt-2 flex flex-wrap gap-2">
        {files.length > FEW && <button type="button" className="btn-ghost" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? tr('Show fewer') : tr('Show all {n}', { n: files.length })}</button>}
        {files.length > 0 && <button type="button" className="btn-ghost" onClick={onRead}><Icon name="file" /> {tr('See the patch')}</button>}
        {d.ahead > 0 && (
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={onAsk}>
            {busy === 'ask' ? <Spinner /> : <Icon name="branch" />} {tr('Start again from {base}…', { base })}
          </button>
        )}
      </div>
    </>
  );
}

/** Exactly what the server says it would do, before it does anything. */
function Preview({ preview: p, base, busy, onPark, onClose }) {
  if (p.ok === false) return <Note tone="warn" role="alert">{tr(p.error)}</Note>;
  const files = p.unlanded || [];
  if (!p.commits) return <Note tone="info" role="status">{tr('{branch} already starts from {base}. There is nothing to set aside.', { branch: p.wouldPark, base })}</Note>;
  return (
    <Note tone={files.length ? 'warn' : 'info'} role="status">
      <p className="font-medium">{tr('If you start again:')}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        <li>{p.commits === 1 ? tr('1 commit is set aside on a branch with today’s date.') : tr('{n} commits are set aside on a branch with today’s date.', { n: p.commits })}</li>
        <li>{tr('{branch} starts again from {base}.', { branch: p.wouldPark, base })}</li>
        <li>{tr('Nothing is deleted, and the files you are editing are not touched.')}</li>
        {files.length > 0 && <li>{files.length === 1 ? tr('This file stays only on the branch that is set aside:') : tr('These {n} files stay only on the branch that is set aside:', { n: files.length })}</li>}
      </ul>
      {files.length > 0 && <FileList files={files} />}
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={files.length ? 'btn-danger' : 'btn-primary'} disabled={!!busy} onClick={onPark}>{busy === 'park' && <Spinner />} {tr('Start again')}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
      </div>
    </Note>
  );
}

function Parked({ items, reading, onRead }) {
  if (!items.length) return null;
  return (
    <div className="mt-4 border-t border-ink-800 pt-3">
      <h3 className="text-[12px] font-medium text-slate-300">{tr('Set aside earlier')}</h3>
      <ul className="mt-1 divide-y divide-ink-800">
        {items.map((b) => (
          <li key={b.branch} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[11px]">
            <span className="min-w-0 flex-1 basis-56">
              <code className="block break-all font-mono text-slate-300">{b.branch}</code>
              <span className="text-slate-500">
                {tr('last commit {date}', { date: day(b.parkedAt) })} · {b.ahead === 1 ? tr('1 commit') : tr('{n} commits', { n: b.ahead })} · {b.unlandedFiles === 0 ? tr('nothing left to recover') : b.unlandedFiles === 1 ? tr('1 different file') : tr('{n} different files', { n: b.unlandedFiles })}
              </span>
            </span>
            {b.unlandedFiles > 0 && <button type="button" className="btn-ghost" aria-pressed={reading === b.branch} aria-label={tr('See the patch of {branch}', { branch: b.branch })} onClick={() => onRead(b.branch)}>{tr('See the patch')}</button>}
          </li>
        ))}
      </ul>
    </div>
  );
}

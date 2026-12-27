import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import DiffViewer from '../DiffViewer.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const save = (branch, diff) => {
  const url = URL.createObjectURL(new Blob([diff], { type: 'text/x-diff' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${branch.replace(/[^\w.-]+/g, '-')}.patch`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** What a branch added and the release branch has not got, as one patch to read or to keep. */
export default function RecoveryPatch({ branch, base, onClose }) {
  const res = useResource(`recovery-patch:${branch}`, () => api.recoveryPatch(branch));
  const p = res.data;
  return (
    <div className="mt-3 rounded-lg border border-ink-700 bg-ink-950/40">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-3 py-2">
        <h3 className="min-w-0 flex-1 truncate text-[12px] font-medium text-slate-200" title={branch}>{tr('What is only on {branch}', { branch })}</h3>
        {p?.diff && !p.truncated && <button type="button" className="btn-ghost" onClick={() => save(branch, p.diff)}><Icon name="download" /> {tr('Download the patch')}</button>}
        <button type="button" onClick={onClose} aria-label={tr('Close')} title={tr('Close')} className="rounded p-1 text-slate-500 hover:bg-ink-800 hover:text-slate-200"><Icon name="x" /></button>
      </div>
      <div className="p-3">
        <Resource {...res} isEmpty={(d) => d?.ok !== false && !d?.diff} emptyIcon="check" emptyTitle={tr('Nothing to recover')} emptyHint={tr('Everything on this branch is already on {base}.', { base })} rows={4}>
          {(d) => (d.ok === false ? <p className="text-[12px] text-amber-300">{say(d.reason)}</p> : (
            <>
              <p className="mb-2 text-[11px] text-slate-500">
                {tr('Only what this branch added and {base} does not have yet. What changed on {base} meanwhile is not touched. To apply it: {command}', { base, command: 'git apply --3way' })}
              </p>
              {d.truncated && (
                <div className="mb-2 rounded bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-300">
                  <p>{d.why === 'encoding'
                    ? tr('Some of these files are not written in UTF-8, and their text would be damaged here. To get the patch as it is, run this in the project folder:')
                    : tr('The patch is too long to show in full, and a cut one cannot be used. To get all of it, run this in the project folder:')}</p>
                  <code className="mt-1 block break-all font-mono">{d.command}</code>
                </div>
              )}
              <div className="h-96 overflow-hidden rounded border border-ink-800"><DiffViewer diff={d.diff} /></div>
            </>
          ))}
        </Resource>
      </div>
    </div>
  );
}

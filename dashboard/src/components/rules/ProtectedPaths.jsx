import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import { t as tr } from '../../i18n.js';
import { useAction } from './hooks.js';
import { Field, Note, Panel, SaveButton } from './parts.jsx';

const toList = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean);

export default function ProtectedPaths({ toast, canWrite = true }) {
  const res = useResource('governance-protected', () => api.protectedPaths());
  const [draft, setDraft] = useState(null);
  const [busy, act] = useAction(toast);
  const saved = res.data?.paths?.join('\n') ?? '';
  const text = draft ?? saved;
  const dirty = toList(text).join('\n') !== saved;
  const count = res.data?.paths?.length || 0;
  const [confirm, confirmUI] = useConfirm();
  const builtIn = res.data?.saved === false;
  const store = async (paths) => { if (await act(() => api.setProtectedPaths(paths), tr('Saved'))) { setDraft(null); res.refetch(); } };
  const reset = async () => {
    if (await confirm({ title: tr('Go back to the built-in list?'), message: tr('Your list is lost, and the agents can write in these files again.'), confirmLabel: tr('Go back') })) store(null);
  };
  return (
    <Panel title={tr('Protected paths')} subtitle={tr('Files and folders that need more care than the others.')}>
      {confirmUI}
      <Resource {...res} isEmpty={(d) => !d?.paths}>
        {(d) => (
          <>
            <Note role="note">
              {builtIn
                ? tr('This is the list ISL comes with: a change that touches it waits for a person and is never released on its own, until you save a list of your own, which the agents cannot touch at all.')
                : tr('This is your list: the agents cannot write in these files, and a change that touches one of them is refused.')}
            </Note>
            {d.company?.length > 0 && (
              <Note role="note">
                <p>{tr('The company closes these too, in every project, whatever the list below says:')}</p>
                <ul className="font-mono">{d.company.map((p) => <li key={p} className="break-all">{p}</li>)}</ul>
              </Note>
            )}
            <Field label={tr('One pattern per line')} hint={tr('Two asterisks stand for any folder: **/migrations/** is everything inside a folder called migrations.')}>
              <textarea className="input font-mono" rows={8} value={text} disabled={!canWrite} spellCheck={false} onChange={(e) => setDraft(e.target.value)} />
            </Field>
            <div className="flex flex-wrap items-center gap-3">
              {canWrite && <SaveButton busy={busy} dirty={dirty || builtIn} edited={dirty} about="rules:protectedPaths" onUndo={() => setDraft(null)} label={builtIn ? tr('Save as my list') : undefined} onClick={() => store(toList(text))} />}
              {canWrite && !builtIn && <button type="button" className="btn-ghost" disabled={busy} onClick={reset}>{tr('Go back to the built-in list')}</button>}
              <span className="text-note text-slate-500">{count === 1 ? tr('1 pattern saved') : tr('{n} patterns saved', { n: count })}</span>
            </div>
            <TryPath toast={toast} dirty={dirty} />
          </>
        )}
      </Resource>
    </Panel>
  );
}

function TryPath({ toast, dirty }) {
  const [path, setPath] = useState('');
  const [answer, setAnswer] = useState(null);
  const [busy, act] = useAction(toast);
  const check = async (e) => {
    e.preventDefault();
    const file = path.trim();
    const r = await act(() => api.checkProtected([file]));
    if (r) setAnswer({ file, rule: r.violations?.[0]?.rule });
  };
  return (
    <form onSubmit={check} data-not-lost className="space-y-2 border-t border-ink-800 pt-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label={tr('Try a path')} className="min-w-0 flex-1 basis-56" hint={dirty ? tr('The answer is about the saved list, not about your edits.') : tr('From the root of the project, for example src/index.js')}>
          <input className="input font-mono" value={path} spellCheck={false} onChange={(e) => setPath(e.target.value)} />
        </Field>
        <button type="submit" className="btn-ghost mb-5" disabled={busy || !path.trim()}>{tr('Try')}</button>
      </div>
      {answer && (
        <Note tone={answer.rule ? 'good' : 'info'} role="status">
          <span className="break-all font-mono">{answer.file}</span>{' '}
          {answer.rule ? tr('is on the list, because of {rule}', { rule: answer.rule }) : tr('is not on the list')}
        </Note>
      )}
    </form>
  );
}

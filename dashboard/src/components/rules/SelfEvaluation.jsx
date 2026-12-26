import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import { Empty, Spinner, ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { useAction, useDraft } from './hooks.js';
import { Field, Note, Panel } from './parts.jsx';

/** Above a certain size a change waits for a person. This says what another size would do, before it is used. */
export default function SelfEvaluation({ toast, canWrite = true }) {
  const res = useResource('governance-eval', () => api.evalSet());
  const [busy, act] = useAction(toast);
  const set = res.data?.set;
  const cases = set?.counts?.total || 0;
  const freeze = async () => { if (await act(() => api.freezeEvalSet(), tr('Copy taken'))) res.refetch(); };
  const freezeButton = canWrite && (
    <button type="button" className={cases ? 'btn-ghost' : 'btn-primary'} disabled={busy} onClick={freeze}>{busy && <Spinner />}{cases ? tr('Take a new copy') : tr('Take a copy of the past changes')}</button>
  );
  return (
    <Panel
      title={tr('Size of a change')}
      subtitle={tr('Above this size a change always waits for a person. Try another size on your past changes before you use it.')}
      action={cases > 0 && freezeButton}
    >
      <Resource
        {...res}
        isEmpty={() => !cases}
        emptyIcon="scale"
        emptyTitle={set ? tr('There are no past changes to compare yet') : tr('Nothing to compare with yet')}
        emptyHint={tr('A comparison needs a fixed copy of the past changes, so that two answers can be compared.')}
        empty={freezeButton || null}
      >
        {() => (
          <>
            <p className="text-[12px] text-slate-500">{cases === 1 ? tr('Compared on 1 past change, copied {when}.', { when: ago(set.frozenAt) }) : tr('Compared on {n} past changes, copied {when}.', { n: cases, when: ago(set.frozenAt) })}</p>
            <Compare key={set.version} toast={toast} canWrite={canWrite} />
          </>
        )}
      </Resource>
    </Panel>
  );
}

function Compare({ toast, canWrite }) {
  const res = useResource('governance-change-budget', () => api.changeBudget());
  const now = res.data && { softFiles: res.data.softFiles, softAdditions: res.data.softAdditions };
  const form = useDraft(now);
  const [result, setResult] = useState(null);
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const text = JSON.stringify(form.value);
  const shown = result?.text === text ? result.answer : null; // an answer about other numbers is not an answer

  const compare = async (e) => {
    e.preventDefault();
    const answer = await act(() => api.compareConfigs(form.value));
    if (answer) setResult({ text, answer });
  };
  const use = async () => {
    const looser = shown.flips.loosened > 0;
    if (looser && !(await confirm({ title: tr('Use a looser size?'), message: tr('Larger changes will be applied without a person looking at them first.'), confirmLabel: tr('Use this size') }))) return;
    if (await act(() => api.setChangeBudget(form.value), tr('Saved'))) { setResult(null); res.refetch(); }
  };

  return (
    <Resource {...res} isEmpty={(d) => d?.softFiles == null}>
      {(d) => (
        <form onSubmit={compare} className="space-y-3">
          {confirmUI}
          <div className="flex flex-wrap items-end gap-3">
            {[['softFiles', 'Changed files'], ['softAdditions', 'Added lines']].map(([k, label]) => (
              <Field key={k} label={tr(label)}>
                <input type="number" min="1" className="input w-32" value={form.value[k]} onChange={(e) => form.set({ [k]: e.target.value === '' ? '' : Number(e.target.value) })} />
              </Field>
            ))}
            <button type="submit" className="btn-ghost" disabled={busy || !form.dirty || !(form.value.softFiles > 0 && form.value.softAdditions > 0)}>{busy && <Spinner />}{tr('Compare')}</button>
          </div>
          <p className="text-[11px] text-slate-500">{tr('In use now: {files} files, {lines} added lines. Above {maxFiles} files or {maxLines} added lines a change is refused.', { files: d.softFiles, lines: d.softAdditions, maxFiles: d.hardFiles, maxLines: d.hardAdditions })}</p>
          {shown && <Verdict r={shown} />}
          {shown?.ok && form.dirty && canWrite && <button type="button" className={shown.safeToPromote ? 'btn-primary' : 'btn-danger'} disabled={busy} onClick={use}>{tr('Use this size')}</button>}
        </form>
      )}
    </Resource>
  );
}

function Verdict({ r }) {
  if (!r.ok) return <Note tone="bad" role="status">{say(r.reason)}</Note>;
  const { loosened, tightened } = r.flips;
  return (
    <>
      <Note tone={loosened ? 'bad' : tightened ? 'good' : 'info'} role="status">
        <p className="text-[13px] font-medium">
          {loosened === 1 ? tr('Looser: 1 verdict goes from waiting for a person to applied by itself.')
            : loosened ? tr('Looser: {n} verdicts go from waiting for a person to applied by themselves.', { n: loosened })
              : tightened === 1 ? tr('Stricter: 1 more verdict waits for a person.')
                : tightened ? tr('Stricter: {n} more verdicts wait for a person.', { n: tightened })
                  : tr('Nothing changes: every verdict stays the same.')}
        </p>
        {loosened > 0 && tightened > 0 && <p>{tr('And {n} become stricter.', { n: tightened })}</p>}
        <p>{tr('Each change is judged once for every level of trust an agent can have, when the real one is not known. In all, {n} verdicts.', { n: r.evaluations })}</p>
      </Note>
      <div className="overflow-x-auto">
        <table className="table">
          <thead><tr><th scope="col">{tr('Verdict')}</th><th scope="col" className="num">{tr('With the size in use')}</th><th scope="col" className="num">{tr('With the new size')}</th></tr></thead>
          <tbody>
            <tr><td>{tr('Waits for a person')}</td><td className="num">{r.baseline.held}</td><td className="num">{r.candidate.held}</td></tr>
            <tr><td>{tr('Applied by itself')}</td><td className="num">{r.baseline.auto}</td><td className="num">{r.candidate.auto}</td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

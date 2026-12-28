import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { Resource } from '../Resource.jsx';
import { Check, Choices, Field, Note } from '../rules/parts.jsx';
import { Spinner } from '../ui.jsx';
import FolderField, { useFolderCheck } from './FolderField.jsx';
import OnlineRepository, { NOWHERE, repositoryOf } from './OnlineRepository.jsx';
import { Text } from './ProjectForms.jsx';

const EMPTY = { kind: null, from: 'here', name: '', codePath: '', baseBranch: '', answers: {}, look: false, startGit: true, remote: NOWHERE };
/** Ten answers are long to write: they wait here if the page is left, until the project is added or given up. The token does not. */
let kept = EMPTY;
const keep = (v) => { kept = { ...v, remote: { ...v.remote, token: '' } }; return v; };
export const forgetNewProject = () => { kept = EMPTY; };

const folderName = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'new-software';

/** A software that does not exist yet, or one to improve: which of the two decides what is asked. */
export default function NewProject({ root, onClose, onCreated, toast }) {
  const [v, setV] = useState(kept);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  const questions = useResource('project-questions', api.projectQuestions);
  const fresh = v.kind === 'new';
  const copied = v.kind === 'existing' && v.from === 'online';
  const made = fresh || copied; // the folder is not there yet: ISL makes it
  const folder = useFolderCheck(v.codePath, made);
  const set = (patch) => setV((x) => keep({ ...x, ...patch }));
  const answer = (id, text) => setV((x) => keep({ ...x, answers: { ...x.answers, [id]: text } }));
  const noHistory = !made && ['none', 'empty'].includes(folder.result?.history);

  const create = async (e) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      // What was not looked at yet could need a word of who is adding it: the folder may have no history.
      const found = folder.result ?? await folder.check();
      if (!folder.result && (found.error || (!made && (!found.isDirectory || found.history !== 'ready')))) { setBusy(false); return; }
      const project = await api.createProject({
        name: v.name.trim(), codePath: v.codePath.trim(), baseBranch: v.baseBranch.trim() || null, kind: v.kind,
        brief: { answers: v.answers, look: v.look }, startGit: noHistory && v.startGit,
        from: copied ? 'online' : 'here', remote: repositoryOf(v.remote, { copied, fresh }),
      });
      forgetNewProject();
      invalidateResource('projects');
      const secrets = project.git?.leftOut?.length;
      toast?.(secrets ? tr('Project added. {n} files that look like secrets were left out of its history.', { n: secrets }) : tr('Project added'), { type: 'success' });
      onCreated({ ...project, look: v.look });
    } catch (err) {
      setProblem(err.message); // it stays: what to correct can be anywhere in a long page
      setBusy(false);
    }
  };

  return (
    <form onSubmit={create} className="card space-y-4 p-4">
      <h3 className="text-[13px] font-medium text-slate-200">{tr('New project')}</h3>
      <Choices
        legend={tr('What kind of project it is')} value={v.kind} onChange={(kind) => set({ kind })}
        options={[
          { value: 'new', label: tr('A new software'), hint: tr('It does not exist yet: ISL makes its folder, and the agents build it from the foundations up.') },
          { value: 'existing', label: tr('A software that exists already'), hint: tr('ISL reads its code, and the agents improve it.') },
        ]}
      />
      {v.kind && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Text label={tr('Name')} value={v.name} onChange={(e) => set({ name: e.target.value })} required />
            <Text label={tr('Base branch (optional)')} value={v.baseBranch} onChange={(e) => set({ baseBranch: e.target.value })} placeholder={fresh ? 'main' : copied ? tr('the main one there') : tr('the branch checked out now')} />
            {v.kind === 'existing' && (
              <div className="sm:col-span-2">
                <Choices
                  legend={tr('Where its code is')} value={v.from} onChange={(from) => set({ from, remote: { ...v.remote, kind: v.remote.kind || (from === 'online' ? 'github' : '') } })}
                  options={[{ value: 'here', label: tr('In a folder of this computer') }, { value: 'online', label: tr('In a repository online'), hint: tr('GitHub, GitLab, Azure DevOps or Bitbucket: ISL copies it here.') }]}
                />
              </div>
            )}
            <div className="space-y-3 sm:col-span-2">
              <FolderField label={made ? tr('Folder to make') : tr('Code folder')} value={v.codePath} onChange={(codePath) => set({ codePath })} folder={folder} root={root} toMake={made ? folderName(v.name) : undefined} />
              {noHistory && (
                <Note tone="warn">
                  <p>{tr('This folder has no history yet, and ISL needs one to work on a branch of its own.')}</p>
                  <Check label={tr('Start git in this folder')} hint={tr('What is in it becomes the first commit. Dependencies, generated files and secrets are left out, and no file is changed.')} checked={v.startGit} onChange={(startGit) => set({ startGit })} />
                </Note>
              )}
            </div>
          </div>
          <OnlineRepository value={v.remote} onChange={(remote) => set({ remote })} copied={copied} fresh={fresh} />
          <Resource {...questions} rows={4}>
            {(d) => (
              <fieldset className="space-y-3 border-t border-ink-800 pt-4">
                <legend className="sr-only">{tr('What the agents have to know')}</legend>
                <p className="max-w-2xl text-[12px] leading-relaxed text-slate-400">{tr('Every agent reads what you write here before it plans, writes or judges. Only the first answer is needed; what you leave empty, they decide or ask.')}</p>
                {d[v.kind].map((q) => <Question key={q.id} q={q} value={v.answers[q.id] ?? ''} onChange={(text) => answer(q.id, text)} />)}
                <Check label={tr('Have the four online researchers look into it first')} hint={tr('They look for what similar software does and what is recommended today. What you wrote above is what they start from: leave names and secrets out of it.')} checked={v.look} onChange={(look) => set({ look })} />
              </fieldset>
            )}
          </Resource>
        </>
      )}
      {problem && <Note tone="bad" role="alert"><p>{say(problem)}</p></Note>}
      {busy && v.remote.kind && <p role="status" className="text-right text-[12px] text-slate-400">{copied ? tr('ISL is copying the repository: a big one takes some minutes.') : tr('ISL is speaking with the repository.')}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => { forgetNewProject(); onClose(); }} className="btn-ghost">{tr('Cancel')}</button>
        <button type="submit" disabled={busy || !v.kind || !v.name.trim() || !v.codePath.trim() || folder.refused} className="btn-primary">{busy && <Spinner />} {tr('Add the project')}</button>
      </div>
    </form>
  );
}

function Question({ q, value, onChange }) {
  const input = { className: 'input', value, required: !!q.needed, onChange: (e) => onChange(e.target.value) };
  return (
    <Field label={say(q.question)} hint={q.hint && say(q.hint)}>
      {q.choices ? (
        <select {...input}>
          <option value="">{tr('Not decided yet')}</option>
          {q.choices.map((c) => <option key={c} value={c}>{say(c)}</option>)}
        </select>
      ) : q.short ? <input {...input} maxLength={1500} autoComplete="off" /> : <textarea {...input} maxLength={1500} rows={q.lines ? 4 : 2} className="input resize-y" />}
    </Field>
  );
}

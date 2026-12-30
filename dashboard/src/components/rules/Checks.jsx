import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import { t as tr } from '../../i18n.js';
import CompanyAsks from './CompanyAsks.jsx';
import { useAction, useDraft } from './hooks.js';
import { Check, Choices, Field, Panel, SaveButton } from './parts.jsx';

const MODE = { off: 'Off', advisory: 'Report only', enforce: 'Stop the change' };
const COVERAGE = {
  off: 'The new lines are not measured.',
  advisory: 'Every run says how much of the new code the tests cover. Nothing is stopped.',
  enforce: 'A change is undone when the tests cover less than the minimum of its new lines.',
};
const COMPANY_MODE = { advisory: 'the new lines are measured', enforce: 'a change is stopped below the minimum of new lines run by a test' };
const NAMES = {
  off: 'Changes are not checked for this.',
  advisory: 'A name that is used but defined nowhere is written in the log. Nothing is stopped.',
  enforce: 'A change that uses a name defined nowhere is undone.',
};
const MISTAKES = {
  off: 'The tests are not put to the test.',
  advisory: 'Every run says how many mistakes the tests noticed. Nothing is stopped.',
  enforce: 'A change is undone when its tests notice none of them.',
};
const COPIES = {
  off: 'Nobody looks for it.',
  advisory: 'What is found is written in the run. When the licence is unknown or asks for something in return, a person decides.',
  enforce: 'A change is undone when it copies code whose licence is unknown or asks for something in return.',
};
const modeOptions = (modes, hints) => modes.map((m) => ({ value: m, label: MODE[m] ? tr(MODE[m]) : m, hint: hints[m] && tr(hints[m]) }));

export function CoverageGate({ toast, canWrite = true }) {
  const res = useResource('governance-coverage-gate', () => api.coverageGate());
  const form = useDraft(res.data && { mode: res.data.mode, minPct: res.data.minPct });
  const [busy, act] = useAction(toast);
  const save = async () => {
    const answer = await act(() => api.setCoverageGate(form.value), tr('Saved'));
    if (answer) { form.replace({ mode: answer.mode, minPct: answer.minPct }); res.refetch(); }
  };
  return (
    <Panel title={tr('Tests on new code')} subtitle={tr('How much of the code a change adds must be run by a test. If it cannot be measured, the change goes on.')}>
      <Resource {...res} isEmpty={(d) => !d?.modes}>
        {(d) => (
          <>
            <CompanyAsks asks={[
              d.company?.mode && d.company.mode !== 'off' && tr(COMPANY_MODE[d.company.mode]),
              d.company?.minPct != null && tr('at least {n}% of the new lines run by a test', { n: d.company.minPct }),
            ]} />
            <Choices legend={tr('Tests on new code')} value={form.value.mode} options={modeOptions(d.modes, COVERAGE)} onChange={(mode) => form.set({ mode })} disabled={!canWrite} />
            <div className="flex flex-wrap items-end gap-3">
              <Field label={tr('Minimum covered, in %')} hint={tr('The suggested value is {n}%.', { n: d.defaultMinPct })}>
                <input type="number" min="0" max="100" className="input w-28" value={form.value.minPct} disabled={!canWrite || form.value.mode === 'off'} onChange={(e) => form.set({ minPct: e.target.value === '' ? '' : Number(e.target.value) })} />
              </Field>
              {canWrite && <SaveButton busy={busy} dirty={form.dirty} about="rules:checks" parts={['coverage']} onUndo={form.undo} disabled={form.value.minPct === ''} onClick={save} />}
            </div>
          </>
        )}
      </Resource>
    </Panel>
  );
}

/** One choice between the three modes, for a check that has nothing else to set. */
function ModeOnly({ id, part, load, store, title, subtitle, hints, toast, canWrite }) {
  const res = useResource(id, load);
  const form = useDraft(res.data && { mode: res.data.mode });
  const [busy, act] = useAction(toast);
  const save = async () => {
    const answer = await act(() => store(form.value.mode), tr('Saved'));
    if (answer) { form.replace({ mode: answer.mode }); res.refetch(); }
  };
  return (
    <Panel title={title} subtitle={subtitle}>
      <Resource {...res} isEmpty={(d) => !d?.modes}>
        {(d) => (
          <>
            <Choices legend={title} value={form.value.mode} options={modeOptions(d.modes, hints)} onChange={(mode) => form.set({ mode })} disabled={!canWrite} />
            {canWrite && <SaveButton busy={busy} dirty={form.dirty} about="rules:checks" parts={[part]} onUndo={form.undo} onClick={save} />}
          </>
        )}
      </Resource>
    </Panel>
  );
}

export const ScopeGate = ({ toast, canWrite = true }) => (
  <ModeOnly
    id="governance-scope-gate" part="scopeGate" load={() => api.scopeGate()} store={(mode) => api.setScopeGate(mode)} hints={NAMES} toast={toast} canWrite={canWrite}
    title={tr('Names that do not exist')}
    subtitle={tr('Finds code that calls something nobody defined. It reads JavaScript files only, and now and then it is wrong: let it report for a while before you let it stop changes.')}
  />
);

export const MutationCheck = ({ toast, canWrite = true }) => (
  <ModeOnly
    id="governance-mutation-check" part="mutationCheck" load={() => api.mutationCheck()} store={(mode) => api.setMutationCheck(mode)} hints={MISTAKES} toast={toast} canWrite={canWrite}
    title={tr('Tests that notice a mistake')}
    subtitle={tr('ISL puts up to three small mistakes in the lines a change adds, in its own copy, and runs the tests again: a useful test fails. It is skipped when the tests take more than a minute.')}
  />
);

export const CopiedCode = ({ toast, canWrite = true }) => (
  <ModeOnly
    id="governance-copied-code" part="copiedCode" load={() => api.copiedCode()} store={(mode) => api.setCopiedCode(mode)} hints={COPIES} toast={toast} canWrite={canWrite}
    title={tr('Code that somebody else wrote')}
    subtitle={tr('Each change is compared with the libraries installed for this project, and searched for the notices of a copy. Code of projects that are not installed here cannot be recognised.')}
  />
);

const SWITCHES = [
  ['requireTests', 'Ask for a test', 'A change that adds or edits no test is undone.'],
  ['blockOnHighCve', 'Stop on a critical vulnerability', 'Nothing is released while one is open in the dependencies, or before they are searched for the first time since ISL started.'],
];

export function QualityGates({ toast, canWrite = true }) {
  const res = useResource('governance-gates', () => api.qualityGates());
  const form = useDraft(res.data);
  const [busy, act] = useAction(toast);
  const save = async () => {
    const answer = await act(() => api.setQualityGates(form.value), tr('Saved'));
    if (answer) { form.replace(answer); res.refetch(); }
  };
  return (
    <Panel title={tr('Quality bar')} subtitle={tr('What your organisation asks of every change. When a change is refused, the reason names the rule and its value.')}>
      <Resource {...res} isEmpty={(d) => d?.minScore == null}>
        {({ company: c }) => (
          <>
            <CompanyAsks asks={[
              c?.minScore != null && tr('a score of at least {n}', { n: c.minScore }),
              c?.maxRisk && (c.maxRisk === 'low' ? tr('a person for anything above a low risk') : tr('a person for anything above a medium risk')),
              c?.requireTests && tr('a test with every change'),
              c?.blockOnHighCve && tr('nothing released while a critical vulnerability is open'),
            ]} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tr('Minimum score')} hint={tr('From 0 to 100. A change below it is undone. The minimum in Metrics, Targets counts too: the higher of the two applies.')}>
                <input type="number" min="0" max="100" className="input" value={form.value.minScore} disabled={!canWrite} onChange={(e) => form.set({ minScore: e.target.value === '' ? '' : Number(e.target.value) })} />
              </Field>
              <Field label={tr('Highest risk applied without a person')} hint={tr('Anything riskier goes to a person. A high risk always does.')}>
                <select className="input" value={form.value.maxRisk === 'low' ? 'low' : 'medium'} disabled={!canWrite} onChange={(e) => form.set({ maxRisk: e.target.value })}>
                  <option value="low">{tr('Low risk only')}</option>
                  <option value="medium">{tr('Up to medium risk')}</option>
                </select>
              </Field>
            </div>
            <Field label={tr('Specialists that read a change')} hint={tr('Only the agents that judge, and only those that know what the change touches. Each one is one more question to the model. With 0 nobody is called.')}>
              <input type="number" min="0" max="6" className="input w-28" value={form.value.specialists} disabled={!canWrite} onChange={(e) => form.set({ specialists: e.target.value === '' ? '' : Number(e.target.value) })} />
            </Field>
            <Field label={tr('Specialists that read a plan')} hint={tr('Only the agents that advise, and only those the plan is about: before any code is written they say what could go wrong. Each one is one more question to the model. With 0 nobody is called.')}>
              <input type="number" min="0" max="3" className="input w-28" value={form.value.advisers} disabled={!canWrite} onChange={(e) => form.set({ advisers: e.target.value === '' ? '' : Number(e.target.value) })} />
            </Field>
            <Field label={tr('Corrections before the judgement')} hint={tr('When the checks find a mistake, whoever made it is asked to correct it. What stays wrong is left out, if the others can do without it. With 0 one mistake undoes the whole run.')}>
              <input type="number" min="0" max="2" className="input w-28" value={form.value.repairs} disabled={!canWrite} onChange={(e) => form.set({ repairs: e.target.value === '' ? '' : Number(e.target.value) })} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              {SWITCHES.map(([k, label, hint]) => <Check key={k} label={tr(label)} hint={tr(hint)} checked={form.value[k]} disabled={!canWrite} onChange={(on) => form.set({ [k]: on })} />)}
            </div>
            <p className="text-note text-slate-500">{tr('A change after which the application no longer starts is always undone: this cannot be switched off.')}</p>
            {canWrite && <SaveButton busy={busy} dirty={form.dirty} about="rules:checks" parts={['gates']} onUndo={form.undo} disabled={form.value.minScore === ''} onClick={save} />}
          </>
        )}
      </Resource>
    </Panel>
  );
}

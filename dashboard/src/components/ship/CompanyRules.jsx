import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Ago, filled } from '../ui.jsx';
import { Check, Field, Panel, SaveButton } from '../rules/parts.jsx';
import { gapOf, ownName, toDraft } from '../rules/policyDraft.js';
import RuleList from '../rules/RuleList.jsx';
import { Trial, useTrial } from '../rules/RuleTrial.jsx';
import { useAction } from './useAction.js';

/** The least every project has to ask of a change. Each one can ask for more on its own page, never for less. */
export default function CompanyRules() {
  const res = useResource('admin:company-rules', api.companyRules);
  return (
    <Panel title={tr('What every project has to ask')} subtitle={tr('It holds in all the projects, from the next change. A project can be stricter on its own pages, never more lenient.')}>
      <Resource {...res} rows={8}>{(d) => <Form key={d.rules.version} data={d} onSaved={res.refetch} />}</Resource>
    </Panel>
  );
}

const numberOr = (v) => (v === '' || v == null ? null : Number(v));
const toForm = (r) => ({
  minScore: r.gates.minScore ?? '', maxRisk: r.gates.maxRisk ?? '', requireTests: r.gates.requireTests, blockOnHighCve: r.gates.blockOnHighCve,
  mode: r.coverage.mode, minPct: r.coverage.minPct ?? '', paths: r.protectedPaths.join('\n'), personReleases: r.personReleases,
  rules: toDraft({ rules: r.rules.map((x) => ({ ...x, id: ownName(x.id) })) }).rules,
});
const toBody = (f) => ({
  gates: { minScore: numberOr(f.minScore), maxRisk: f.maxRisk || null, requireTests: f.requireTests, blockOnHighCve: f.blockOnHighCve },
  coverage: { mode: f.mode, minPct: numberOr(f.minPct) },
  protectedPaths: f.paths.split('\n').map((s) => s.trim()).filter(Boolean),
  personReleases: f.personReleases, rules: f.rules.map((r) => r.rule),
});

function Form({ data, onSaved }) {
  const { rules: saved, outcomes, conditions } = data;
  const [form, setForm] = useState(() => toForm(saved));
  const [busy, run] = useAction();
  const toast = useToast();
  const set = (patch) => setForm({ ...form, ...patch });
  const body = toBody(form);
  const dirty = JSON.stringify(body) !== JSON.stringify(toBody(toForm(saved)));
  const complete = form.rules.every((r) => !gapOf(r.rule, form.rules));
  const trial = useTrial(JSON.stringify({ enabled: true, rules: body.rules }), complete && body.rules.length > 0);
  const save = async (e) => {
    e.preventDefault();
    if (await run('rules', () => api.saveCompanyRules(body))) { toast(tr('Rules saved'), { type: 'success' }); onSaved(); }
  };
  return (
    <form className="space-y-6" onSubmit={save}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tr('Minimum score')} hint={tr('From 0 to 100. Empty: each project decides.')}>
          <input type="number" min="0" max="100" className="input" value={form.minScore} onChange={(e) => set({ minScore: e.target.value })} />
        </Field>
        <Field label={tr('Highest risk applied without a person')}>
          <select className="input" value={form.maxRisk} onChange={(e) => set({ maxRisk: e.target.value })}>
            <option value="">{tr('Each project decides')}</option>
            <option value="low">{tr('Low risk only')}</option>
            <option value="medium">{tr('Up to medium risk')}</option>
          </select>
        </Field>
        <Field label={tr('Tests on new code')}>
          <select className="input" value={form.mode} onChange={(e) => set({ mode: e.target.value })}>
            <option value="off">{tr('Each project decides')}</option>
            <option value="advisory">{tr('At least report how much is covered')}</option>
            <option value="enforce">{tr('Stop the change below the minimum')}</option>
          </select>
        </Field>
        <Field label={tr('Minimum covered, in %')} hint={tr('Empty: each project decides.')}>
          <input type="number" min="0" max="100" className="input" value={form.minPct} onChange={(e) => set({ minPct: e.target.value })} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Check label={tr('Ask for a test')} hint={tr('A change that adds or edits no test is undone.')} checked={form.requireTests} onChange={(requireTests) => set({ requireTests })} />
        <Check label={tr('Stop on a critical vulnerability')} hint={tr('Nothing is released while one is open in the dependencies, or before they are searched for the first time since ISL started.')} checked={form.blockOnHighCve} onChange={(blockOnHighCve) => set({ blockOnHighCve })} />
        <Check label={tr('A person makes every release')} hint={tr('No project can release by itself, not even the changes that would qualify.')} checked={form.personReleases} onChange={(personReleases) => set({ personReleases })} />
      </div>
      <Field label={tr('Files no agent may touch, one pattern per line')} hint={tr('Two asterisks stand for any folder: **/migrations/** is everything inside a folder called migrations.')}>
        <textarea className="input font-mono" rows={4} value={form.paths} spellCheck={false} onChange={(e) => set({ paths: e.target.value })} />
      </Field>
      <div className="space-y-3">
        <div>
          <h4 className="text-lead font-medium text-slate-200">{tr('Changes that wait for a person')}</h4>
          <p className="mt-0.5 text-body leading-relaxed text-slate-500">{tr('They are read together with the rules of each project. A rule of a project that lets something through does not undo one of these.')}</p>
        </div>
        <RuleList rules={form.rules} outcomes={outcomes} conditions={conditions} onChange={(rules) => set({ rules })} />
        {/* Only the project that is open can be tried, and only by who may read it: useful when there, no reason to stop when not. */}
        {body.rules.length > 0 && complete && !trial.error && (
          <div className="space-y-1">
            <p className="text-note text-slate-500">{tr('In the project that is open now:')}</p>
            <Trial trial={trial} rules={body.rules} />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SaveButton busy={!!busy} dirty={dirty} about="rules:company" onUndo={() => setForm(toForm(saved))} disabled={!complete} />
        {saved.updatedAt && <span className="text-note text-slate-500">{filled(tr('Version {n}, saved by {who}, {when}'), { n: saved.version, who: saved.updatedBy || '—', when: <Ago ts={saved.updatedAt} /> })}</span>}
      </div>
    </form>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useFilter } from '../../filters.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { Resource } from '../Resource.jsx';
import Icon from '../Icon.jsx';
import { SeverityPill, Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { useAction, useRights } from './hooks.js';
import { Field, Panel } from './parts.jsx';
import Pick from '../Pick.jsx';
import { nameOfACopy } from '../../words.js';

const CATEGORIES = {
  security: 'Security', performance: 'Speed', reliability: 'Reliability', maintainability: 'Easy to maintain', style: 'Style', testing: 'Tests',
  accessibility: 'Accessibility', api: 'Interfaces', observability: 'Diagnostics', privacy: 'Privacy', 'supply-chain': 'Dependencies',
};
const SEVERITIES = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['critical', 'Critical']];
const categoryName = (c) => (CATEGORIES[c] ? tr(CATEGORIES[c]) : c);
/** The rules of the catalogue come back at every start of ISL: only the ones the team wrote can really go. */
const isTeamRule = (p) => p.source === 'custom';

export default function TeamRules({ codeStats, toast }) {
  const [language, setLanguage] = useFilter('language');
  const [adding, setAdding] = useState(null); // {} for a new rule, or the one it starts from
  const { can } = useRights();
  const canWrite = can('context.write');
  const [busy, act] = useAction(toast);
  const res = useResource(`best-practices:${language || 'all'}`, () => api.bestPractices(language ? { language } : {}));
  const refresh = () => invalidateResource('best-practices:*');

  const remove = async (p) => {
    if (await act(() => api.deletePractice(p.id), tr('Rule removed'), (r) => r?.undo && (() => api.undo(r.undo).then(refresh)))) refresh();
  };

  return (
    <Resource {...res} rows={5} isEmpty={(d) => !d?.byLanguage}>
      {(d) => {
        const total = d.byLanguage.reduce((n, b) => n + b.count, 0);
        const mine = d.list.filter(isTeamRule);
        return (
          <Panel
            title={tr('The rules')}
            subtitle={tr('{n} rules for {m} languages. The check asks a model whether the code follows them.', { n: total, m: d.byLanguage.length })}
            action={canWrite && !adding && <button type="button" className="btn-primary" onClick={() => setAdding({})}><Icon name="plus" /> {tr('Add a team rule')}</button>}
          >
            {adding && <AddRule key={adding.id ?? ''} from={adding.id ? adding : null} names={d.list.map((p) => p.title)} languages={languagesOf(d.byLanguage, codeStats)} initial={language} toast={toast} onClose={() => setAdding(null)} onAdded={() => { setAdding(null); refresh(); }} />}
            <label className="flex items-center gap-2 text-body text-slate-400">
              {tr('Programming language')}
              <Pick className="input w-56" value={language} onChange={setLanguage} options={[{ value: '', label: tr('All languages') }, ...d.byLanguage.map((b) => ({ value: b.language, label: `${b.language} (${b.count})` }))]} />
            </label>
            <ul className="max-h-[60vh] divide-y divide-ink-800 overflow-y-auto">
              {[...mine, ...d.list.filter((p) => !isTeamRule(p))].map((p) => (
                <li key={p.id} className="flex items-start gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-note text-slate-500">
                      <SeverityPill severity={p.severity} />
                      <span>{p.language}</span><span>{categoryName(p.category)}</span>
                      {isTeamRule(p) && <span className="text-slate-300">{tr('rule of your team')}</span>}
                    </div>
                    <div className="mt-1 break-words text-body font-medium text-slate-200">{p.title}</div>
                    <p className="break-words text-body leading-relaxed text-slate-400">{p.rule}</p>
                    {p.rationale && <p className="mt-0.5 break-words text-note leading-relaxed text-slate-500">{p.rationale}</p>}
                  </div>
                  {canWrite && <button type="button" className="btn-ghost" disabled={busy} onClick={() => setAdding(p)} aria-label={tr('Duplicate {name}', { name: p.title })} title={tr('Duplicate: a rule of your team that starts from this one')}><Icon name="copy" /></button>}
                  {canWrite && isTeamRule(p) && <button type="button" className="btn-ghost" disabled={busy} onClick={() => remove(p)} aria-label={tr('Remove the rule {name}', { name: p.title })}><Icon name="trash" /></button>}
                </li>
              ))}
            </ul>
          </Panel>
        );
      }}
    </Resource>
  );
}

/** Those of the project first, then every language the catalogue knows. */
function languagesOf(byLanguage, codeStats) {
  const project = (codeStats?.byLanguage || []).filter((l) => l.pct != null).map((l) => l.key);
  return [...new Set([...project, 'general', ...byLanguage.map((b) => b.language).sort()])];
}

function AddRule({ from, names, languages, initial, toast, onClose, onAdded }) {
  const [form, setForm] = useState(from
    ? { language: from.language, category: from.category, severity: from.severity, title: nameOfACopy(from.title, names, 200), rule: from.rule, rationale: from.rationale ?? '' }
    : { language: initial || languages[0], category: 'maintainability', severity: 'medium', title: '', rule: '', rationale: '' });
  const [busy, act] = useAction(toast);
  const put = (k) => (v) => setForm({ ...form, [k]: v });
  const field = (k) => ({ value: form[k], onChange: (e) => put(k)(e.target.value) });

  const submit = async (e) => {
    e.preventDefault();
    if (await act(() => api.addPractice({ ...form, title: form.title.trim(), rule: form.rule.trim(), rationale: form.rationale.trim() || undefined }), tr('Rule added'))) onAdded();
  };

  return (
    <form className="space-y-3 rounded-lg border border-ink-800 p-3" onSubmit={submit}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={tr('Programming language')}><Pick className="input" value={form.language} onChange={put('language')} options={languages.map((l) => ({ value: l, label: l === 'general' ? tr('Every language') : l }))} /></Field>
        <Field label={tr('About')}><Pick className="input" value={form.category} onChange={put('category')} options={Object.keys(CATEGORIES).map((c) => ({ value: c, label: categoryName(c) }))} /></Field>
        <Field label={tr('How serious it is')}><select className="input" {...field('severity')}>{SEVERITIES.map(([v, label]) => <option key={v} value={v}>{tr(label)}</option>)}</select></Field>
      </div>
      <Field label={tr('Title')}><input className="input" required {...field('title')} /></Field>
      <Field label={tr('What the code must do, or must not do')}><textarea className="input" required rows={2} {...field('rule')} /></Field>
      <Field label={tr('Why (optional)')}><input className="input" {...field('rationale')} /></Field>
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner />}{tr('Add')}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
      </div>
    </form>
  );
}

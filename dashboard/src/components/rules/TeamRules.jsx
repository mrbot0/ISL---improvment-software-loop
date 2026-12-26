import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import Icon from '../Icon.jsx';
import { SeverityPill, Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { useAction, useRights } from './hooks.js';
import { Field, Panel } from './parts.jsx';

const CATEGORIES = {
  security: 'Security', performance: 'Speed', reliability: 'Reliability', maintainability: 'Easy to maintain', style: 'Style', testing: 'Tests',
  accessibility: 'Accessibility', api: 'Interfaces', observability: 'Diagnostics', privacy: 'Privacy', 'supply-chain': 'Dependencies',
};
const SEVERITIES = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['critical', 'Critical']];
const categoryName = (c) => (CATEGORIES[c] ? tr(CATEGORIES[c]) : c);
/** The rules of the catalogue come back at every start of ISL: only the ones the team wrote can really go. */
const isTeamRule = (p) => p.source === 'custom';

export default function TeamRules({ codeStats, toast }) {
  const [language, setLanguage] = useState('');
  const [adding, setAdding] = useState(false);
  const { can } = useRights();
  const canWrite = can('backlog.write');
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const res = useResource(`best-practices:${language || 'all'}`, () => api.bestPractices(language ? { language } : {}));
  const refresh = () => invalidateResource('best-practices:*');

  const remove = async (p) => {
    if (!(await confirm({ title: tr('Remove this rule?'), message: p.title, confirmLabel: tr('Remove') }))) return;
    if (await act(() => api.deletePractice(p.id), tr('Rule removed'))) refresh();
  };

  return (
    <Resource {...res} rows={5} isEmpty={(d) => !d?.byLanguage} emptyTitle={tr('No rules')}>
      {(d) => {
        const total = d.byLanguage.reduce((n, b) => n + b.count, 0);
        const mine = d.list.filter(isTeamRule);
        return (
          <Panel
            title={tr('The rules')}
            subtitle={tr('{n} rules for {m} languages. The check asks a model whether the code follows them.', { n: total, m: d.byLanguage.length })}
            action={canWrite && !adding && <button type="button" className="btn-primary" onClick={() => setAdding(true)}><Icon name="plus" /> {tr('Add a team rule')}</button>}
          >
            {confirmUI}
            {adding && <AddRule languages={languagesOf(d.byLanguage, codeStats)} initial={language} toast={toast} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); refresh(); }} />}
            <label className="flex items-center gap-2 text-[12px] text-slate-400">
              {tr('Programming language')}
              <select className="input w-56" value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option value="">{tr('All languages')}</option>
                {d.byLanguage.map((b) => <option key={b.language} value={b.language}>{b.language} ({b.count})</option>)}
              </select>
            </label>
            <ul className="max-h-[60vh] divide-y divide-ink-800 overflow-y-auto">
              {[...mine, ...d.list.filter((p) => !isTeamRule(p))].map((p) => (
                <li key={p.id} className="flex items-start gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <SeverityPill severity={p.severity} />
                      <span>{p.language}</span><span>{categoryName(p.category)}</span>
                      {isTeamRule(p) && <span className="text-brand-light">{tr('rule of your team')}</span>}
                    </div>
                    <div className="mt-1 break-words text-[12px] font-medium text-slate-200">{p.title}</div>
                    <p className="break-words text-[12px] leading-relaxed text-slate-400">{p.rule}</p>
                    {p.rationale && <p className="mt-0.5 break-words text-[11px] leading-relaxed text-slate-500">{p.rationale}</p>}
                  </div>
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

function AddRule({ languages, initial, toast, onClose, onAdded }) {
  const [form, setForm] = useState({ language: initial || languages[0], category: 'maintainability', severity: 'medium', title: '', rule: '', rationale: '' });
  const [taken, setTaken] = useState(false);
  const [busy, act] = useAction(toast);
  const field = (k) => ({ value: form[k], onChange: (e) => { setTaken(false); setForm({ ...form, [k]: e.target.value }); } });

  const submit = async (e) => {
    e.preventDefault();
    const title = form.title.trim();
    // The server drops a second rule with the same title without saying so, and answers as if it were saved.
    const existing = await act(() => api.bestPractices({ language: form.language }));
    if (!existing) return;
    if (existing.list.some((p) => p.title === title)) { setTaken(true); return; }
    if (await act(() => api.addPractice({ ...form, title, rule: form.rule.trim(), rationale: form.rationale.trim() || undefined }), tr('Rule added'))) onAdded();
  };

  return (
    <form className="space-y-3 rounded-lg border border-ink-800 p-3" onSubmit={submit}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={tr('Programming language')}><select className="input" {...field('language')}>{languages.map((l) => <option key={l} value={l}>{l === 'general' ? tr('Every language') : l}</option>)}</select></Field>
        <Field label={tr('About')}><select className="input" {...field('category')}>{Object.keys(CATEGORIES).map((c) => <option key={c} value={c}>{categoryName(c)}</option>)}</select></Field>
        <Field label={tr('How serious it is')}><select className="input" {...field('severity')}>{SEVERITIES.map(([v, label]) => <option key={v} value={v}>{tr(label)}</option>)}</select></Field>
      </div>
      <Field label={tr('Title')}><input className="input" {...field('title')} /></Field>
      <Field label={tr('What the code must do, or must not do')}><textarea className="input" rows={2} {...field('rule')} /></Field>
      <Field label={tr('Why (optional)')}><input className="input" {...field('rationale')} /></Field>
      {taken && <p role="alert" className="text-[12px] text-amber-300">{tr('There is already a rule with this title for this language. Choose another title.')}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy || !form.title.trim() || !form.rule.trim()}>{busy && <Spinner />}{tr('Add')}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
      </div>
    </form>
  );
}

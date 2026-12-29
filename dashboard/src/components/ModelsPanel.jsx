import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';
import Icon from './Icon.jsx';
import { DraftForm, Field, useDraft } from './metrics/draft.jsx';
import { num, when } from './metrics/parts.jsx';
import { Resource } from './Resource.jsx';

/** The steps that can have a model of their own, and what each one does with it. */
const STEPS = [
  { id: 'implement', label: 'Implement', hint: 'Writes the changes. This is where a strong model pays off most.' },
  { id: 'review', label: 'Review', hint: 'Reads the change and grades it.' },
  { id: 'security', label: 'Security', hint: 'Looks for weakened protections in the change.' },
  { id: 'plan', label: 'Plan', hint: 'Chooses the tasks of a run. A fast model is enough.' },
  { id: 'research', label: 'Research', hint: 'Reads the web and proposes ideas.' },
];

/** Why a model is the one in use: chosen here, set where the server starts, the default, or in the place of one that is not there. */
const inUse = ({ model, from, missing } = {}) => {
  if (missing && (!model || model === missing)) return tr('In use: none. {model} is not installed.', { model: missing });
  if (missing) return tr('In use: {model}, because {missing} is not installed.', { model, missing });
  if (!model) return tr('In use: none.');
  if (from === 'setting') return tr('In use: {model}, chosen here.', { model });
  if (from === 'installed') return tr('In use: {model}, the strongest one installed.', { model });
  if (from === 'env') return tr('In use: {model}, set where the server is started.', { model });
  return tr('In use: {model}, the default.', { model });
};

/**
 * Which model does what, chosen among the ones that are really installed. It does not touch what a
 * manager or a person has set for a single agent: that is on the Models page.
 */
export default function ModelsPanel({ toast, onDirty }) {
  const res = useResource('models', api.models, { interval: SAFETY_NET_MS });
  const { default: base, chat, embed, roles = {} } = res.data?.config || {};
  // Kept up here so that a refresh that fails, and shows its error, does not throw away the choices.
  const draft = useDraft({ default: base, chat, embed, ...Object.fromEntries(STEPS.map((s) => [`step:${s.id}`, roles[s.id]])) });
  return (
    <Resource {...res} rows={4} isEmpty={(d) => !d?.config || !d?.effective}>
      {(d) => <ModelChoice d={d} draft={draft} toast={toast} onDirty={onDirty} />}
    </Resource>
  );
}

function ModelChoice({ d, draft, toast, onDirty }) {
  const [busy, setBusy] = useState(null);
  const [tested, setTested] = useState({});
  const found = d.detected;

  const act = async (name, fn) => {
    setBusy(name);
    try {
      await fn();
    } catch (e) {
      toast?.(e.message, { type: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const detect = () => act('detect', async () => {
    const n = (await api.detectModels()).detected.models.length;
    invalidateResource('models');
    toast?.(n === 1 ? tr('1 model found') : tr('{n} models found', { n }), { type: n ? 'success' : 'warn' });
  });
  // The choices made here are cleared; the models chosen for a single agent stay.
  const reset = () => act('reset', async () => {
    const before = d.config;
    await api.resetModelConfig();
    draft.reset();
    invalidateResource('models');
    toast?.(tr('Back to the default models'), { type: 'success', undo: () => api.setModelConfig(before).then(() => invalidateResource('models')) });
  });
  const test = (m) => act(m.id, async () => {
    const r = await api.testModel(m.id, !!m.embedding);
    setTested((t) => ({ ...t, [m.id]: r }));
    if (!r.ok) toast?.(tr('{model} did not answer: {why}', { model: m.id, why: say(r.detail) }), { type: 'error' });
  });
  const save = async (changed) => {
    const steps = Object.entries(changed).filter(([k]) => k.startsWith('step:')).map(([k, v]) => [k.slice(5), v]);
    const top = Object.fromEntries(Object.entries(changed).filter(([k]) => !k.startsWith('step:')));
    await api.setModelConfig({ ...top, ...(steps.length ? { roles: Object.fromEntries(steps) } : {}) });
    invalidateResource('models');
  };

  const answering = found?.chatModels || [];
  // Installed, but not among the ones the company allows: seen, so that nobody looks for it, and not to be chosen.
  const refused = new Set((found?.models || []).filter((m) => m.approved === false).map((m) => m.id));
  const provider = (name, p) => (
    <span key={name} className={`flex items-center gap-1.5 text-[12px] ${p?.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
      <Icon name={p?.ok ? 'check' : 'alert'} /> {name}
      <span className="text-slate-500">{p?.ok ? (p.count === 1 ? tr('1 model') : p.count == null ? tr('reachable') : tr('{n} models', { n: num(p.count) })) : p?.error || tr('unreachable')}</span>
    </span>
  );
  const choice = (name, label, hint, options, none = tr('Use the default')) => (
    <Field key={name} label={label} hint={hint}>
      {(ids) => (
        <select {...ids} className="input" value={draft.value(name) || ''} onChange={(e) => draft.set(name, e.target.value)}>
          <option value="">{none}</option>
          {options.map((m) => <option key={m} value={m} disabled={refused.has(m) && draft.value(name) !== m}>{refused.has(m) ? tr('{model} (not approved)', { model: m }) : m}</option>)}
          {draft.value(name) && !options.includes(draft.value(name)) && <option value={draft.value(name)}>{tr('{model} (not installed)', { model: draft.value(name) })}</option>}
        </select>
      )}
    </Field>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {found ? provider('Ollama', found.providers?.ollama) : <span className="text-[12px] text-slate-400">{tr('Nobody has looked for models yet.')}</span>}
        {found?.providers?.openaiCompat && provider(tr('Compatible server'), found.providers.openaiCompat)}
        <div className="flex-1" />
        <button type="button" onClick={detect} disabled={!!busy} className="btn-ghost"><Icon name="refresh" /> {busy === 'detect' ? tr('Looking…') : tr('Look for models')}</button>
      </div>

      <DraftForm
        draft={draft}
        onDirty={onDirty}
        onSave={save}
        saved={tr('Saved: it applies from the next call')}
        extra={<button type="button" className="btn-ghost" disabled={!!busy} onClick={reset}>{tr('Use the defaults')}</button>}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {choice('default', tr('Default model'), `${tr('Does everything that has no model of its own.')} ${inUse(d.effective.default)}`, answering, tr('As set on the server'))}
          {choice('chat', tr('Alfred, your assistant'), `${tr('Answers in the chat.')} ${inUse(d.effective.chat)}`, answering)}
          {choice('embed', tr('Search by meaning'), `${tr('Used to find code by what it does. Without it the search goes by words.')} ${inUse(d.effective.embed)}`, found?.embedModels || [], tr('None: search by words'))}
        </div>
        <details className="rounded-lg border border-ink-800 px-3 py-2">
          <summary className="cursor-pointer text-[12px] font-medium text-slate-300">{tr('A different model for each step')}</summary>
          <div className="mt-3 grid gap-4 pb-1 sm:grid-cols-2">
            {STEPS.map((s) => choice(`step:${s.id}`, tr(s.label), `${tr(s.hint)} ${inUse(d.effective.roles?.[s.id])}`, answering))}
          </div>
        </details>
      </DraftForm>

      {found?.models?.length > 0 && (
        <details className="rounded-lg border border-ink-800 px-3 py-2">
          <summary className="cursor-pointer text-[12px] font-medium text-slate-300">{tr('Try the installed models ({n})', { n: found.models.length })}</summary>
          <ul className="mt-2 divide-y divide-ink-800">
            {found.models.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-[12px]">
                <span className="min-w-0 flex-1 basis-40 truncate text-slate-300" title={m.id}>{m.id}</span>
                <span className="text-[11px] text-slate-500">{[m.embedding && tr('search by meaning'), m.approved === false && tr('not approved by the company'), m.remote && tr('runs elsewhere'), m.loaded && tr('in memory'), m.params, m.sizeGB != null && `${m.sizeGB} GB`].filter(Boolean).join(' · ')}</span>
                {tested[m.id] && <span className={tested[m.id].ok ? 'text-emerald-300' : 'text-rose-300'}><Icon name={tested[m.id].ok ? 'check' : 'x'} /> {tested[m.id].ok ? `${num(tested[m.id].ms)} ms` : tr('no answer')}</span>}
                <button type="button" onClick={() => test(m)} disabled={!!busy} className="btn-ghost" aria-label={tr('Try {model}', { model: m.id })}>{busy === m.id ? tr('Trying…') : tr('Try it')}</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {found?.detectedAt && <p className="text-[11px] text-slate-500">{tr('Last looked for models: {when}', { when: when(found.detectedAt) })}</p>}
    </div>
  );
}

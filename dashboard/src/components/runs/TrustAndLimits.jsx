import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { accentRgb } from '../charts.jsx';
import { Resource } from '../Resource.jsx';
import { Empty, Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { TRUST, Tag } from './pills.jsx';
import Edits from '../Edits.jsx';

/** What each agent earned with its past work, and so which of its changes wait. */
export function TrustLedger({ trust = [] }) {
  return (
    <section className="card">
      <div className="border-b border-ink-800 px-4 py-2.5">
        <h3 className="text-lead font-medium text-slate-200">{tr('How much each agent is trusted')}</h3>
        <p className="text-note text-slate-500">{tr('It is worked out from how many of its changes landed, and from the ones people rejected.')}</p>
      </div>
      {!trust.length ? <Empty icon="agents" title={tr('No history yet')} hint={tr('Trust grows as agents land their work.')} /> : (
        <ul className="divide-y divide-ink-800">
          {trust.map((t) => (
            <li key={t.agent} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-body">
              <span className="w-32 truncate font-medium text-slate-200" title={t.agent}>{t.agent}</span>
              <Tag of={TRUST} is={t.level} />
              <span className="min-w-0 flex-1 basis-48 text-note text-slate-500">{TRUST[t.level] && tr(TRUST[t.level].what)}</span>
              {t.rejected > 0 && <span className="text-note text-bad">{t.rejected === 1 ? tr('1 rejected by a person') : tr('{n} rejected by people', { n: t.rejected })}</span>}
              {t.postDeployBreaches > 0 && <span className="text-note text-bad">{t.postDeployBreaches === 1 ? tr('1 problem after release') : tr('{n} problems after release', { n: t.postDeployBreaches })}</span>}
              <span className="flex items-center gap-2">
                <span className="h-1.5 w-20 overflow-hidden rounded-full bg-ink-800" aria-hidden="true">
                  <span className="block h-full" style={{ width: `${t.landRate ?? 0}%`, background: accentRgb(t.landRate >= 55 ? 'good' : t.landRate >= 35 ? 'warn' : 'bad') }} />
                </span>
                <span className="w-28 text-right text-note tabular-nums text-slate-400">{tr('{n} of {m} landed', { n: t.landed ?? 0, m: t.attempts ?? 0 })}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const FIELDS = [
  { key: 'softFiles', group: 'soft', label: 'Files' },
  { key: 'softAdditions', group: 'soft', label: 'New lines' },
  { key: 'hardFiles', group: 'hard', label: 'Files' },
  { key: 'hardAdditions', group: 'hard', label: 'New lines' },
  { key: 'refactorMultiplier', group: 'refactor', label: 'Times bigger' },
];
const GROUPS = [
  { id: 'soft', title: 'Above this, it waits for you' },
  { id: 'hard', title: 'Above this, it is undone' },
  { id: 'refactor', title: 'A refactoring may be this much bigger' },
];

/**
 * How big a change may be. `draft` holds only the fields somebody touched and lives in the page: a
 * refresh, or a look at another tab, must not throw away what was typed.
 */
export function ChangeLimits({ draft, onDraft, toast }) {
  const res = useResource('change-budget', () => api.changeBudget());
  const [saving, setSaving] = useState(false);
  const budget = res.data;
  const typed = Object.entries(draft).filter(([k, v]) => String(v) !== String(budget?.[k] ?? ''));
  const wrong = typed.some(([, v]) => !(Number(v) > 0));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.setChangeBudget(Object.fromEntries(typed.map(([k, v]) => [k, Number(v)])));
      onDraft({});
      res.refetch();
      toast?.(tr('Limits saved'), { type: 'success' });
    } catch (err) {
      toast?.(err.message, { type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="card p-4" onSubmit={save}>
      <h3 className="text-lead font-medium text-slate-200">{tr('How big a change can be')}</h3>
      <div className="mt-3">
        <Resource {...res} data={budget} error={budget ? null : res.error} rows={2}>
          <div className="grid gap-4 sm:grid-cols-3">
            {GROUPS.map((g) => (
              <fieldset key={g.id} className="min-w-0">
                <legend className="mb-1.5 text-body text-slate-400">{tr(g.title)}</legend>
                <div className="flex gap-2">
                  {FIELDS.filter((f) => f.group === g.id).map((f) => {
                    const value = draft[f.key] ?? budget?.[f.key] ?? '';
                    return (
                      <label key={f.key} className="min-w-0 flex-1 text-note text-slate-500">
                        {tr(f.label)}
                        <input type="number" min="1" step={f.key === 'refactorMultiplier' ? 'any' : 1} value={value} onChange={(e) => onDraft({ ...draft, [f.key]: e.target.value })} aria-invalid={!(Number(value) > 0)} className="input mt-1 w-full" />
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>
        </Resource>
      </div>
      {typed.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="submit" disabled={saving || wrong} className="btn-primary">{saving && <Spinner />} {tr('Save')}</button>
          <Edits about="rules:checks" parts={['changeSize']} />
          <button type="button" disabled={saving} onClick={() => onDraft({})} className="btn-ghost">{tr('Cancel')}</button>
          {wrong && <span role="alert" className="text-body text-bad">{tr('Every limit must be a number above zero.')}</span>}
        </div>
      )}
    </form>
  );
}

import { useId, useState } from 'react';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { Check, Field } from './parts.jsx';
import { CONDITION_TYPES, READY_RULES, asList, emptyValue, gapOf, newRule, typeOf, withACopy } from './policyDraft.js';
import Pick from '../Pick.jsx';

export const OUTCOMES = {
  allow: ['Change nothing', 'ISL decides as it does today.'],
  review: ['Wait for a person', 'A person must decide, whatever the agent has earned.'],
  deny: ['Wait for a person and never release by itself', 'A person must decide, and the change is never released on its own: releasing it by hand asks for an explicit confirmation.'],
};
const GAPS = {
  name: 'Give this rule a name.',
  sameName: 'Another rule has the same name.',
  conditions: 'Add a condition, or say that the rule is for every change.',
  value: 'Fill in every condition.',
};

/** Rules on which changes wait for a person, and the ways to add one. `rules` are the ones of a draft: `{ key, rule }`. */
export default function RuleList({ rules, outcomes, conditions, known, disabled, onChange }) {
  return (
    <>
      <ul className="space-y-3">
        {rules.map((r) => (
          <Rule
            key={r.key}
            rule={r.rule}
            gap={gapOf(r.rule, rules)}
            outcomes={outcomes}
            conditions={conditions}
            known={known}
            disabled={disabled}
            onChange={(rule) => onChange(rules.map((x) => (x.key === r.key ? { key: r.key, rule } : x)))}
            onDuplicate={() => onChange(withACopy(rules, r.key))}
            onRemove={() => onChange(rules.filter((x) => x.key !== r.key))}
          />
        ))}
      </ul>
      {!disabled && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-ghost" onClick={() => onChange([...rules, newRule(rules)])}><Icon name="plus" /> {tr('Add a rule')}</button>
          <Pick className="input sm:w-72" aria-label={tr('Add a ready-made rule')} value="" onChange={(v) => onChange([...rules, newRule(rules, READY_RULES.find((r) => r.id === v))])} placeholder={tr('Add a ready-made rule')} options={READY_RULES.map((r) => ({ value: r.id, label: tr(r.label) }))} />
        </div>
      )}
    </>
  );
}

function Rule({ rule, gap, outcomes, conditions, known, disabled, onChange, onDuplicate, onRemove }) {
  const when = rule.when || {};
  const used = Object.keys(when);
  const free = Object.keys(conditions).filter((c) => !used.includes(c));
  const set = (patch) => onChange({ ...rule, ...patch });
  const setCondition = (c, value) => set({ when: { ...when, [c]: value }, matchAll: undefined });
  const removeCondition = (c) => set({ when: Object.fromEntries(Object.entries(when).filter(([k]) => k !== c)) });
  const labelOf = (c) => (CONDITION_TYPES[c] ? tr(CONDITION_TYPES[c].label) : c);
  const outcome = OUTCOMES[rule.then];

  return (
    <li className="space-y-3 rounded-lg border border-ink-800 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label={tr('Name of the rule')} className="min-w-0 flex-1 basis-40">
          <input className="input" value={rule.id || ''} disabled={disabled} spellCheck={false} onChange={(e) => set({ id: e.target.value })} />
        </Field>
        <Field label={tr('What happens')} className="min-w-0 flex-1 basis-56">
          <select className="input" value={rule.then} disabled={disabled} onChange={(e) => set({ then: e.target.value })}>
            {Object.keys(outcomes).map((o) => <option key={o} value={o}>{OUTCOMES[o] ? tr(OUTCOMES[o][0]) : o}</option>)}
          </select>
        </Field>
        {!disabled && <button type="button" className="btn-ghost" onClick={onDuplicate} aria-label={tr('Duplicate {name}', { name: rule.id })} title={tr('Duplicate')}><Icon name="copy" /></button>}
        {!disabled && <button type="button" className="btn-ghost" onClick={onRemove} aria-label={tr('Remove the rule {name}', { name: rule.id })}><Icon name="trash" /></button>}
      </div>
      <p className="text-note leading-relaxed text-slate-500">{outcome ? tr(outcome[1]) : outcomes[rule.then]}</p>

      <div className="space-y-2">
        <div className="text-note font-medium text-slate-400">{used.length > 1 ? tr('When all of these are true') : tr('When')}</div>
        {used.map((c) => (
          <div key={c} className="flex items-start gap-2">
            <div className="min-w-0 flex-1"><Condition id={c} label={labelOf(c)} fallback={conditions[c]} names={known?.[c]} value={when[c]} disabled={disabled} onChange={(v) => setCondition(c, v)} /></div>
            {!disabled && <button type="button" className="btn-ghost mt-5" onClick={() => removeCondition(c)} aria-label={tr('Remove the condition {name}', { name: labelOf(c) })}><Icon name="x" /></button>}
          </div>
        ))}
        {!used.length && <Check label={tr('Every change, with no conditions')} checked={rule.matchAll} disabled={disabled} onChange={(on) => set({ matchAll: on || undefined })} />}
        {!disabled && !rule.matchAll && free.length > 0 && (
          <Pick className="input sm:w-64" aria-label={tr('Add a condition')} value="" onChange={(v) => setCondition(v, emptyValue(v))} placeholder={tr('Add a condition')} options={free.map((c) => ({ value: c, label: labelOf(c) }))} />
        )}
      </div>

      {rule.then !== 'allow' && (
        <Field label={tr('How many people must approve')} hint={tr('They must be different people. One rejection is enough to refuse the change.')}>
          <select className="input w-28" value={rule.approvals || 1} disabled={disabled} onChange={(e) => set({ approvals: Number(e.target.value) > 1 ? Number(e.target.value) : undefined })}>
            {[...new Set([1, 2, 3, 4, 5, rule.approvals || 1])].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Field>
      )}
      <Field label={tr('Reason, shown to who reviews (optional)')}>
        <input className="input" value={rule.reason || ''} disabled={disabled} onChange={(e) => set({ reason: e.target.value })} />
      </Field>
      {gap && <p role="alert" className="text-body text-warn">{tr(GAPS[gap])}</p>}
    </li>
  );
}

function Condition({ id, label, fallback, names, value, disabled, onChange }) {
  const known = CONDITION_TYPES[id];
  const name = useId();
  if (typeOf(id) === 'many') {
    const chosen = asList(value);
    return (
      <fieldset disabled={disabled}>
        <legend className="mb-1 text-note font-medium text-slate-400">{label}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {Object.entries(known.values).map(([v, text]) => <Check key={v} label={tr(text)} checked={chosen.includes(v)} onChange={(on) => onChange(on ? [...chosen, v] : chosen.filter((x) => x !== v))} />)}
        </div>
      </fieldset>
    );
  }
  if (typeOf(id) === 'flag') {
    return (
      <fieldset disabled={disabled}>
        <legend className="mb-1 text-note font-medium text-slate-400">{label}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {[[true, known.yes], [false, known.no]].map(([v, text]) => (
            <label key={String(v)} className="flex items-center gap-2 text-body text-slate-300">
              <input type="radio" name={name} className="accent-pick" checked={value === v} onChange={() => onChange(v)} /> {tr(text)}
            </label>
          ))}
        </div>
      </fieldset>
    );
  }
  if (typeOf(id) === 'number') {
    return <Field label={label}><input type="number" min="1" className="input w-32" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} /></Field>;
  }
  return <Words label={label} hint={known ? tr(known.hint) : fallback} names={names} value={asList(value)} disabled={disabled} onChange={onChange} />;
}

/** Keeps the text as it is typed: rebuilding it from the list would eat the comma just written. */
function Words({ label, hint, names = [], value, disabled, onChange }) {
  const [text, setText] = useState(() => value.join(', '));
  const left = names.filter((n) => !value.includes(n));
  const add = (name) => { setText([...value, name].join(', ')); onChange([...value, name]); };
  return (
    <>
    <Field label={label} hint={hint}>
      <input className="input font-mono" value={text} disabled={disabled} spellCheck={false} onChange={(e) => { setText(e.target.value); onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean)); }} />
    </Field>
    {!disabled && left.length > 0 && (
      <div role="group" aria-label={tr('Names to add to: {field}', { field: label })} className="mt-1.5 flex flex-wrap gap-2">
        {left.map((n) => <button key={n} type="button" className="rounded border border-ink-700 px-2 py-0.5 font-mono text-note text-slate-400 hover:text-slate-200" onClick={() => add(n)}>+ {n}</button>)}
      </div>
    )}
    </>
  );
}

import { useEffect, useId, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Empty, Spinner, ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { useAction } from './hooks.js';
import { Check, Field, Note, Panel, SaveButton, State } from './parts.jsx';
import { CONDITION_TYPES, READY_RULES, asList, emptyValue, gapOf, newRule, toDocument, toDraft, typeOf } from './policyDraft.js';

const OUTCOMES = {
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

/**
 * Which changes wait for a person, on top of what ISL already decides. A rule can only add a stop.
 *
 * The draft is tried on the real past changes while it is written, and it cannot be saved before the answer:
 * a rule whose effect nobody has seen either does nothing or stops everything.
 */
export default function ApprovalPolicy({ toast, canWrite = true }) {
  const res = useResource('governance-policy', () => api.policy());
  return (
    <Panel
      title={tr('Approval rules')}
      subtitle={tr('Choose which changes must wait for a person. A rule can only add a stop: it never lets through something ISL would hold.')}
      state={res.data?.policy && <State ok={res.data.policy.enabled}>{res.data.policy.enabled ? tr('in use') : tr('not in use')}</State>}
    >
      <Resource {...res} isEmpty={(d) => !d?.policy}>
        {(d) => <Editor key={d.policy.version} data={d} toast={toast} canWrite={canWrite} onSaved={res.refetch} />}
      </Resource>
    </Panel>
  );
}

function Editor({ data, toast, canWrite, onSaved }) {
  const { policy, outcomes, conditions, known } = data;
  const [draft, setDraft] = useState(() => toDraft(policy));
  const [busy, act] = useAction(toast);
  const body = toDocument(draft);
  const text = JSON.stringify(body);
  const dirty = text !== JSON.stringify(toDocument(toDraft(policy)));
  const complete = draft.rules.every((r) => !gapOf(r.rule, draft.rules));
  const trial = useTrial(text, complete && draft.rules.length > 0);
  const tried = !draft.rules.length || (trial.answer?.ok && !trial.stale);

  const setRule = (key, rule) => setDraft({ ...draft, rules: draft.rules.map((r) => (r.key === key ? { key, rule } : r)) });
  const save = async () => { if (await act(() => api.setPolicy(body), tr('Rules saved'))) onSaved(); };

  return (
    <>
      <Check label={tr('Use these rules')} hint={tr('While this is off the rules are kept, but no change is held by them.')} checked={draft.enabled} disabled={!canWrite} onChange={(enabled) => setDraft({ ...draft, enabled })} />

      {!draft.rules.length && <Empty icon="scale" title={tr('No rules yet')} hint={tr('Without rules ISL decides by itself: it holds risky, large or sensitive changes, and those of agents that have not earned trust.')} />}
      <ul className="space-y-3">
        {draft.rules.map((r) => (
          <Rule
            key={r.key}
            rule={r.rule}
            gap={gapOf(r.rule, draft.rules)}
            outcomes={outcomes}
            conditions={conditions}
            known={known}
            disabled={!canWrite}
            onChange={(rule) => setRule(r.key, rule)}
            onRemove={() => setDraft({ ...draft, rules: draft.rules.filter((x) => x.key !== r.key) })}
          />
        ))}
      </ul>
      {canWrite && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-ghost" onClick={() => setDraft({ ...draft, rules: [...draft.rules, newRule(draft.rules)] })}><Icon name="plus" /> {tr('Add a rule')}</button>
          <select className="input sm:w-72" aria-label={tr('Add a ready-made rule')} value="" onChange={(e) => setDraft({ ...draft, rules: [...draft.rules, newRule(draft.rules, READY_RULES.find((r) => r.id === e.target.value))] })}>
            <option value="" disabled>{tr('Add a ready-made rule')}</option>
            {READY_RULES.map((r) => <option key={r.id} value={r.id}>{tr(r.label)}</option>)}
          </select>
        </div>
      )}

      {draft.rules.length > 0 && complete && <Trial trial={trial} rules={body.rules} />}

      <div className="flex flex-wrap items-center gap-3">
        {canWrite && <SaveButton busy={busy} dirty={dirty} disabled={!complete || !tried} onClick={save} />}
        {canWrite && dirty && <button type="button" className="btn-ghost" onClick={() => setDraft(toDraft(policy))}>{tr('Undo the edits')}</button>}
        {policy.updatedAt && <span className="text-[11px] text-slate-500">{tr('Version {n}, saved by {who}, {when}', { n: policy.version, who: policy.updatedBy || '—', when: ago(policy.updatedAt) })}</span>}
      </div>
    </>
  );
}

/** Tries the draft on the past changes, a moment after the last edit. */
function useTrial(text, enabled) {
  const [state, setState] = useState({});
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    let gone = false;
    const timer = setTimeout(() => {
      api.simulatePolicy(JSON.parse(text)).then(
        (answer) => { if (!gone) setState({ text, answer }); },
        (e) => { if (!gone) setState({ text, error: e.message }); },
      );
    }, 300);
    return () => { gone = true; clearTimeout(timer); };
  }, [text, enabled, again]);
  return { ...state, stale: state.text !== text, retry: () => { setState({}); setAgain((n) => n + 1); } };
}

function Trial({ trial, rules }) {
  const { answer: a, error, stale } = trial;
  if (stale) return <p role="status" className="flex items-center gap-2 text-[12px] text-slate-500"><Spinner /> {tr('Trying the rules on the past changes…')}</p>;
  if (error) {
    return (
      <Note tone="bad" role="alert">
        <p>{tr('The rules could not be tried, so they cannot be saved.')} {error}</p>
        <button type="button" className="btn-ghost" onClick={trial.retry}>{tr('Retry')}</button>
      </Note>
    );
  }
  if (!a.ok) return <Note tone="bad" role="alert"><p>{tr('The server does not accept these rules:')}</p><ul className="list-disc pl-4">{(a.errors || []).map((e) => <li key={e}>{e}</li>)}</ul></Note>;

  // A change from before ISL kept the names of the files cannot match a rule about files, whatever the rule says.
  const onFiles = a.withoutFiles > 0 ? rules.filter((r) => r.when?.paths).map((r) => r.id) : [];
  const silent = (a.neverMatched || []).filter((id) => !onFiles.includes(id));
  const held = (a.rows || []).filter((r) => r.changed);
  return (
    <Note tone={a.wouldChange ? 'warn' : 'info'} role="status">
      <p className="font-medium">
        {!a.evaluated ? tr('There are no past changes to try the rules on yet.')
          : !a.wouldChange ? tr('No change that went through by itself would have been held by these rules.')
            : a.wouldChange === 1 ? tr('1 change that went through by itself would have waited for a person.')
              : tr('{n} changes that went through by themselves would have waited for a person.', { n: a.wouldChange })}
      </p>
      {a.evaluated > 0 && <p>{a.evaluated === 1 ? tr('Tried on 1 real change.') : tr('Tried on the last {n} real changes.', { n: a.evaluated })}</p>}
      {onFiles.length > 0 && <p>{tr('For {n} of them ISL did not keep the names of the changed files, so a rule about files could not be tried on those.', { n: a.withoutFiles })}</p>}
      {a.evaluated > 0 && silent.length > 0 && <p>{tr('These rules matched nothing, check their conditions: {names}.', { names: silent.join(', ') })}</p>}
      {held.length > 0 && (
        <details>
          <summary className="cursor-pointer">{tr('Which ones')}</summary>
          <ul className="mt-1 space-y-0.5">{held.slice(0, 20).map((r) => <li key={r.id} className="break-words">{r.title} <span className="text-slate-500">({r.matched.join(', ')})</span></li>)}</ul>
        </details>
      )}
    </Note>
  );
}

function Rule({ rule, gap, outcomes, conditions, known, disabled, onChange, onRemove }) {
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
        {!disabled && <button type="button" className="btn-ghost" onClick={onRemove} aria-label={tr('Remove the rule {name}', { name: rule.id })}><Icon name="trash" /></button>}
      </div>
      <p className="text-[11px] leading-relaxed text-slate-500">{outcome ? tr(outcome[1]) : outcomes[rule.then]}</p>

      <div className="space-y-2">
        <div className="text-[11px] font-medium text-slate-400">{used.length > 1 ? tr('When all of these are true') : tr('When')}</div>
        {used.map((c) => (
          <div key={c} className="flex items-start gap-2">
            <div className="min-w-0 flex-1"><Condition id={c} label={labelOf(c)} fallback={conditions[c]} names={known?.[c]} value={when[c]} disabled={disabled} onChange={(v) => setCondition(c, v)} /></div>
            {!disabled && <button type="button" className="btn-ghost mt-5" onClick={() => removeCondition(c)} aria-label={tr('Remove the condition {name}', { name: labelOf(c) })}><Icon name="x" /></button>}
          </div>
        ))}
        {!used.length && <Check label={tr('Every change, with no conditions')} checked={rule.matchAll} disabled={disabled} onChange={(on) => set({ matchAll: on || undefined })} />}
        {!disabled && !rule.matchAll && free.length > 0 && (
          <select className="input sm:w-64" aria-label={tr('Add a condition')} value="" onChange={(e) => setCondition(e.target.value, emptyValue(e.target.value))}>
            <option value="" disabled>{tr('Add a condition')}</option>
            {free.map((c) => <option key={c} value={c}>{labelOf(c)}</option>)}
          </select>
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
      {gap && <p role="alert" className="text-[12px] text-amber-300">{tr(GAPS[gap])}</p>}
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
        <legend className="mb-1 text-[11px] font-medium text-slate-400">{label}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {Object.entries(known.values).map(([v, text]) => <Check key={v} label={tr(text)} checked={chosen.includes(v)} onChange={(on) => onChange(on ? [...chosen, v] : chosen.filter((x) => x !== v))} />)}
        </div>
      </fieldset>
    );
  }
  if (typeOf(id) === 'flag') {
    return (
      <fieldset disabled={disabled}>
        <legend className="mb-1 text-[11px] font-medium text-slate-400">{label}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {[[true, known.yes], [false, known.no]].map(([v, text]) => (
            <label key={String(v)} className="flex items-center gap-2 text-[12px] text-slate-300">
              <input type="radio" name={name} className="accent-brand" checked={value === v} onChange={() => onChange(v)} /> {tr(text)}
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
      <div role="group" aria-label={tr('Names to add to: {field}', { field: label })} className="mt-1.5 flex flex-wrap gap-1.5">
        {left.map((n) => <button key={n} type="button" className="rounded-md border border-ink-700 px-2 py-0.5 font-mono text-[11px] text-slate-400 hover:text-slate-200" onClick={() => add(n)}>+ {n}</button>)}
      </div>
    )}
    </>
  );
}

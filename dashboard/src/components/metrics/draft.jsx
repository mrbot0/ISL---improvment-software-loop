import { useEffect, useId, useState } from 'react';
import { t as tr } from '../../i18n.js';
import { useToast } from '../Toast.jsx';

const same = (a, b) => String(a ?? '') === String(b ?? '');

/**
 * What a person is changing, kept apart from what is saved.
 *
 * Only the touched fields are remembered, so everything else keeps following the server while a form is
 * open, and saving sends the touched fields alone. A form that sent all of its fields put back the old
 * value of whatever somebody else, or another form on the same page, had changed in the meantime.
 */
export function useDraft(saved) {
  const [edits, setEdits] = useState({});
  const changed = Object.fromEntries(Object.entries(edits).filter(([k, v]) => !same(v, saved?.[k])));
  return {
    value: (k) => (k in edits ? edits[k] : saved?.[k]),
    set: (k, v) => setEdits((e) => ({ ...e, [k]: v })),
    changed,
    dirty: Object.keys(changed).length > 0,
    reset: () => setEdits({}),
    /** Forget what was just saved, but not what was typed while it was being saved. */
    settle: (sent) => setEdits((e) => Object.fromEntries(Object.entries(e).filter(([k, v]) => !(k in sent && same(v, sent[k]))))),
  };
}

/** Numbers travel as numbers: an input only ever holds text. */
export const numbers = (changed) => Object.fromEntries(Object.entries(changed).map(([k, v]) => [k, Number(v)]));

/** A form over a draft: saves the changed fields, says when something is not saved yet, can undo it. */
export function DraftForm({ draft, onSave, onDirty, saved: savedText, extra, children }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  useEffect(() => { onDirty?.(draft.dirty); }, [draft.dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault();
    if (!draft.dirty) return;
    const sent = draft.changed;
    setBusy(true);
    try {
      await onSave(sent);
      draft.settle(sent);
      toast(savedText || tr('Saved'), { type: 'success' });
    } catch (err) {
      toast(err.message, { type: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {children}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-primary" disabled={!draft.dirty || busy}>{tr('Save')}</button>
        {draft.dirty && <button type="button" className="btn-ghost" disabled={busy} onClick={draft.reset}>{tr('Discard')}</button>}
        <span role="status" className="text-[12px] text-amber-300">{draft.dirty ? tr('Changes not saved yet') : ''}</span>
        {extra && <><div className="flex-1" />{extra}</>}
      </div>
    </form>
  );
}

/** A named control with one sentence that says what it changes. `children` receives the ids to use. */
export function Field({ label, hint, children }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-[12px] font-medium text-slate-300">{label}</label>
      {children({ id, 'aria-describedby': hint ? `${id}-hint` : undefined })}
      {hint && <p id={`${id}-hint`} className="mt-1 text-[11px] leading-relaxed text-slate-500">{hint}</p>}
    </div>
  );
}

export function NumberField({ draft, name, label, hint, min, max }) {
  return (
    <Field label={label} hint={hint}>
      {(ids) => <input {...ids} type="number" inputMode="numeric" required step="1" min={min} max={max} className="input" value={draft.value(name) ?? ''} onChange={(e) => draft.set(name, e.target.value)} />}
    </Field>
  );
}

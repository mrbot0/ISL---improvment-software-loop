import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';

const SOURCE = { pinned: 'pinned by you', phase: 'from Settings', routing: 'by size of the task', fallback: 'nothing else was available' };

export const sameModel = (a, b) => {
  const norm = (id) => String(id || '').trim().toLowerCase().replace(/:latest$/, '');
  return norm(a) === norm(b);
};

/** How the changes of an agent went with the model it has now, or null when none has been decided. */
export const resultNow = (row) => {
  const r = row.record.find((x) => sameModel(x.model, row.model));
  return r?.decided ? tr('{n} of {m} landed', { n: r.landed, m: r.decided }) : null;
};

export const decidedBy = (row) => (row.source === 'manager' ? row.manager : tr(SOURCE[row.source] || row.source));

/** Why this model. The two reasons that never vary are ours to say; the others come with the decision. */
export const whyModel = (row) => {
  if (row.source === 'pinned') return tr('You chose it yourself.');
  if (row.source === 'phase') return tr('It is the model set in Settings.');
  return row.reason;
};

/** Give an agent a fixed model, or give the choice back to its manager (null). */
export async function pin(agent, model) {
  await api.pinModel(agent, model);
  invalidateResource('model-assignments');
}

/** Which model an agent works with: one chosen by hand, or whatever its manager picks. */
export default function ModelPicker({ row, models, name, disabled, onPick, className = '' }) {
  return (
    <>
      <select
        className={`input py-1 font-mono text-[11px] ${className}`}
        aria-label={`${tr('Model')}: ${name}`}
        value={row.pinned || ''}
        disabled={disabled}
        onChange={(e) => onPick(e.target.value || null)}
      >
        <option value="">{row.pinned ? tr('Let the manager choose') : row.model}</option>
        {models.map((m) => (
          <option key={m.id} value={m.id} disabled={!m.usable && row.pinned !== m.id}>{m.remote ? `${m.id} (${tr('runs elsewhere')})` : m.id}</option>
        ))}
        {row.pinned && !models.some((m) => m.id === row.pinned) && <option value={row.pinned}>{row.pinned}</option>}
      </select>
      {row.pinUnavailable && <p className="mt-1 text-[11px] text-amber-300">{tr('{pinned} is not installed any more: using {model}', { pinned: row.pinned, model: row.model })}</p>}
    </>
  );
}

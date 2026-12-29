import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const SOURCE = { pinned: 'chosen by you', allowed: 'among the ones you chose', phase: 'from Settings', installed: 'the strongest installed', routing: 'by size of the task', fallback: 'nothing else was available' };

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
  return say(row.reason);
};

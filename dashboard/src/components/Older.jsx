import { Spinner } from './ui.jsx';
import { t as tr } from '../i18n.js';

/**
 * The first pages of a list that comes newest first, each asked from where the one before ended.
 * `load(limit, before)` answers with rows that have an `id`.
 */
export async function pagesOf(load, pages, limit) {
  const rows = [];
  for (let i = 0; i < pages; i++) {
    const page = (await load(limit, rows.at(-1)?.id)) || [];
    rows.push(...page);
    if (page.length < limit) return { rows, end: true };
  }
  return { rows, end: false };
}

/** Two lists of the same things as one, by id: the first one has the last word. */
export function joined(fresh, kept) {
  const have = new Set(fresh.map((r) => r.id));
  return [...fresh, ...kept.filter((r) => !have.has(r.id))].sort((a, b) => b.id - a.id);
}

/** Goes further back. Nothing is shown when the list ends here. */
export default function Older({ end = false, loading = false, onMore, label, className = '' }) {
  if (end) return null;
  return (
    <div className={`flex justify-center p-2 ${className}`}>
      <button type="button" className="btn-ghost" onClick={onMore} disabled={loading}>{loading && <Spinner />} {label || tr('Show the older ones')}</button>
    </div>
  );
}

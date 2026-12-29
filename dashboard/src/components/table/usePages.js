import { useRef, useState } from 'react';
import { filterNow } from '../../filters.js';
import { useResource } from '../../hooks.js';
import { joined } from '../Older.jsx';
import { useToast } from '../Toast.jsx';
import { moments, readFilters } from './shape.js';

const PAGE = 100;
export const MOST = 10_000; // rows in a file: over this it is a job for a backup, not for a page

/** The filters as the server reads them: a day depends on where one is, so it leaves from here as two moments. */
const asked = (wanted, dates) => JSON.stringify(Object.fromEntries(Object.entries(wanted).map(([k, v]) => [k, dates.includes(k) ? moments(v).map((m) => m ?? '').join('..') : v])));
const rowsOf = (page) => page?.rows ?? page?.entries ?? [];

/**
 * A long list that stays on the server and arrives a page at a time, newest first: `{ rows, total, next }`.
 *
 * `load(query)` asks for a page. `id` is the one of the table: its filters are in the address, and the first request
 * already has them. What comes back goes into `<Resource>` and its `more` into `<Table>`.
 */
export function usePages(id, load, { interval, dates = ['when'] } = {}) {
  const toast = useToast();
  const [query, setQuery] = useState(() => asked(readFilters(filterNow(id)), dates));
  const page = (more) => load({ ...JSON.parse(query), limit: PAGE, ...more });
  const first = useResource(`pages:${id}:${query}`, page, { interval, keep: true });
  const [kept, setKept] = useState({ query, rows: [], next: null }); // everything that has arrived, once somebody goes further back
  const [busy, setBusy] = useState(false);
  const now = useRef(query);
  now.current = query;

  // The first page is asked again now and then. If it no longer touches the others, what is between them is not known.
  const fresh = rowsOf(first.data);
  const further = kept.query === query && kept.rows.some((r) => fresh.some((f) => f.id === r.id));
  const rows = further ? joined(fresh, kept.rows) : fresh;
  const next = further ? kept.next : first.data?.next;

  const older = async () => {
    setBusy(true);
    try {
      const got = await page({ before: next });
      if (now.current === query) setKept({ query, rows: joined(rows, rowsOf(got)), next: got.next });
    } catch (e) { toast?.(e.message, { type: 'error' }); } finally { setBusy(false); }
  };
  const everything = async () => {
    const all = [];
    let before;
    do {
      const got = await page({ limit: 1000, before });
      all.push(...rowsOf(got));
      before = got.next;
    } while (before && all.length < MOST);
    return all;
  };
  return { ...first, rows, more: { total: first.data?.total ?? rows.length, busy: busy || first.loading, load: next ? older : null, ask: (wanted) => setQuery(asked(wanted, dates)), everything } };
}

import { useToast } from '../Toast.jsx';
import { say } from '../../serverText.js';
import { t as tr } from '../../i18n.js';

/**
 * Does the same thing for each of the rows one has ticked, one after the other: what the server refuses for one does
 * not stop the others, and at the end the page says how many went and who did not.
 * @returns {(rows: object[], fn: (row: object) => Promise<any>, words: { done: string, name: (row: object) => string }) => Promise<boolean>} true when nothing was refused
 */
export function useTogether(told) {
  const own = useToast();
  const toast = told ?? own;
  return async (rows, fn, { done, name }) => {
    const refused = [];
    for (const row of rows) {
      try { await fn(row); } catch (e) { refused.push(`${name(row)}: ${say(e.message)}`); }
    }
    if (!refused.length) toast?.(done, { type: 'success' });
    else toast?.(refused.slice(0, 5).join('\n'), { type: 'error', title: refused.length === rows.length ? tr('Nothing was changed') : tr('{n} of {m} did not go through', { n: refused.length, m: rows.length }) });
    return !refused.length;
  };
}

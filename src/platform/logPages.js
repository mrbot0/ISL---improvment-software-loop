/**
 * One page of a list that only grows: what was done, what left this machine. Newest first.
 *
 * A page starts below the last row of the one before, not after a number of rows: while somebody reads, new rows
 * arrive on top, and by number the second page would begin with rows already seen.
 */
const LONGEST = 120;

/** What a request may ask of a column. What cannot be understood is left out: a filter is typed a letter at a time. */
const TESTS = {
  // Every word, in any order. The three signs that LIKE reads in its own way are looked for as they are.
  text: (column, value) => {
    const words = value.slice(0, LONGEST).split(/\s+/).filter(Boolean).slice(0, 8);
    return words.length ? [words.map(() => `${column} LIKE ? ESCAPE '\\'`).join(' AND '), words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`)] : null;
  },
  choice: (column, value) => {
    const any = value.slice(0, 600).split('|').filter(Boolean).slice(0, 20);
    return any.length ? [`${column} IN (${any.map(() => '?').join(',')})`, any] : null;
  },
  /** Two moments, in milliseconds: which day it is depends on where one is, so the page works them out. */
  time: (column, value) => {
    const [from, to] = value.split('..').map((v) => (v ? Number(v) : NaN));
    const parts = [[from, '>='], [to, '<']].filter(([v]) => Number.isFinite(v));
    return parts.length ? [parts.map(([, sign]) => `${column} ${sign} ?`).join(' AND '), parts.map(([v]) => v)] : null;
  },
};

/**
 * @param {{ db: object, table: string, select?: string, filters: Record<string, [column: string, kind: 'text'|'choice'|'time']>, query?: object, before?: number, limit?: number }} asked
 *   `table`, `select` and the columns are written by who calls, never by a request.
 * @returns {{ rows: object[], total: number, next: number|null }} `total` counts all the rows that pass the filters; `next` is where the following page starts
 */
export function logPage({ db, table, select = '*', filters, query = {}, before, limit = 100 }) {
  const tests = Object.entries(filters).map(([name, [column, kind]]) => (typeof query[name] === 'string' ? TESTS[kind](column, query[name]) : null)).filter(Boolean);
  const where = (more) => { const all = [...tests.map(([sql]) => sql), ...more]; return all.length ? `WHERE ${all.join(' AND ')}` : ''; };
  const values = tests.flatMap(([, v]) => v);
  const rows = db.prepare(`SELECT ${select} FROM ${table} ${where(before ? ['id < ?'] : [])} ORDER BY id DESC LIMIT ?`).all(...values, ...(before ? [before] : []), limit + 1);
  const { total } = db.prepare(`SELECT COUNT(*) AS total FROM ${table} ${where([])}`).get(...values);
  const next = rows.length > limit ? rows[limit - 1].id : null;
  return { rows: rows.slice(0, limit), total, next };
}

/** What a table does with its rows before drawing them: filters, order, groups, totals. No page in here, only data. */

/** What a cell is worth: for the order, the filters and the files. `render` is only what it looks like. */
export const worth = (col, row) => (col.value ? col.value(row) : row[col.key]);
/** The same for a filter kept in an address: the word on the page changes with the language, this does not. */
const known = (col, row) => (col.raw ? col.raw(row) : worth(col, row));
const empty = (v) => v == null || v === '';
const plain = (s) => String(s).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** How a column is filtered, when it does not say: numbers by size, few repeated words by choice, the rest by text. */
export function kindOf(col, rows) {
  if (col.filter !== undefined) return col.filter;
  const some = rows.slice(0, 300).map((r) => known(col, r)).filter((v) => !empty(v));
  if (!some.length) return false;
  if (some.every((v) => v instanceof Date)) return 'date';
  if (some.every((v) => typeof v === 'number')) return 'number';
  if (some.some((v) => typeof v === 'object')) return false;
  const different = new Set(some).size;
  return different > 1 && different <= 12 && different <= some.length / 2 ? 'choice' : 'text';
}

/** What one can choose from, with how many rows have it. */
export function choicesOf(col, rows) {
  const found = new Map();
  for (const r of rows) {
    const id = known(col, r);
    if (empty(id)) continue;
    const had = found.get(String(id));
    if (had) had.n += 1; else found.set(String(id), { id: String(id), label: String(worth(col, r)), n: 1 });
  }
  return [...found.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Midnight here of a day written as 2026-12-29, or of the one after: an hour is missing or doubled twice a year. */
const midnight = (day, after = 0) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d + after).getTime(); };
/** "2026-12-01..2026-12-29" as two moments: the last day is whole, and an end that is not there is no limit. */
export const moments = (text) => { const [from, to] = text.split('..'); return [from ? midnight(from) : null, to ? midnight(to, 1) : null]; };

/** "10", ">10", "<=5", "10-20" → a test on a number, or nothing when it cannot be understood. */
export function numberTest(text) {
  const t = text.replace(/\s/g, '').replace(/,/g, '.');
  const range = /^(-?\d+(?:\.\d+)?)(?:-|\.\.|–)(-?\d+(?:\.\d+)?)$/.exec(t);
  if (range) { const [a, b] = [Number(range[1]), Number(range[2])].sort((x, y) => x - y); return (v) => v >= a && v <= b; }
  const one = /^(>=|<=|>|<|=)?(-?\d+(?:\.\d+)?)$/.exec(t);
  if (!one) return null;
  const n = Number(one[2]);
  return { '>': (v) => v > n, '<': (v) => v < n, '>=': (v) => v >= n, '<=': (v) => v <= n, '=': (v) => v === n }[one[1] || '='];
}

function testOf(col, kind, wanted) {
  if (kind === 'choice') { const any = new Set(wanted.split('|')); return (r) => any.has(String(known(col, r) ?? '')); }
  if (kind === 'number') { const test = numberTest(wanted); return test && ((r) => { const v = worth(col, r); return !empty(v) && test(Number(v)); }); }
  if (kind === 'date') {
    const [a, b] = moments(wanted);
    return (r) => { const v = worth(col, r); const t = v instanceof Date ? v.getTime() : Number(v); return !empty(v) && t >= (a ?? -Infinity) && t < (b ?? Infinity); };
  }
  return finds(wanted, (r) => worth(col, r));
}
/** Every word, in any order: "error login" finds "Login: 3 errors". */
function finds(wanted, read) {
  const parts = plain(wanted).split(/\s+/).filter(Boolean);
  return (r) => { const v = plain(read(r) ?? ''); return parts.every((w) => v.includes(w)); };
}
/** The filter that looks at the whole row. */
export const ANY = 'any';

/** The rows that pass every filter. One that cannot be understood hides nothing: half a number is somebody still typing. */
export function filtered(rows, columns, wanted, kinds) {
  const tests = columns.filter((c) => wanted[c.key]).map((c) => testOf(c, kinds[c.key], wanted[c.key])).filter(Boolean);
  if (wanted[ANY]) tests.push(finds(wanted[ANY], (r) => columns.map((c) => { const v = worth(c, r); return v == null || typeof v === 'object' ? '' : v; }).join(' ')));
  return tests.length ? rows.filter((r) => tests.every((t) => t(r))) : rows;
}

/** In order. What has no value goes last whichever way one is looking: it is not the smallest, it is not there. */
export function sorted(rows, columns, sort) {
  const col = sort && columns.find((c) => c.key === sort.key);
  if (!col) return rows;
  const get = col.sortValue || ((r) => worth(col, r));
  const way = sort.dir === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = get(a), y = get(b);
    if (empty(x) || empty(y)) return empty(x) - empty(y);
    const numbers = [x, y].every((v) => typeof v === 'number' || v instanceof Date);
    return way * (numbers ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }));
  });
}

/** What is under a column: a sum, an average, or what the column works out by itself. */
export function totalOf(col, rows) {
  if (typeof col.total === 'function') return col.total(rows);
  const all = rows.map((r) => worth(col, r)).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (!all.length) return null;
  const sum = all.reduce((n, v) => n + v, 0);
  return col.total === 'mean' ? sum / all.length : sum;
}

/** The rows in groups, in the order of the names. Those without a value are one group, the last. */
export function grouped(rows, col) {
  const found = new Map();
  for (const r of rows) {
    const id = empty(known(col, r)) ? '' : String(known(col, r));
    if (!found.has(id)) found.set(id, { id, label: id ? String(worth(col, r)) : '', rows: [] });
    found.get(id).rows.push(r);
  }
  return [...found.values()].sort((a, b) => !a.id - !b.id || a.label.localeCompare(b.label, undefined, { numeric: true }));
}

/** The columns as the person arranged them: hidden ones out, the ones that stay in sight first, new ones at the end. */
export function arranged(columns, { order = [], hidden = [], pinned = [] } = {}) {
  const at = (c) => { const i = order.indexOf(c.key); return i < 0 ? order.length + columns.indexOf(c) : i; };
  const kept = columns.filter((c) => c.fixed || !hidden.includes(c.key)).sort((a, b) => at(a) - at(b));
  return [...kept.filter((c) => pinned.includes(c.key)), ...kept.filter((c) => !pinned.includes(c.key))];
}

/* Filters as they are in the address: `status:done|open~cost:>10`. The two signs are written as codes inside a value. */
const code = (s) => s.replace(/[%~:]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
const uncode = (s) => s.replace(/%(25|7e|3a)/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
export const writeFilters = (wanted) => Object.entries(wanted).filter(([, v]) => v).map(([k, v]) => `${code(k)}:${code(v)}`).join('~');
export const readFilters = (text) => Object.fromEntries(String(text || '').split('~').map((p) => p.split(':')).filter(([k, v]) => k && v).map(([k, v]) => [uncode(k), uncode(v)]));

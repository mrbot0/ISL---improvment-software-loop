import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Icon from '../Icon.jsx';
import Menu, { MenuItem, MenuLine, MenuTitle } from '../Menu.jsx';
import { fileName, saveFile, toCsv } from '../saving.js';
import { Empty, Spinner } from '../ui.jsx';
import { Ticked, useTicks } from './Ticked.jsx';
import { toXlsx, XLSX } from '../xlsx.js';
import { useFilter } from '../../filters.js';
import { getLocale, t as tr } from '../../i18n.js';
import { usePref } from '../../prefs.js';
import Filter, { Find } from './Filter.jsx';
import { MOST } from './usePages.js';
import { ANY, arranged, filtered, grouped, kindOf, readFilters, sorted, totalOf, worth, writeFilters } from './shape.js';
import { dayAndHour } from '../../dates.js';

const FEW = 3; // rows one reads at a glance: nothing to look for
const NARROWEST = 64;
const USUAL = 120;
const NONE = {};

/**
 * THE TABLE. One for every page: what one learns on one list works on all the others.
 *
 * A real `<table>`, so a screen reader says which column a cell is in, and on a phone each row becomes a card with
 * the name of the column beside each value (`.table-cards` in index.css).
 *
 * The filters are in the address, so a list can be sent as it is. The order, the columns and their widths belong to
 * the person, and follow them on every computer.
 *
 * A column: `key`, `label`, and if needed
 *   - `value(row)`  what it is worth, for the order, the filters and the files. Left out, it is `row[key]`
 *   - `raw(row)`    the same as it is written in the address, when `value` is a word that changes with the language
 *   - `render(row)` what it looks like
 *   - `num`         a number: on the right
 *   - `main`        the name of the row
 *   - `filter`      'text', 'choice', 'number', 'date' or false. Left out, the rows say it
 *   - `total`       'sum', 'mean' or a function of the rows
 *   - `format(n)`   how a total is written
 *   - `fixed`       it cannot be hidden, `off` it is hidden until somebody asks for it, `sortable: false`
 *
 * `step` is how many rows are drawn at a time: a long list grows when one asks.
 * `keep={false}` is for columns that will not come back, as those of a query: nothing goes in the address or in the preferences.
 * `actions` are done on the rows one has ticked: `{ label, icon, run(rows), when(row), danger }`.
 * `more` is for a list that comes in parts from the server, as usePages.js gives it. The server filters it, and it keeps
 * its own order: from here one only sees the part that has arrived.
 */
export default function Table({ id, name, rows = [], columns: all, rowKey = (r, i) => r.id ?? i, onOpen, actions, more, empty, label, maxHeight, step = 100, plain = false, keep = true, className = '', rowClass }) {
  const columns = useMemo(() => all.filter(Boolean), [all]);
  const everywhere = usePref('tables', NONE), here = useState(NONE);
  const [kept, setKept] = keep ? everywhere : here;
  const mine = kept[id] || NONE;
  const arrange = (change) => setKept((now) => ({ ...now, [id]: { ...now?.[id], ...change } }));
  const hidden = mine.hidden ?? columns.filter((c) => c.off).map((c) => c.key);
  const shownColumns = arranged(columns, { ...mine, hidden });
  const sort = more ? null : mine.sort || null;

  const inAddress = useFilter(id, '', 600), inHand = useState('');
  const [address, setAddress] = keep ? inAddress : inHand;
  const wanted = useMemo(() => (plain ? NONE : readFilters(address)), [address, plain]);
  const active = Object.keys(wanted).length;
  const [filtering, setFiltering] = useState(Object.keys(wanted).some((k) => k !== ANY));
  const kinds = useMemo(() => Object.fromEntries(columns.map((c) => [c.key, more ? c.filter ?? false : kindOf(c, rows)])), [columns, rows, more]);
  const filterable = !plain && Object.values(kinds).some(Boolean);
  const want = (key, value) => setAddress(writeFilters({ ...wanted, [key]: value }));
  const ask = useRef(more?.ask);
  ask.current = more?.ask;
  useEffect(() => { ask.current?.(readFilters(address)); }, [address]);

  const list = useMemo(() => sorted(more ? rows : filtered(rows, columns, wanted, kinds), columns, sort), [rows, columns, wanted, kinds, sort, more]);
  const by = !more && columns.find((c) => c.key === mine.group);
  const groups = useMemo(() => (by ? grouped(list, by) : [{ id: null, rows: list }]), [by, list]);
  const [closed, setClosed] = useState([]);

  const [limit, setLimit] = useState(step);
  useEffect(() => setLimit(step), [step, address, sort?.key, sort?.dir, mine.group]);
  let left = limit;

  /* ---- the ones ticked ---- */
  const places = useMemo(() => new Map(rows.map((r, i) => [r, i])), [rows]);
  const keyOf = (r) => String(rowKey(r, places.get(r)));
  const { has, tick, clear } = useTicks(keyOf);
  const chosen = actions ? list.filter(has) : [];

  /* ---- widths, and the columns that stay in sight ---- */
  const table = useRef(null);
  const [lefts, setLefts] = useState([]);
  const pinned = shownColumns.filter((c) => mine.pinned?.includes(c.key)).length;
  const box = actions ? 1 : 0;
  useLayoutEffect(() => {
    if (!pinned) { setLefts((l) => (l.length ? [] : l)); return; }
    const heads = [...table.current.querySelectorAll('thead tr:first-child > *')].slice(0, box + pinned);
    let x = 0;
    const next = heads.map((h) => { const here = x; x += h.offsetWidth; return here; });
    setLefts((l) => (l.join() === next.join() ? l : next));
  });
  const still = (i) => (pinned && i < box + pinned && lefts[i] !== undefined ? { position: 'sticky', left: lefts[i], zIndex: 1 } : undefined);
  const stillClass = (i) => (pinned && i < box + pinned ? 'bg-ink-900' : '');
  const measured = () => Object.fromEntries([...table.current.querySelectorAll('th[data-column]')].map((h) => [h.dataset.column, h.offsetWidth]));
  const widen = (key, width) => arrange({ widths: { ...(mine.widths || measured()), [key]: Math.max(NARROWEST, Math.round(width)) } });
  const [dragging, setDragging] = useState(null);
  const drag = (e, key) => {
    e.preventDefault();
    const from = e.clientX, was = e.currentTarget.closest('th').offsetWidth;
    const handle = e.currentTarget;
    handle.setPointerCapture?.(e.pointerId);
    const move = (m) => setDragging({ key, width: Math.max(NARROWEST, was + m.clientX - from) });
    const drop = (m) => { handle.removeEventListener('pointermove', move); setDragging(null); if (m.clientX !== from) widen(key, was + m.clientX - from); };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', drop, { once: true });
  };
  const widthOf = (key) => (dragging?.key === key ? dragging.width : mine.widths?.[key]);
  const place = (key, by1) => {
    const order = arranged(columns, { ...mine, hidden: [] }).map((c) => c.key);
    const at = order.indexOf(key), to = at + by1;
    if (to < 0 || to >= order.length) return;
    [order[at], order[to]] = [order[to], order[at]];
    arrange({ order });
  };

  const turn = (key) => arrange({ sort: sort?.key !== key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : null });

  if (!rows.length && !active && !more?.busy) return empty || <Empty icon="circle" title={tr('Nothing to show yet')} hint={tr('As soon as there is something, it shows up here by itself.')} />;

  const written = shownColumns.filter((c) => c.file !== false);
  const inFile = (some) => [written.map((c) => c.label), ...some.map((r) => written.map((c) => worth(c, r)))];
  const take = async (kind) => {
    const all = inFile(more ? await more.everything() : list);
    if (kind === 'xlsx') saveFile(fileName(name, kind), new Blob([toXlsx(name, all)], { type: XLSX }));
    else saveFile(fileName(name, kind), toCsv(all.map((r) => r.map((v) => (v instanceof Date ? v.toISOString() : v)))), 'text/csv;charset=utf-8');
  };
  const many = (n) => n.toLocaleString(getLocale());
  const count = more?.total ?? list.length;
  const arrangedByHand = Object.keys(mine).length > 0;
  const totals = columns.some((c) => c.total) && list.length > 1 && !more;
  const summary = (c, some) => { const n = totalOf(c, some); return n == null ? '' : c.format ? c.format(n) : typeof n === 'number' ? n.toLocaleString(getLocale(), { maximumFractionDigits: 1 }) : n; };
  const summed = (some, key, title) => shownColumns.map((c, i) => (
    <td key={c.key} data-label={c.total ? c.label : undefined} className={`${c.num ? 'num ' : ''}${stillClass(box + i)}`} style={still(box + i)}>
      {i === 0 && title}{c.total ? <> {summary(c, some)}</> : null}
    </td>
  ));

  /** Up and down go to the same thing in the next row: a button to press is what one looks for in a list. */
  const walk = (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || /^(SELECT|TEXTAREA)$/.test(e.target.tagName) || (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox')) return;
    const row = e.target.closest('tr'), inRow = (r) => [...r.querySelectorAll('a[href], button:not(:disabled), input:not(:disabled)')];
    const at = inRow(row).indexOf(e.target);
    let next = row;
    do next = step > 0 ? next.nextElementSibling : next.previousElementSibling; while (next && !inRow(next).length);
    if (!next) return;
    e.preventDefault();
    (inRow(next)[at] ?? inRow(next)[0]).focus();
  };

  const line = (r, i) => {
    const key = keyOf(r), on = has(r);
    return (
      <tr key={key} role="row" aria-selected={actions ? on : undefined} className={`${onOpen ? 'cursor-pointer' : ''} ${on ? 'bg-ink-800/60' : ''} ${rowClass?.(r) || ''}`}
        // A click anywhere on the row opens it, as a help for the mouse: the keyboard has the button in the first cell.
        onClick={onOpen ? (e) => { if (!e.target.closest('a, button, input, select, label') && !String(getSelection())) onOpen(r); } : undefined}>
        {actions && <td role="cell" className={`table-tick w-8 ${stillClass(0)}`} style={still(0)}><input type="checkbox" className="accent-pick" checked={on} onChange={(e) => tick([r], e.target.checked)} aria-label={tr('Select: {title}', { title: String(worth(columns.find((c) => c.main) || columns[0], r) ?? key) })} /></td>}
        {shownColumns.map((c, x) => {
          const shown = c.render ? c.render(r) : show(worth(c, r));
          const What = c.main ? 'th' : 'td';
          return (
            <What key={c.key} role={c.main ? 'rowheader' : 'cell'} scope={c.main ? 'row' : undefined} data-label={c.hideLabel ? undefined : c.label} className={`${c.num ? 'num ' : ''}${mine.widths ? 'break-words ' : ''}${stillClass(box + x)} ${c.className || ''}`} style={still(box + x)}>
              {c.main && onOpen ? <button type="button" className="text-left font-medium text-slate-200 hover:underline" onClick={() => onOpen(r)}>{shown}</button> : shown}
            </What>
          );
        })}
      </tr>
    );
  };

  return (
    <div className={`min-w-0 ${className}`}>
      {!plain && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-note text-slate-500">
          {chosen.length > 0 ? (
            <Ticked chosen={chosen} actions={actions} onClear={clear} />
          ) : (
            <span role="status">
              {active && !more ? tr('{n} of {m} shown', { n: many(list.length), m: many(rows.length) }) : count === 1 ? tr('1 row') : tr('{n} rows', { n: many(count) })}
            </span>
          )}
          {active > 0 && <button type="button" onClick={() => setAddress('')} className="inline-flex items-center gap-1 rounded text-slate-300 hover:text-white"><Icon name="x" /> {tr('Clear the filters')}</button>}
          <div className="flex-1" />
          {!more && (rows.length > FEW || wanted[ANY]) && <Find value={wanted[ANY] || ''} onChange={(v) => want(ANY, v)} name={tr('Find in: {name}', { name })} />}
          {filterable && (rows.length > FEW || active > 0 || more) && (
            <button type="button" className={`btn-ghost h-7 px-2 ${filtering ? 'bg-ink-800 text-white' : ''}`} aria-expanded={filtering} onClick={() => setFiltering((v) => !v)}>
              <Icon name="search" /> {tr('Filter')}{active > 0 && ` (${active})`}
            </button>
          )}
          <Menu trigger={<Icon name="sliders" />} label={tr('Columns and files: {name}', { name })} className="btn-ghost h-7 px-2" panelClass="w-72 max-h-[60vh] overflow-auto" align="right">
            {(close) => (
              <>
                <MenuTitle>{tr('Save as a file')}</MenuTitle>
                <MenuItem icon="download" label={tr('Excel file')} hint={more && count > MOST ? tr('the {n} most recent rows', { n: many(MOST) }) : undefined} onClick={() => { take('xlsx'); close(); }} />
                <MenuItem icon="download" label={tr('CSV file')} onClick={() => { take('csv'); close(); }} />
                {!more && columns.some((c) => kinds[c.key] === 'choice') && (
                  <>
                    <MenuLine />
                    <MenuTitle>{tr('In groups by')}</MenuTitle>
                    <div className="px-2 pb-1">
                      <select className="input py-1 text-body" aria-label={tr('In groups by')} value={by ? by.key : ''} onChange={(e) => arrange({ group: e.target.value || null })}>
                        <option value="">{tr('No groups')}</option>
                        {columns.filter((c) => kinds[c.key] === 'choice' || c.key === by?.key).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                      </select>
                    </div>
                  </>
                )}
                {!more && (
                  <div className="sm:hidden">
                    <MenuLine />
                    <MenuTitle>{tr('Order')}</MenuTitle>
                    <div className="px-2 pb-1">
                      <select className="input py-1 text-body" aria-label={tr('Order')} value={sort ? `${sort.key} ${sort.dir}` : ''} onChange={(e) => { const [key, dir] = e.target.value.split(' '); arrange({ sort: key ? { key, dir } : null }); }}>
                        <option value="">{tr('As it comes')}</option>
                        {columns.filter((c) => c.sortable !== false).flatMap((c) => ['asc', 'desc'].map((d) => <option key={c.key + d} value={`${c.key} ${d}`}>{c.label} {d === 'asc' ? '↑' : '↓'}</option>))}
                      </select>
                    </div>
                  </div>
                )}
                <MenuLine />
                <MenuTitle>{tr('Columns')}</MenuTitle>
                <ul>
                  {arranged(columns, { ...mine, hidden: [] }).map((c, i, those) => {
                    const pin = mine.pinned?.includes(c.key);
                    return (
                      <li key={c.key} className="flex items-center gap-1 rounded px-2 py-1 text-slate-300">
                        <label className="flex min-w-0 flex-1 items-center gap-2">
                          <input type="checkbox" className="accent-pick" disabled={c.fixed || c.main} checked={!hidden.includes(c.key)} onChange={(e) => arrange({ hidden: e.target.checked ? hidden.filter((k) => k !== c.key) : [...hidden, c.key] })} />
                          <span className="truncate">{c.label}</span>
                        </label>
                        <button type="button" className={`rounded p-1 hover:text-white ${pin ? 'text-white' : 'text-slate-500'}`} aria-pressed={!!pin} aria-label={tr('Keep in sight: {column}', { column: c.label })} title={tr('Keep in sight')} onClick={() => arrange({ pinned: pin ? mine.pinned.filter((k) => k !== c.key) : [...(mine.pinned || []), c.key] })}><Icon name="pin" /></button>
                        <button type="button" className="rounded p-1 text-slate-500 hover:text-white disabled:opacity-30" disabled={!i} aria-label={tr('Move before: {column}', { column: c.label })} onClick={() => place(c.key, -1)}><Icon name="up" /></button>
                        <button type="button" className="rounded p-1 text-slate-500 hover:text-white disabled:opacity-30" disabled={i === those.length - 1} aria-label={tr('Move after: {column}', { column: c.label })} onClick={() => place(c.key, 1)}><Icon name="down" /></button>
                      </li>
                    );
                  })}
                </ul>
                {arrangedByHand && <><MenuLine /><MenuItem icon="undo" label={tr('Put it back as it was')} onClick={() => { setKept((now) => { const { [id]: _, ...others } = now || {}; return others; }); close(); }} /></>}
              </>
            )}
          </Menu>
        </div>
      )}

      <div className="relative overflow-auto" style={maxHeight ? { maxHeight } : undefined} {...(maxHeight && { tabIndex: 0, role: 'region', 'aria-label': label || name })}>
        <table ref={table} role="table" aria-label={label || name} className={`table table-cards ${mine.widths ? 'sm:table-fixed' : ''}`} onKeyDown={walk}
          style={mine.widths ? { minWidth: shownColumns.reduce((n, c) => n + (widthOf(c.key) || USUAL), box * 32) } : undefined}>
          <thead role="rowgroup">
            <tr role="row">
              {actions && <th role="columnheader" scope="col" className={`w-8 ${stillClass(0)}`} style={still(0)}><input type="checkbox" className="accent-pick" aria-label={tr('Select all the rows shown')} checked={list.length > 0 && chosen.length === list.length} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < list.length; }} onChange={(e) => tick(list, e.target.checked)} /></th>}
              {shownColumns.map((c, i) => {
                const dir = sort?.key === c.key ? sort.dir : null;
                const orderly = !plain && !more && c.sortable !== false;
                return (
                  <th key={c.key} role="columnheader" scope="col" data-column={c.key} aria-label={c.label} aria-sort={orderly ? (dir ? `${dir}ending` : 'none') : undefined}
                    className={`group ${c.num ? 'num' : ''} ${stillClass(box + i)}`} style={{ ...still(box + i), ...(widthOf(c.key) && { width: widthOf(c.key) }) }}>
                    {orderly ? (
                      <button type="button" onClick={() => turn(c.key)} className={`inline-flex max-w-full items-center gap-1 rounded hover:text-slate-200 ${c.num ? 'flex-row-reverse' : ''} ${dir ? 'text-slate-200' : ''}`}>
                        <span className={widthOf(c.key) ? 'truncate' : c.num ? 'text-right' : 'text-left'}>{c.label}</span>
                        <span className={dir ? '' : 'invisible'}><Icon name={dir === 'desc' ? 'down' : 'up'} /></span>
                      </button>
                    ) : c.hideLabel ? <span className="sr-only">{c.label}</span> : c.label}
                    {!plain && (
                      <span role="separator" tabIndex={0} aria-orientation="vertical" aria-label={tr('Width of {column}', { column: c.label })} aria-valuenow={widthOf(c.key) || USUAL} aria-valuemin={NARROWEST}
                        onFocus={(e) => e.currentTarget.setAttribute('aria-valuenow', e.currentTarget.closest('th').offsetWidth)}
                        className="absolute inset-y-1 right-0 hidden w-1.5 cursor-col-resize rounded hover:bg-ink-600 focus-visible:bg-ink-600 group-hover:bg-ink-700 sm:block"
                        onPointerDown={(e) => drag(e, c.key)}
                        onKeyDown={(e) => { const d = { ArrowLeft: -16, ArrowRight: 16 }[e.key]; if (d) { e.preventDefault(); widen(c.key, e.currentTarget.closest('th').offsetWidth + d); } }} />
                    )}
                  </th>
                );
              })}
            </tr>
            {filtering && filterable && (
              <tr role="row" className="table-filters">
                {actions && <td role="cell" className={stillClass(0)} style={still(0)} />}
                {shownColumns.map((c, i) => (
                  <td key={c.key} role="cell" data-label={c.label} className={stillClass(box + i)} style={still(box + i)}>
                    {kinds[c.key] && <Filter column={c} kind={kinds[c.key]} rows={rows} value={wanted[c.key] || ''} onChange={(v) => want(c.key, v)} />}
                  </td>
                ))}
              </tr>
            )}
          </thead>
          {groups.map((g) => {
            const shut = closed.includes(g.id);
            const part = shut ? [] : g.rows.slice(0, Math.max(0, left));
            left -= part.length;
            return (
              <Fragment key={g.id ?? 'all'}>
                {by && (
                  <tbody role="rowgroup">
                    <tr role="row" className="table-group">
                      <th role="rowheader" colSpan={box + shownColumns.length} scope="colgroup">
                        <button type="button" aria-expanded={!shut} className="inline-flex items-center gap-2 font-medium text-slate-200" onClick={() => setClosed((now) => (shut ? now.filter((x) => x !== g.id) : [...now, g.id]))}>
                          <Icon name={shut ? 'chevron-right' : 'chevron-down'} /> {g.label || tr('Without: {column}', { column: by.label })} <span className="font-normal text-slate-500">{many(g.rows.length)}</span>
                        </button>
                      </th>
                    </tr>
                  </tbody>
                )}
                <tbody role="rowgroup">
                  {part.map(line)}
                  {by && !shut && totals && g.rows.length > 1 && <tr role="row" className="table-total">{actions && <td />}{summed(g.rows, g.id, <span className="text-slate-500">{tr('Total')}</span>)}</tr>}
                </tbody>
              </Fragment>
            );
          })}
          {totals && (
            <tfoot role="rowgroup"><tr role="row" className="table-total">{actions && <td />}{summed(list, 'all', <strong className="font-semibold text-slate-200">{by ? tr('Total of all') : tr('Total')}</strong>)}</tr></tfoot>
          )}
        </table>
        {!list.length && !more?.busy && <Empty icon="search" title={tr('Nothing matches these filters')} hint={tr('Change the filters to see the others.')} />}
      </div>

      {(left < 0 || list.length > limit || more?.load) && list.length > 0 && (
        <div className="flex items-center justify-center gap-3 border-t border-ink-800 px-3 py-2 text-note text-slate-500">
          {list.length > limit
            ? <button type="button" className="btn-ghost" onClick={() => setLimit((n) => n + Math.max(step, 50))}>{tr('Show {n} more', { n: Math.min(Math.max(step, 50), list.length - limit) })}</button>
            : more?.load && <button type="button" className="btn-ghost" disabled={more.busy} onClick={() => { setLimit((n) => n + step); more.load(); }}>{more.busy && <Spinner />} {tr('Load more')}</button>}
          <span>{tr('{n} of {m} shown', { n: many(Math.min(limit, list.length)), m: many(Math.max(count, list.length)) })}</span>
        </div>
      )}
    </div>
  );
}

const show = (v) => (v == null || v === '' ? '—' : v instanceof Date ? dayAndHour(v) : typeof v === 'number' ? v.toLocaleString(getLocale(), { maximumFractionDigits: 2 }) : String(v));

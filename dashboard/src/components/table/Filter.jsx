import { useEffect, useMemo, useRef, useState } from 'react';
import { t as tr } from '../../i18n.js';
import { choicesOf } from './shape.js';

const FIELD = 'input w-full min-w-[5rem] px-2 py-1 text-note font-normal';

/** The filter under the head of a column. What it holds is a text, as it is written in the address. */
export default function Filter({ column, kind, rows, value, onChange }) {
  const name = tr('Filter by {column}', { column: column.label });
  if (kind === 'choice') return <Choice column={column} rows={rows} value={value} onChange={onChange} name={name} />;
  if (kind === 'date') {
    const [from = '', to = ''] = value.split('..');
    const set = (a, b) => onChange(a || b ? `${a}..${b}` : '');
    return (
      <span className="flex flex-wrap gap-1">
        <input type="date" className={FIELD} aria-label={tr('{column}, from', { column: column.label })} value={from} max={to || undefined} onChange={(e) => set(e.target.value, to)} />
        <input type="date" className={FIELD} aria-label={tr('{column}, to', { column: column.label })} value={to} min={from || undefined} onChange={(e) => set(from, e.target.value)} />
      </span>
    );
  }
  return <Text value={value} onChange={onChange} name={name} placeholder={kind === 'number' ? '> 10, 5-20' : tr('contains…')} />;
}

function Choice({ column, rows, value, onChange, name }) {
  const choices = useMemo(() => column.choices || choicesOf(column, rows), [column, rows]);
  // One that is asked for and that nobody has any more is still in the list: otherwise the filter would look off.
  const ids = value.split('|').filter(Boolean);
  const gone = ids.filter((id) => !choices.some((c) => c.id === id));
  return (
    <select className={FIELD} aria-label={name} value={ids.length > 1 ? value : ids[0] || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">{tr('All of them')}</option>
      {ids.length > 1 && <option value={value}>{ids.map((id) => choices.find((c) => c.id === id)?.label ?? id).join(', ')}</option>}
      {choices.map((c) => <option key={c.id} value={c.id}>{c.label}{c.n != null ? ` (${c.n})` : ''}</option>)}
      {ids.length === 1 && gone.map((id) => <option key={id} value={id}>{id}</option>)}
    </select>
  );
}

export const Find = (props) => <Text {...props} placeholder={tr('Find…')} className="input h-7 w-40 px-2 py-1 text-note" />;

/** The list follows what one writes, a moment later: every letter would redraw thousands of rows, or ask the server. */
function Text({ value, onChange, name, placeholder, className = FIELD }) {
  const [text, setText] = useState(value);
  const sent = useRef(value);
  useEffect(() => { if (value !== sent.current) { sent.current = value; setText(value); } }, [value]);
  useEffect(() => {
    if (text === sent.current) return undefined;
    const t = setTimeout(() => { sent.current = text; onChange(text); }, 200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return <input type="search" className={className} aria-label={name} placeholder={placeholder} value={text} maxLength={120} onChange={(e) => setText(e.target.value)} />;
}

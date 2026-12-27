import { useState } from 'react';
import { t as tr } from '../../i18n.js';
import { STATUS } from './backlogWords.js';

const COLUMNS = ['pending', 'in_progress', 'deferred', 'done'];
/** An entry becomes "in progress" when an agent takes it: writing it by hand would hide it from all of them. */
export const CAN_GO = ['pending', 'deferred', 'done'];
const FIRST = 30;

/**
 * The backlog as columns. An entry is moved by dragging it, or with the list on its card: whoever uses the keyboard
 * or a touch screen, where dragging does not work, has the same choices.
 */
export default function BacklogBoard({ features, entries, onUpdate }) {
  const [over, setOver] = useState(null);
  const [held, setHeld] = useState(null); // the entry being dragged
  const move = (f, status) => { if (f && f.status !== status) onUpdate(f.id, { status }); };
  return (
    <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map((status) => {
        const mine = entries.filter((f) => f.status === status);
        const takes = CAN_GO.includes(status) && held && held.status !== status;
        return (
          <section
            key={status}
            aria-label={tr(STATUS[status])}
            onDragOver={(e) => { if (takes) { e.preventDefault(); setOver(status); } }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(null); }}
            onDrop={(e) => { e.preventDefault(); setOver(null); if (takes) move(held, status); setHeld(null); }}
            className={`flex max-h-[70vh] min-h-32 flex-col rounded-xl border bg-ink-950/40 ${over === status ? 'border-sky-500' : takes ? 'border-dashed border-ink-600' : 'border-ink-800'}`}
          >
            <h4 className="flex items-baseline gap-2 px-3 py-2 text-[12px] font-medium text-slate-300">
              {tr(STATUS[status])} <span className="tabular-nums text-slate-500">{features.counts?.[status] ?? mine.length}</span>
            </h4>
            {status === 'in_progress' && <p className="px-3 pb-2 text-[11px] text-slate-500">{tr('The agents put entries here when they start.')}</p>}
            <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
              {mine.slice(0, FIRST).map((f) => (
                <li
                  key={f.id}
                  draggable={status !== 'in_progress'}
                  onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', f.title); setHeld(f); }}
                  onDragEnd={() => { setHeld(null); setOver(null); }}
                  className={`card p-2.5 ${status !== 'in_progress' ? 'cursor-grab active:cursor-grabbing' : ''} ${held?.id === f.id ? 'outline-dashed outline-1 outline-sky-500' : ''}`}
                >
                  <p className="line-clamp-3 break-words text-[12px] text-slate-200">{f.title}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span className="tabular-nums" title={tr('Priority')}>{f.priority}</span>
                    {f.area && <span className="min-w-0 truncate">{f.area}</span>}
                    {status !== 'in_progress' && (
                      <select className="input ml-auto w-auto py-0.5 text-[11px]" value={status} aria-label={tr('Move "{title}" to', { title: f.title })} onChange={(e) => move(f, e.target.value)}>
                        {CAN_GO.map((s) => <option key={s} value={s}>{tr(STATUS[s])}</option>)}
                      </select>
                    )}
                  </div>
                </li>
              ))}
              {mine.length > FIRST && <li className="px-1 py-1 text-[11px] text-slate-500">{tr('and {n} more', { n: mine.length - FIRST })}</li>}
              {!mine.length && <li className="px-1 py-3 text-center text-[11px] text-slate-500">{tr('Nothing here.')}</li>}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

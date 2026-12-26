import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { t as tr } from '../i18n.js';

/**
 * A plain editor on purpose: a monospace text area with line numbers and Tab to indent. It opens at once on
 * any file, in any language, and never changes a character by itself.
 */
export default function CodeEditor({ value, onChange, readOnly = false, label }) {
  const area = useRef(null);
  const gutter = useRef(null);
  // Tab indents, so somebody without a mouse needs another way out: Escape, then Tab.
  const leaving = useRef(false);
  const id = useId();
  const [local, setLocal] = useState(value ?? '');

  useEffect(() => setLocal(value ?? ''), [value]);

  const lines = useMemo(() => (local.match(/\n/g)?.length ?? 0) + 1, [local]);

  const change = (next) => {
    setLocal(next);
    onChange?.(next);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { leaving.current = true; return; }
    if (e.key !== 'Tab' || e.shiftKey || readOnly || leaving.current) { if (e.key !== 'Shift') leaving.current = false; return; }
    e.preventDefault();
    const { selectionStart: start, selectionEnd: end } = area.current;
    change(`${local.slice(0, start)}  ${local.slice(end)}`);
    requestAnimationFrame(() => { if (area.current) area.current.selectionStart = area.current.selectionEnd = start + 2; });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-lg border border-ink-700 bg-ink-950">
        <div ref={gutter} className="min-w-[44px] select-none overflow-hidden border-r border-ink-800 bg-ink-900/60 px-2 py-2 text-right font-mono text-[11px] leading-[1.5] text-slate-600" aria-hidden="true">
          {Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}
        </div>
        <textarea
          ref={area}
          value={local}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
          onScroll={() => { gutter.current.scrollTop = area.current.scrollTop; }}
          readOnly={readOnly}
          spellCheck={false}
          wrap="off"
          className={`min-h-0 flex-1 resize-none overflow-auto bg-transparent px-3 py-2 font-mono text-[11px] leading-[1.5] focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ink-600 ${readOnly ? 'text-slate-400' : 'text-slate-200'}`}
          style={{ tabSize: 2 }}
          aria-label={label || tr('Text of the file')}
          aria-describedby={readOnly ? undefined : id}
        />
      </div>
      {!readOnly && <p id={id} className="sr-only">{tr('Tab indents. To leave the editor press Escape, then Tab.')}</p>}
    </div>
  );
}

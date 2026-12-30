import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t as tr } from '../i18n.js';
import { usePref } from '../prefs.js';
import { findAll, indent, lineOf, newLine, outdent, toggleComment } from './editing.js';
import { colourLines, commentMark, mark } from './highlight.js';
import Icon from './Icon.jsx';
import { TOKEN_CLASS } from './tokenClass.js';

const LINE = 17; //       px, the height of a line, the same for the text and for what is drawn under it
const AROUND = 20; //     lines drawn above and below what is seen
const FOLDABLE = 4000; // lines over which long ones are never folded: every line would have to be drawn

/**
 * The text is a text area, so writing, undoing, spelling aids and screen readers work as everywhere else. Its own
 * letters are transparent: what is seen is drawn under it, with colours, and only for the lines in view.
 */
export default function CodeEditor({ value, onChange, readOnly = false, label, path = '' }) {
  const area = useRef(null);
  const drawn = useRef(null);
  // Tab indents, so somebody without a mouse needs another way out: Escape, then Tab.
  const leaving = useRef(false);
  const id = useId();
  const [local, setLocal] = useState(value ?? '');
  const [seen, setSeen] = useState({ top: 0, left: 0, height: 800, width: null });
  const [finding, setFinding] = useState(null); // { what, exact, by, at }
  const [folds, setFolds] = usePref('foldLines', false);

  useEffect(() => setLocal(value ?? ''), [value]);

  const lines = useMemo(() => colourLines(local, path), [local, path]);
  const canFold = lines.length <= FOLDABLE;
  const fold = folds && canFold;
  const places = useMemo(() => (finding?.what && !/^:\d+$/.test(finding.what) ? findAll(local, finding.what, finding) : []), [local, finding]);
  const current = places.length ? ((finding.at % places.length) + places.length) % places.length : -1;
  const hits = useMemo(() => rangesByLine(local, places, finding?.what.length ?? 0, current), [local, places, finding?.what.length, current]);

  const look = () => { const a = area.current; if (a) setSeen({ top: a.scrollTop, left: a.scrollLeft, height: a.clientHeight || 800, width: a.clientWidth || null }); };
  useLayoutEffect(look, [fold, lines.length > 0]);
  useEffect(() => { window.addEventListener('resize', look); return () => window.removeEventListener('resize', look); }, []);

  const change = (next) => { setLocal(next); onChange?.(next); };

  /** Written through the browser when it can, so that Ctrl+Z takes it back like anything typed. */
  const apply = (edit) => {
    const a = area.current;
    const before = document.activeElement;
    a.focus();
    a.setSelectionRange(edit.from, edit.to);
    if (!document.execCommand?.(edit.text ? 'insertText' : 'delete', false, edit.text)) change(local.slice(0, edit.from) + edit.text + local.slice(edit.to));
    if (before !== a) before?.focus?.();
    requestAnimationFrame(() => area.current?.setSelectionRange(edit.start, edit.end));
  };

  const showLine = (n) => {
    const top = fold ? drawn.current?.children[n]?.offsetTop ?? 0 : n * LINE;
    area.current.scrollTop = Math.max(0, top - area.current.clientHeight / 2);
    look();
  };
  const goTo = (from, to) => { area.current.setSelectionRange(from, to); showLine(lineOf(local, from)); };

  const openFind = () => {
    const a = area.current;
    const picked = local.slice(a.selectionStart, a.selectionEnd);
    const what = picked && !picked.includes('\n') ? picked : finding?.what ?? '';
    setFinding({ what, exact: finding?.exact ?? false, by: finding?.by ?? '', at: Math.max(0, findAll(local, what, finding ?? {}).findIndex((i) => i >= a.selectionStart)) });
  };

  const onKeyDown = (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); return; }
    if (e.key === 'Escape') { leaving.current = true; return; }
    if (e.key === 'Shift') return;
    const left = leaving.current;
    leaving.current = false;
    if (readOnly || e.nativeEvent.isComposing) return;
    const { selectionStart: a, selectionEnd: b } = area.current;
    const edit = e.key === 'Tab' && !left ? (e.shiftKey ? outdent : indent)(local, a, b)
      : e.key === 'Enter' && !ctrl ? newLine(local, a, b)
        : ctrl && (e.key === '/' || e.code === 'Slash') ? toggleComment(local, a, b, commentMark(path)) : undefined;
    if (e.key === 'Tab' && !left) e.preventDefault();
    if (!edit) return;
    e.preventDefault();
    apply(edit);
  };

  const first = fold ? 0 : Math.max(0, Math.floor(seen.top / LINE) - AROUND);
  const last = fold ? lines.length : Math.min(lines.length, Math.ceil((seen.top + seen.height) / LINE) + AROUND);
  const gutter = `${Math.max(3, String(lines.length).length) + 2}ch`;
  const text = 'font-mono text-body';

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {finding && <Find finding={finding} set={setFinding} count={places.length} current={current} readOnly={readOnly}
        onGo={(at) => {
          const line = finding.what.match(/^:(\d+)$/);
          if (line) { showLine(Math.min(lines.length, Math.max(1, Number(line[1]))) - 1); return; }
          if (!places.length) return;
          const next = (at + places.length) % places.length;
          setFinding({ ...finding, at: next });
          goTo(places[next], places[next] + finding.what.length);
        }}
        onReplace={(all) => {
          if (!places.length) return;
          const { what, by } = finding;
          if (!all) { apply({ from: places[current], to: places[current] + what.length, text: by, start: places[current], end: places[current] + by.length }); setFinding({ ...finding, at: by.includes(what) ? current + 1 : current }); return; }
          const from = places[0], to = places.at(-1) + what.length;
          const next = places.map((p, i) => by + local.slice(p + what.length, places[i + 1] ?? to)).join('');
          apply({ from, to, text: next, start: from, end: from });
        }}
        onClose={() => { setFinding(null); area.current.focus(); }} />}
      <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-ink-700 bg-ink-950 focus-within:border-ink-600">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden forced-colors:hidden">
          <div ref={drawn} className={`absolute left-0 top-0 py-2 ${text} ${fold ? '' : 'min-w-full'}`} style={{ transform: `translate(0, ${-seen.top}px)`, width: fold && seen.width ? seen.width : undefined, tabSize: 2, paddingTop: fold ? undefined : 8 + first * LINE }}>
            {lines.slice(first, last).map((tokens, i) => <Line key={first + i} n={first + i + 1} tokens={tokens} ranges={hits.get(first + i) ?? NONE} fold={fold} gutter={gutter} left={fold ? 0 : seen.left} />)}
          </div>
        </div>
        <textarea
          data-not-lost // it has a draft of its own (`project/drafts.js`)
          ref={area}
          value={local}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
          onScroll={look}
          readOnly={readOnly}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          wrap={fold ? 'soft' : 'off'}
          className={`absolute inset-0 h-full w-full resize-none overflow-auto bg-transparent py-2 pr-3 ${text} text-transparent caret-slate-200 selection:bg-info-soft selection:text-transparent focus:outline-none forced-colors:text-[CanvasText] ${fold ? 'break-words' : ''}`}
          style={{ tabSize: 2, lineHeight: `${LINE}px`, paddingLeft: `calc(${gutter} + 0.75rem)` }}
          aria-label={label || tr('Text of the file')}
          aria-describedby={readOnly ? undefined : id}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3 px-1 text-note text-slate-500">
        <button type="button" className="hover:text-slate-300" onClick={() => (finding ? setFinding(null) : openFind())} aria-expanded={!!finding}><Icon name="search" /> {readOnly ? tr('Find') : tr('Find and replace')}</button>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-pick" checked={fold} disabled={!canFold} onChange={(e) => setFolds(e.target.checked)} /> {tr('Fold long lines')}</label>
        {!readOnly && <p id={id} className="ml-auto">{tr('Tab indents. To leave the editor press Escape, then Tab.')}</p>}
      </div>
    </div>
  );
}

const NONE = [];

/** The text moves sideways under the numbers, which stay. */
const Line = memo(function Line({ n, tokens, ranges, fold, gutter, left }) {
  return (
    <div className="relative" style={{ lineHeight: `${LINE}px`, minHeight: LINE, paddingLeft: `calc(${gutter} + 0.75rem)`, paddingRight: '0.75rem' }}>
      <span style={left ? { transform: `translateX(${-left}px)` } : undefined} className={`block text-slate-200 ${fold ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}`}>
        {mark(tokens, ranges).map((tk, i) => <span key={i} className={`${TOKEN_CLASS[tk.t]} ${tk.hit === 'now' ? 'bg-warn' : tk.hit ? 'bg-warn-soft' : ''}`}>{tk.v}</span>)}
        {!tokens.length && '\u200b'}
      </span>
      <span className="absolute left-0 top-0 h-full border-r border-ink-800 bg-ink-900 pr-2 text-right text-slate-500" style={{ width: gutter }}>{n}</span>
    </div>
  );
});

/** Where the found pieces are, line by line: a piece never goes over the end of a line. */
function rangesByLine(text, places, length, current) {
  const out = new Map();
  let line = 0, start = 0, end = text.indexOf('\n');
  places.forEach((p, i) => {
    while (end >= 0 && end < p) { line++; start = end + 1; end = text.indexOf('\n', start); }
    out.set(line, [...(out.get(line) ?? []), { from: p - start, to: p - start + length, now: i === current }]);
  });
  return out;
}

function Find({ finding, set, count, current, readOnly, onGo, onReplace, onClose }) {
  const box = useRef(null);
  useEffect(() => { box.current?.focus(); box.current?.select(); }, []);
  const line = /^:\d+$/.test(finding.what);
  return (
    <div role="search" className="flex flex-wrap items-center gap-2 text-body" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <input ref={box} className="input w-48 py-1 font-mono text-body" aria-label={tr('Text to find')} placeholder={tr('Text, or :12 for a line')} value={finding.what} spellCheck={false}
        onChange={(e) => set({ ...finding, what: e.target.value, at: 0 })}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onGo(line ? 0 : current + (e.shiftKey ? -1 : 1)); } }} />
      <span role="status" className="min-w-[4.5rem] tabular-nums text-slate-500">{!finding.what || line ? '' : count ? tr('{n} of {of}', { n: current + 1, of: count }) : tr('not found')}</span>
      <button type="button" className="btn-ghost" aria-label={tr('The one before')} disabled={!count} onClick={() => onGo(current - 1)}><Icon name="chevron-up" /></button>
      <button type="button" className="btn-ghost" aria-label={tr('The next one')} disabled={!count} onClick={() => onGo(current + 1)}><Icon name="chevron-down" /></button>
      <label className="flex items-center gap-2 text-slate-400"><input type="checkbox" className="accent-pick" checked={finding.exact} onChange={(e) => set({ ...finding, exact: e.target.checked, at: 0 })} /> {tr('Capital letters count')}</label>
      {!readOnly && (
        <>
          <input className="input w-40 py-1 font-mono text-body" aria-label={tr('Put this instead')} placeholder={tr('Put this instead')} value={finding.by} spellCheck={false} onChange={(e) => set({ ...finding, by: e.target.value })} />
          <button type="button" className="btn-ghost" disabled={!count} onClick={() => onReplace(false)}>{tr('Replace')}</button>
          <button type="button" className="btn-ghost" disabled={!count} onClick={() => onReplace(true)}>{tr('Replace all')}</button>
        </>
      )}
      <button type="button" className="btn-ghost ml-auto" aria-label={tr('Close')} onClick={onClose}><Icon name="x" /></button>
    </div>
  );
}

import { Fragment, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useLocalStorage } from '../hooks.js';
import { t as tr } from '../i18n.js';
import { sideBySide, splitFiles, tokenize } from './code.js';
import Icon from './Icon.jsx';
import { LineComment, WriteComment } from './LineComments.jsx';
import { nFiles } from './runs/words.js';

/**
 * A change, file by file, with what depends on each file: the question a reviewer has is not only what
 * changed but what breaks if it is wrong. With `comments`, whoever reads can write next to a line.
 *
 * The highlighter is small and local on purpose, and it cannot lose text: every branch gives back what
 * it consumed, so a language it does not know is shown as plain, correct text.
 */

/* ---------------------------------- a line --------------------------------- */

const TOKEN_CLASS = {
  keyword: 'text-violet-300',
  string: 'text-emerald-300',
  comment: 'text-slate-500 italic',
  number: 'text-amber-300',
  plain: '',
};
const ROW_CLASS = { add: 'diff-add', del: 'diff-del', ctx: 'text-slate-400' };

/** The number is drawn by the style sheet: selecting and copying the code must not take it along. */
function DiffLine({ line, highlight, wrap = false, number = line.is ?? line.was, onComment }) {
  const { text, kind } = line;
  if (kind === 'meta') return <div className="diff-meta -mx-1 px-1">{text || ' '}</div>;
  if (kind === 'hunk') return <div className="diff-hunk -mx-1 px-1">{text}</div>;
  const marked = kind !== 'ctx' || text.startsWith(' ');
  const body = marked ? text.slice(1) : text;
  return (
    <div data-n={number ?? ''} className={`diff-line group/line ${ROW_CLASS[kind]} -mx-1 px-1 ${wrap ? 'min-w-0 whitespace-pre-wrap break-all' : ''}`}>
      {onComment && number != null && (
        // The mouse has a button on every line; the keyboard has one in the bar above, which asks for the number.
        <button type="button" tabIndex={-1} aria-label={tr('Comment on line {n}', { n: number })} onClick={() => onComment(line)} className="diff-comment"><Icon name="plus" /></button>
      )}
      <span className="select-none">{kind === 'ctx' ? ' ' : text[0]}</span>
      {highlight ? tokenize(body).map((tk, i) => <span key={i} className={TOKEN_CLASS[tk.t]}>{tk.v}</span>) : body}
      {!body && ' '}
    </div>
  );
}

/* ------------------------------ blast radius -------------------------------- */

/** What depends on each changed file. Only for the first few: dozens of requests for files nobody scrolls to would slow the page down. */
function useBlastRadius(paths, enabled) {
  const [blast, setBlast] = useState({});
  const key = paths.join('|');
  useEffect(() => {
    if (!enabled || !paths.length) return;
    let cancelled = false;
    (async () => {
      const out = {};
      for (const p of paths.slice(0, 8)) {
        try { out[p] = await api.blastRadius(p); } catch { /* a missing file is not an error here */ }
      }
      if (!cancelled) setBlast(out);
    })();
    return () => { cancelled = true; };
  }, [key, enabled]);
  return blast;
}

const RISK_CLASS = { high: 'text-rose-300', medium: 'text-amber-300', low: 'text-slate-500' };

/** What a file touches, as one sentence for the pointer and for a screen reader. */
const reach = (b) => [
  b.dependentCount === 1 ? tr('1 file uses this one') : tr('{n} files use this one', { n: b.dependentCount }),
  b.testCount === 0 ? tr('no test covers it') : b.testCount === 1 ? tr('1 test covers it') : b.testCount > 1 ? tr('{n} tests cover it', { n: b.testCount }) : null,
  b.sensitive ? tr('sensitive code') : null,
].filter(Boolean).join(', ');

/* ---------------------------------- view ----------------------------------- */

const CALLERS = 6;
const sideOf = (line) => (line.is == null ? 'old' : 'new');
const at = (line) => `${sideOf(line)}:${line.is ?? line.was}`;

/**
 * @param {ReturnType<import('./lineComments.js').useLineComments>} [comments]  with it, every line can be commented
 */
export default function DiffViewer({ diff, maxLinesPerFile = 500, showBlast = true, comments = null }) {
  const files = useMemo(() => splitFiles(diff), [diff]);
  const [collapsed, setCollapsed] = useState({});
  const [whole, setWhole] = useState({});
  const [copied, setCopied] = useState(false);
  const [highlight, setHighlight] = useState(true);
  const [split, setSplit] = useLocalStorage('isl.diff.split', false);
  const [writing, setWriting] = useState(null); // { path, line } on a line, or {} from the bar
  const paths = useMemo(() => files.map((f) => f.path), [files]);
  const blast = useBlastRadius(paths, showBlast);

  if (!diff?.trim()) return <div className="grid h-full place-items-center p-4 text-[12px] text-slate-500">{tr('No diff to show')}</div>;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(diff);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  };
  const save = (comment) => { comments.add(comment); setWriting(null); };

  const totals = files.reduce((t, f) => ({ add: t.add + f.add, del: t.del + f.del }), { add: 0, del: 0 });
  const toggle = 'rounded px-1.5 py-0.5 hover:bg-ink-800 hover:text-slate-300 aria-pressed:text-slate-200';

  /** What is written, or being written, under a line. */
  const under = (f, line) => {
    if (!comments || (line.is ?? line.was) == null) return null;
    const here = comments.list.filter((c) => c.path === f.path && c.side === sideOf(line) && c.line === (line.is ?? line.was));
    const open = writing?.path === f.path && writing.line && at(writing.line) === at(line);
    if (!here.length && !open) return null;
    return (
      <div className="my-1 max-w-2xl space-y-1 whitespace-normal font-sans">
        {here.map((c) => <LineComment key={c.id} comment={c} onRemove={() => comments.remove(c.id)} />)}
        {open && <WriteComment place={{ path: f.path, line: line.is ?? line.was, side: sideOf(line), code: line.text.slice(1).trim() }} onSave={save} onClose={() => setWriting(null)} />}
      </div>
    );
  };
  const draw = (f, line, more) => <DiffLine line={line} highlight={highlight} onComment={comments ? (l) => setWriting({ path: f.path, line: l }) : null} {...more} />;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-3 py-1.5 text-[11px] text-slate-500">
        <span>{nFiles(files.length)}</span>
        <span className="font-mono text-emerald-400">+{totals.add}</span>
        <span className="font-mono text-rose-400">−{totals.del}</span>
        <div className="flex-1" />
        {comments && (
          <button type="button" onClick={() => setWriting(writing && !writing.line ? null : {})} aria-expanded={!!writing && !writing.line} className={toggle}>
            <Icon name="chat" /> {tr('Comment')}
          </button>
        )}
        <button type="button" onClick={() => setSplit(!split)} aria-pressed={split} className={toggle} title={tr('Before on the left, after on the right')}>
          <Icon name="compare" /> {tr('Side by side')}
        </button>
        <button type="button" onClick={() => setHighlight((h) => !h)} aria-pressed={highlight} className={toggle} title={tr('Colours only help reading: turn them off to see the plain text')}>
          <Icon name="code" /> {tr('Colours')}
        </button>
        <button type="button" onClick={copy} className={toggle}>
          {copied ? <><Icon name="check" /> {tr('Copied')}</> : <><Icon name="clipboard" /> {tr('Copy')}</>}
        </button>
      </div>
      {comments && writing && !writing.line && <div className="border-b border-ink-800 p-3"><WriteComment files={files} onSave={save} onClose={() => setWriting(null)} /></div>}
      {/* Reachable with the keyboard, or whoever has no mouse could not scroll the change they approve. */}
      <div className="min-h-0 flex-1 overflow-auto" tabIndex={0} role="region" aria-label={tr('The change')}>
        {files.map((f, fi) => {
          const open = !collapsed[fi];
          const b = blast[f.path];
          const lines = whole[fi] ? f.lines : f.lines.slice(0, maxLinesPerFile);
          return (
            <div key={`${f.path}-${fi}`} className="border-b border-ink-800/60">
              <button
                type="button"
                onClick={() => setCollapsed((c) => ({ ...c, [fi]: open }))}
                aria-expanded={open}
                className="sticky top-0 z-10 flex w-full items-center gap-2 bg-ink-900/95 px-3 py-1.5 text-left text-[11px] backdrop-blur hover:bg-ink-800"
              >
                <span className="text-slate-500"><Icon name={open ? 'chevron-down' : 'chevron-right'} /></span>
                <code className="min-w-0 flex-1 truncate font-mono text-slate-300" title={f.path}>{f.path}</code>
                {b && (
                  <span className={`flex shrink-0 items-center gap-1 font-mono ${RISK_CLASS[b.risk] || ''}`} title={reach(b)}>
                    <Icon name="impact" label={reach(b)} /> {b.dependentCount} {b.sensitive && <Icon name="alert" />}
                  </span>
                )}
                <span className="font-mono text-emerald-400">+{f.add}</span>
                <span className="font-mono text-rose-400">−{f.del}</span>
              </button>

              {open && b?.dependents?.length > 0 && (
                <div className="flex flex-wrap gap-x-2 border-b border-ink-800/40 bg-ink-950/40 px-3 py-1 text-[11px] text-slate-500">
                  <span>{tr('It must keep working:')}</span>
                  {b.dependents.slice(0, CALLERS).map((d) => <code key={d} className="font-mono text-slate-400" title={d}>{d.split('/').pop()}</code>)}
                  {b.dependents.length > CALLERS && <span>{tr('and {n} more', { n: b.dependents.length - CALLERS })}</span>}
                  {b.testCount === 0 && <span className="text-amber-300">{tr('no test covers it')}</span>}
                </div>
              )}

              {open && !split && (
                <pre className="w-max min-w-full px-3 pb-2 font-mono text-[11px] leading-relaxed">
                  {lines.map((l, i) => <Fragment key={i}>{draw(f, l)}{under(f, l)}</Fragment>)}
                </pre>
              )}
              {open && split && (
                <pre className="px-3 pb-2 font-mono text-[11px] leading-relaxed">
                  {sideBySide(lines).map((r, i) => (r.whole ? <Fragment key={i}>{draw(f, r.whole)}</Fragment> : (
                    <Fragment key={i}>
                      <div className="grid grid-cols-2 gap-x-4">
                        {r.left ? draw(f, r.left, { wrap: true, number: r.left.was }) : <div className="diff-none -mx-1" />}
                        {r.right ? draw(f, r.right, { wrap: true, number: r.right.is }) : <div className="diff-none -mx-1" />}
                      </div>
                      {r.left && r.left !== r.right && under(f, r.left)}
                      {r.right && under(f, r.right)}
                    </Fragment>
                  )))}
                </pre>
              )}
              {open && lines.length < f.lines.length && (
                <button type="button" onClick={() => setWhole((w) => ({ ...w, [fi]: true }))} className="btn-ghost mx-3 mb-2">{tr('Show the other {n} lines', { n: f.lines.length - lines.length })}</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

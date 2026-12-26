import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { t as tr } from '../i18n.js';
import Icon from './Icon.jsx';
import { nFiles } from './runs/words.js';

/**
 * A change, file by file, with what depends on each file: the question a reviewer has is not only what
 * changed but what breaks if it is wrong.
 *
 * The highlighter is small and local on purpose, and it cannot lose text: every branch gives back what
 * it consumed, so a language it does not know is shown as plain, correct text.
 */

/* ------------------------------- highlighting ------------------------------- */

const KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break',
  'continue', 'new', 'class', 'extends', 'import', 'from', 'export', 'default', 'async', 'await',
  'try', 'catch', 'finally', 'throw', 'typeof', 'instanceof', 'in', 'of', 'this', 'null', 'undefined',
  'true', 'false', 'def', 'elif', 'None', 'True', 'False', 'self', 'lambda', 'pass', 'raise', 'with',
  'func', 'package', 'type', 'struct', 'interface', 'nil', 'end', 'do', 'then', 'fn', 'let', 'mut',
  'pub', 'impl', 'match', 'use', 'public', 'private', 'protected', 'static', 'void', 'select', 'where',
]);

const LINE_COMMENT = /^\s*(\/\/|#|--)/;

/**
 * Split one line of code into typed tokens. Order matters: strings and comments must win over
 * everything else, or a keyword inside a string would be highlighted as code.
 */
function tokenize(text) {
  if (LINE_COMMENT.test(text)) return [{ t: 'comment', v: text }];
  const out = [];
  const re = /(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*)|(\b\d[\d_.]*\b)|([A-Za-z_$][\w$]*)/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: 'plain', v: text.slice(last, m.index) });
    if (m[1]) out.push({ t: 'string', v: m[1] });
    else if (m[2]) out.push({ t: 'comment', v: m[2] });
    else if (m[3]) out.push({ t: 'number', v: m[3] });
    else if (m[4]) out.push({ t: KEYWORDS.has(m[4]) ? 'keyword' : 'plain', v: m[4] });
    last = m.index + m[0].length;
  }
  // The tail is always emitted, so the concatenation of tokens equals the input exactly.
  if (last < text.length) out.push({ t: 'plain', v: text.slice(last) });
  return out;
}

const TOKEN_CLASS = {
  keyword: 'text-violet-300',
  string: 'text-emerald-300/90',
  comment: 'text-slate-500 italic',
  number: 'text-amber-300/90',
  plain: '',
};

function DiffLine({ line: { text, kind }, highlight }) {
  if (kind === 'meta') return <div className="diff-meta -mx-1 px-1">{text || ' '}</div>;
  if (kind === 'hunk') return <div className="diff-hunk -mx-1 px-1">{text}</div>;
  const marked = kind !== 'ctx' || text.startsWith(' ');
  const body = marked ? text.slice(1) : text;
  return (
    <div className={`${ROW_CLASS[kind]} -mx-1 px-1`}>
      <span className="select-none opacity-60">{kind === 'ctx' ? ' ' : text[0]}</span>
      {highlight ? tokenize(body).map((tk, i) => <span key={i} className={TOKEN_CLASS[tk.t]}>{tk.v}</span>) : body}
      {!body && ' '}
    </div>
  );
}

const ROW_CLASS = { add: 'diff-add', del: 'diff-del', ctx: 'text-slate-400' };

/* --------------------------------- parsing --------------------------------- */

/**
 * Splits a diff into files and says what each line is. Inside a hunk the first character decides, for as
 * many lines as the hunk declares: a removed comment that starts with "--" reads "---", exactly like a
 * file header, and must not vanish from the count. After those lines the shape of the text decides.
 */
export function splitFiles(diff) {
  const files = [];
  let cur = null;
  let before = 0; // lines of the old file this hunk still has
  let after = 0; // and of the new one

  for (const text of (diff || '').split('\n')) {
    // No line of a hunk starts with anything else, so a diff cut short cannot swallow the next file.
    if (!/^([ +\\-]|$)/.test(text)) before = after = 0;
    const inHunk = before > 0 || after > 0;
    if (!inHunk && text.startsWith('diff --git')) {
      cur = { path: text.match(/^diff --git a\/.+? b\/(.+)$/)?.[1] || text.slice(11), lines: [], add: 0, del: 0 };
      files.push(cur);
    } else if (!inHunk && !cur && text.startsWith('+++')) {
      cur = { path: text.match(/^\+\+\+ (?:b\/)?(.+)$/)?.[1] || text, lines: [], add: 0, del: 0 };
      files.push(cur);
    }
    if (!cur) continue;

    let kind = text[0] === '+' ? 'add' : text[0] === '-' ? 'del' : 'ctx';
    if (inHunk) {
      // "\ No newline at end of file" belongs to neither side.
      if (text[0] === '\\') kind = 'meta';
      if (kind === 'del' || kind === 'ctx') before--;
      if (kind === 'add' || kind === 'ctx') after--;
    } else if (text.startsWith('@@')) {
      const m = text.match(/^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/);
      before = m ? Number(m[1] ?? 1) : 0;
      after = m ? Number(m[2] ?? 1) : 0;
      kind = 'hunk';
    } else if (/^(diff |index |\+\+\+|---|new file mode|deleted file mode|old mode|new mode|similarity index|rename |copy |Binary files|\\ )/.test(text)) kind = 'meta';

    if (kind === 'add') cur.add++;
    if (kind === 'del') cur.del++;
    cur.lines.push({ text, kind });
  }
  return files;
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

export default function DiffViewer({ diff, maxLinesPerFile = 500, showBlast = true }) {
  const files = useMemo(() => splitFiles(diff), [diff]);
  const [collapsed, setCollapsed] = useState({});
  const [whole, setWhole] = useState({});
  const [copied, setCopied] = useState(false);
  const [highlight, setHighlight] = useState(true);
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

  const totals = files.reduce((t, f) => ({ add: t.add + f.add, del: t.del + f.del }), { add: 0, del: 0 });

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-3 py-1.5 text-[11px] text-slate-500">
        <span>{nFiles(files.length)}</span>
        <span className="font-mono text-emerald-400">+{totals.add}</span>
        <span className="font-mono text-rose-400">−{totals.del}</span>
        <div className="flex-1" />
        <button type="button" onClick={() => setHighlight((h) => !h)} aria-pressed={highlight} className="rounded px-1.5 py-0.5 hover:bg-ink-800 hover:text-slate-300" title={tr('Colours only help reading: turn them off to see the plain text')}>
          <Icon name="code" /> {tr('Colours')}
        </button>
        <button type="button" onClick={copy} className="rounded px-1.5 py-0.5 hover:bg-ink-800 hover:text-slate-300">
          {copied ? <><Icon name="check" /> {tr('Copied')}</> : <><Icon name="clipboard" /> {tr('Copy')}</>}
        </button>
      </div>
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
                className="sticky top-0 flex w-full items-center gap-2 bg-ink-900/95 px-3 py-1.5 text-left text-[11px] backdrop-blur hover:bg-ink-800"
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

              {open && (
                <pre className="w-max min-w-full px-3 pb-2 font-mono text-[11px] leading-relaxed">
                  {lines.map((l, i) => <DiffLine key={i} line={l} highlight={highlight} />)}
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

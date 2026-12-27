/**
 * Reading code as text: its words by kind, and a diff as files and lines. No page here, only functions.
 */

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
export function tokenize(text) {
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
  let was = 0; // the number of the next line in the old file
  let is = 0; // and in the new one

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
      const m = text.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      before = m ? Number(m[2] ?? 1) : 0;
      after = m ? Number(m[4] ?? 1) : 0;
      was = m ? Number(m[1]) : 0;
      is = m ? Number(m[3]) : 0;
      kind = 'hunk';
    } else if (/^(diff |index |\+\+\+|---|new file mode|deleted file mode|old mode|new mode|similarity index|rename |copy |Binary files|\\ )/.test(text)) kind = 'meta';

    if (kind === 'add') cur.add++;
    if (kind === 'del') cur.del++;
    const line = { text, kind };
    if (inHunk && (kind === 'del' || kind === 'ctx')) line.was = was++;
    if (inHunk && (kind === 'add' || kind === 'ctx')) line.is = is++;
    cur.lines.push(line);
  }
  return files;
}

/**
 * The same lines as rows of two: what there was, and what there is now. Removed lines sit next to the added ones
 * that took their place, in order; where one side has more of them, the other is empty.
 */
export function sideBySide(lines) {
  const rows = [];
  let gone = [];
  let come = [];
  const flush = () => {
    for (let i = 0; i < Math.max(gone.length, come.length); i++) rows.push({ left: gone[i] ?? null, right: come[i] ?? null });
    gone = [];
    come = [];
  };
  for (const line of lines) {
    // A removal after an addition starts another change: pairing across it would put unrelated lines side by side.
    if (line.kind === 'del') { if (come.length) flush(); gone.push(line); } else if (line.kind === 'add') come.push(line);
    else { flush(); rows.push(line.kind === 'ctx' ? { left: line, right: line } : { whole: line }); }
  }
  flush();
  return rows;
}

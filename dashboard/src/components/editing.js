/**
 * What the keys of the editor do, as functions of the text and the selection. Each one answers with the piece to
 * replace (`from`, `to`, `text`) and the new selection (`start`, `end`), or null when the key does nothing special.
 */

const lineStart = (s, i) => s.lastIndexOf('\n', i - 1) + 1;
const lineEnd = (s, i) => { const e = s.indexOf('\n', i); return e < 0 ? s.length : e; };

/** What this file indents with: a tab, or the step between its lines. */
export function unitOf(text) {
  const lines = text.slice(0, 20_000).split('\n');
  if (lines.filter((l) => l[0] === '\t').length > lines.filter((l) => /^ {2,}\S/.test(l)).length) return '\t';
  const steps = new Map();
  let before = 0;
  for (const l of lines) {
    if (!l.trim()) continue;
    const now = l.match(/^ */)[0].length;
    if (now > before && now - before <= 8) steps.set(now - before, (steps.get(now - before) || 0) + 1);
    before = now;
  }
  const [most] = [...steps].filter(([n]) => n > 1).sort((a, b) => b[1] - a[1]);
  return ' '.repeat(most?.[0] ?? 2);
}

/** Every line touched by the selection, passed through `change`. The selection keeps covering the same text. */
function eachLine(text, start, end, change) {
  const from = lineStart(text, start);
  const to = lineEnd(text, end > start && text[end - 1] === '\n' ? end - 1 : end);
  const was = text.slice(from, to).split('\n');
  const is = was.map(change);
  const next = is.join('\n');
  if (next === was.join('\n')) return null;
  const first = is[0].length - was[0].length;
  return { from, to, text: next, start: Math.max(from, start + first), end: Math.max(from, end + next.length - (to - from)) };
}

export function indent(text, start, end, unit = unitOf(text)) {
  if (!text.slice(start, end).includes('\n')) return { from: start, to: end, text: unit, start: start + unit.length, end: start + unit.length };
  return eachLine(text, start, end, (l) => (l ? unit + l : l));
}

export const outdent = (text, start, end, unit = unitOf(text)) => eachLine(text, start, end, (l) => (l.startsWith(unit) ? l.slice(unit.length) : l.replace(/^[ \t]{1,8}/, (s) => (s.length < unit.length ? '' : s))));

/** A new line starts under the one before, one step in after what opens a block. */
export function newLine(text, start, end, unit = unitOf(text)) {
  const line = text.slice(lineStart(text, start), start);
  const under = line.match(/^[ \t]*/)[0];
  const opens = /[{([]\s*$/.test(line) || /:\s*$/.test(line);
  if (!under && !opens) return null; // the browser does it as well
  const inner = `\n${under}${opens ? unit : ''}`;
  // Between two brackets, the second one goes on a line of its own.
  const closes = /[{([]\s*$/.test(line) && /^[})\]]/.test(text.slice(end));
  const at = start + inner.length;
  return { from: start, to: end, text: closes ? `${inner}\n${under}` : inner, start: at, end: at };
}

export function toggleComment(text, start, end, mark) {
  if (!mark) return null;
  const bare = mark.trim();
  const from = lineStart(text, start);
  const touched = text.slice(from, lineEnd(text, end)).split('\n').filter((l) => l.trim());
  if (!touched.length) return null;
  const all = touched.every((l) => l.trimStart().startsWith(bare));
  const least = Math.min(...touched.map((l) => l.match(/^[ \t]*/)[0].length));
  return eachLine(text, start, end, (l) => {
    if (!l.trim()) return l;
    if (!all) return l.slice(0, least) + mark + l.slice(least);
    const at = l.indexOf(bare);
    return l.slice(0, at) + l.slice(at + bare.length).replace(/^ /, '');
  });
}

/** Where a text is, up to a limit that keeps the page quick. `:12` is not looked for: it is a line. */
export function findAll(text, what, { exact = false, most = 5000 } = {}) {
  if (!what) return [];
  const where = exact ? text : text.toLowerCase();
  const key = exact ? what : what.toLowerCase();
  // A few letters change length when they get smaller: then the places would not be the ones of the text.
  if (where.length !== text.length || key.length !== what.length) return findAll(text, what, { exact: true, most });
  const out = [];
  for (let i = where.indexOf(key); i >= 0 && out.length < most; i = where.indexOf(key, i + key.length)) out.push(i);
  return out;
}

export const lineOf = (text, i) => { let n = 0; for (let at = text.indexOf('\n'); at >= 0 && at < i; at = text.indexOf('\n', at + 1)) n++; return n; };

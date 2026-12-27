import fs from 'node:fs';
import path from 'node:path';
import { DENY_GLOBS } from '../config.js';
import { isSecret } from '../core/offLimits.js';
import { repoFiles } from '../core/projectRoots.js';
import { git } from '../sandbox/worktree.js';
import { matchesAny } from '../glob.js';

/**
 * What an agent can ask of a tree of files, whoever it works for: the agents started one by one read the
 * repository, those of the loop write in a copy of it. The questions are the same, so the answers are written once.
 */

/* ------------------------------ looking around ----------------------------- */

/** Every file an agent may be told about: nothing generated, nothing denied, never the name of a secret. */
export const visibleFiles = (root) => repoFiles(root).filter((f) => !matchesAny(f, DENY_GLOBS) && !isSecret(f));

export function listFiles(files, glob) {
  const found = glob ? files.filter((f) => matchesAny(f, [String(glob)])) : files;
  if (!found.length) return 'No files match. Try a broader glob, or call list_files with no arguments.';
  const shown = found.slice(0, 300);
  return `${found.length} file(s):\n${shown.join('\n')}${found.length > shown.length ? `\n… ${found.length - shown.length} more (narrow with a glob)` : ''}`;
}

/** How the languages without a pattern of their own in `outline` declare things. */
const DECLARATIONS = [
  /^\s*((?:(?:pub(?:\([^)]*\))?|public|private|protected|internal|static|final|abstract|override|open|suspend|async|unsafe|sealed|partial|data|inline)\s+)*(?:class|interface|trait|struct|enum|record|object|protocol|module|impl|def|func|fun|fn|function|sub|type|mixin|extension|namespace)\s+(?:\([^)]*\)\s*)?[\w.:<>]+)/,
  /^\s*((?:(?:public|private|protected|internal|static|final|abstract|override|virtual|async)\s+)+[\w<>[\],.?]+\s+\w+\s*\([^)]*\))/,
  /^\s*([@[][\w.]*(?:get|post|put|patch|delete|route|mapping)\w*\(\s*["'][^"']*["'])/i,
];
const SCRIPT = [
  [/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+([\w$]+)\s*\(([^)]*)\)/, (m) => `function ${m[1]}(${m[2]})`],
  [/^\s*(?:export\s+)?const\s+([\w$]+)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>/, (m) => `const ${m[1]} = (${m[2]}) =>`],
  [/^\s*(?:export\s+)?(?:default\s+)?class\s+([\w$]+)/, (m) => `class ${m[1]}`],
  [/\b(?:router|app)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/, (m) => `${m[1].toUpperCase()} ${m[2]}`],
  [/^\s*(?:module\.)?exports\.([\w$]+)\s*=/, (m) => `exports.${m[1]}`],
];

/** The functions, classes and routes a file declares, with their lines. */
export function outlineOf(file, src) {
  const lines = src.split('\n');
  const script = /\.([cm]?[jt]sx?|vue|svelte)$/.test(file);
  const out = [];
  lines.forEach((line, i) => {
    if (line.length > 2000) return; // generated or minified: a pattern can spend minutes on one of these
    const known = SCRIPT.map(([re, say]) => { const m = re.exec(line); return m && say(m); }).find(Boolean)
      ?? (script ? null : DECLARATIONS.map((re) => re.exec(line)?.[1]).find(Boolean));
    if (known) out.push(`${i + 1}: ${known.trim()}`);
  });
  return out.length ? `=== outline of ${file} (${lines.length} lines) ===\n${out.join('\n')}` : `No named declarations found in ${file}.`;
}

const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where a name is used. A whole word when it is one, any text otherwise (the path of a route). */
export function referencesTo(root, files, symbol) {
  if (typeof symbol !== 'string' || !symbol.trim()) return 'symbol is required';
  const needle = symbol.trim();
  const re = /^[\w$]+$/.test(needle) ? new RegExp(`(?<![\\w$])${literal(needle)}(?![\\w$])`) : null;
  const hits = [];
  let total = 0;
  let inFiles = 0;
  for (const f of files) {
    let content;
    try { content = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    if (!content.includes(needle) || content.includes('\u0000')) continue;
    const here = content.split('\n').map((line, i) => ({ line, n: i + 1 })).filter(({ line }) => (re ? re.test(line) : line.includes(needle)));
    if (!here.length) continue;
    inFiles++;
    total += here.length;
    for (const { line, n } of here) if (hits.length < 60) hits.push(`${f}:${n}: ${line.trim().slice(0, 160)}`);
  }
  if (!total) return `No references to "${needle}" in the files you can see. It may be unused, or defined elsewhere.`;
  return `${total} reference(s) to "${needle}" across ${inFiles} file(s) — this is the blast radius${total > hits.length ? ` (showing ${hits.length})` : ''}:\n${hits.join('\n')}`;
}

/* ----------------------------- replacing text ------------------------------ */

const crlfWins = (src) => (src.match(/\r\n/g) || []).length > (src.match(/(?<!\r)\n/g) || []).length;

/** The text with the line endings of the file it goes into, so the diff shows only what really changed. */
export const withEndingsOf = (src, text) => String(text ?? '').replace(/\r?\n/g, crlfWins(src) ? '\r\n' : '\n');

/**
 * One or more replacements in a text: all of them, or none.
 *
 * LINE ENDINGS ARE NOT PART OF THE MATCH. On a checkout with CRLF every file has them, and a model that quotes a
 * few lines back writes `\n`: compared byte by byte nothing ever matched, and 103 tasks ended "without editing any
 * file". What is put in takes the endings of the file, and every byte that was not asked about stays as it was.
 *
 * @returns {{text:string}|{at:number, why:'empty'|'missing'|'many', times?:number, near?:object}}
 */
export function replaceTexts(src, edits) {
  let text = src;
  for (const [at, { old_string: old, new_string: now }] of edits.entries()) {
    if (typeof old !== 'string' || !old) return { at, why: 'empty' };
    const re = new RegExp(literal(old).replace(/\r?\n/g, '\\r?\\n'), 'g');
    const times = text.match(re)?.length ?? 0;
    if (!times) return { at, why: 'missing', near: nearestText(text, old) };
    if (times > 1) return { at, why: 'many', times };
    text = text.replace(re, () => withEndingsOf(text, now)); // the callback: `$` means something in a plain replacement
  }
  return { text };
}

const squeezed = (l) => l.trim().replace(/\s+/g, ' ');
const pairsOf = (s) => { const out = new Map(); for (let i = 0; i < s.length - 1; i++) { const p = s.slice(i, i + 2); out.set(p, (out.get(p) || 0) + 1); } return out; };
function alike(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const [x, y] = [pairsOf(a), pairsOf(b)];
  let both = 0;
  for (const [p, n] of x) both += Math.min(n, y.get(p) || 0);
  const whole = (2 * both) / (a.length + b.length - 2);
  // `b` may be a piece of the line, not all of it: then what counts is how much of the piece is there.
  return b.length < a.length && a.length <= b.length * 6 ? Math.max(whole, 0.75 * (both / (b.length - 1))) : whole;
}

/**
 * The piece of a file that looks most like the text an agent asked for, or null when nothing does. It is searched
 * around the longest line asked for: the one that says most about where the text is.
 */
export function nearestText(src, wanted) {
  const want = String(wanted).replace(/^(?:[ \t]*\r?\n)+|\s+$/g, '').split(/\r?\n/).map(squeezed);
  const have = src.split(/\r?\n/);
  const flat = have.map((l) => squeezed(l.slice(0, 400)));
  const lead = want.reduce((best, l, i) => (l.length > want[best].length ? i : best), 0);
  if (want[lead].length < 4) return null;
  const starts = flat.map((l, i) => ({ i, s: alike(l, want[lead].slice(0, 400)) })).sort((a, b) => b.s - a.s).slice(0, 5);
  const weight = want.reduce((n, l) => n + l.length, 0);
  const score = (from) => want.reduce((n, l, i) => n + l.length * alike(flat[from + i] ?? '', l), 0) / weight;
  const best = starts.map(({ i }) => ({ from: Math.max(0, i - lead), s: score(Math.max(0, i - lead)) })).sort((a, b) => b.s - a.s)[0];
  if (!best || best.s < 0.5) return null;
  const to = Math.min(have.length, best.from + want.length);
  return { from: best.from + 1, to, text: have.slice(best.from, to).join('\n').slice(0, 3000), onlySpaces: best.s > 0.999 };
}

/* ------------------------------ why it is there ----------------------------- */

/** Lines that name people, which no model needs to know why a line is there. */
const PEOPLE = /^\s*(?:co-authored-by|signed-off-by|reviewed-by|acked-by|tested-by|reported-by|cc)\s*:/i;

/** Which changes the lines of a file come from, and what each of them said about itself. */
export function lineHistory(root, file, from, to = from) {
  const first = Math.max(1, Math.floor(Number(from)) || 1);
  const last = Math.min(first + 199, Math.max(first, Math.floor(Number(to)) || first));
  let out;
  try {
    out = git(['blame', '-w', '-M', '--porcelain', '-L', `${first},${last}`, '--', file], root);
  } catch (err) {
    const said = String(err.stderr || err.message);
    if (/no such path/i.test(said)) return `${file} is new: no change that landed has touched it yet.`;
    return /has only (\d+) lines?/i.test(said) ? `${file} ${/has only \d+ lines?/i.exec(said)[0]}.` : `The history of ${file} cannot be read here.`;
  }
  const changes = new Map();
  let at = null;
  for (const line of out.split('\n')) {
    const head = /^([0-9a-f]{40}) \d+ (\d+)/.exec(line);
    if (head) { at = changes.get(head[1]) || { sha: head[1], lines: [] }; changes.set(head[1], at); at.lines.push(Number(head[2])); continue; }
    if (line.startsWith('committer-time ')) at.when = new Date(Number(line.slice(15)) * 1000).toISOString().slice(0, 10);
    if (line.startsWith('summary ')) at.title = line.slice(8);
  }
  const where = (ns) => { const runs = []; for (const n of ns) { const r = runs.at(-1); if (r && r[1] === n - 1) r[1] = n; else runs.push([n, n]); } return runs.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(', '); };
  const say = [...changes.values()].map((c) => {
    if (/^0+$/.test(c.sha)) return `- lines ${where(c.lines)}: written now, not in any change yet`;
    let why = '';
    try { why = git(['show', '-s', '--format=%b', c.sha], root).split('\n').filter((l) => l.trim() && !PEOPLE.test(l)).join(' ').slice(0, 500); } catch { /* the title is enough */ }
    return `- lines ${where(c.lines)}: ${c.when} ${c.sha.slice(0, 8)} "${c.title}"${why ? `\n  ${why}` : ''}`;
  });
  return `=== where lines ${first}-${last} of ${file} come from ===\n${say.slice(0, 12).join('\n')}`;
}

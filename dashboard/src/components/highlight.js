/**
 * The words of a whole file, by kind, line by line, for the editor. (`code.js` does one line at a time, for a diff.)
 *
 * It knows how each family of languages writes comments and text, and nothing else: enough to read by, in any
 * language, without a parser for each. Whatever it does not know stays plain, and no character is ever lost.
 */
import { tokenize } from './code.js';

const HASH = /^(py|pyi|rb|sh|bash|zsh|fish|ya?ml|toml|ini|cfg|conf|env|properties|tf|hcl|pl|pm|r|jl|exs?|nim|mk|ps1|psm1|cmake|gd|dockerfile|makefile|gemfile|rakefile|gitignore|dockerignore)$/;
const DASHES = /^(sql|lua|hs|elm|adb|ads|vhdl?)$/;
const MARKUP = /^(html?|xml|svg|vue|svelte|xhtml|xaml|csproj)$/;
const PROSE = /^(md|markdown|txt|text|log|csv|tsv|rst|adoc|patch|diff|lock|license|readme)$/;
const TICKS = /^([cm]?[jt]sx?|go|vue|svelte)$/; // where a text between backquotes goes on over many lines
const TOO_LONG = 200_000; // characters: over this the file is shown without colours

/** The kind of file: its extension, or its name when it has none. */
export const kindOf = (path = '') => { const name = path.split(/[\\/]/).at(-1).toLowerCase(); const dot = name.lastIndexOf('.'); return dot >= 0 ? name.slice(dot + 1) : name.replace(/^dockerfile.*/, 'dockerfile'); };

/** What starts a comment on one line, for the key that switches it. Null where a line cannot be a comment. */
export function commentMark(path) {
  const kind = kindOf(path);
  if (HASH.test(kind)) return '# ';
  if (DASHES.test(kind)) return '-- ';
  return MARKUP.test(kind) || PROSE.test(kind) || /^(json|css)$/.test(kind) ? null : '// ';
}

function grammarOf(kind) {
  const strings = [String.raw`"""[\s\S]*?"""|'''[\s\S]*?'''`, String.raw`"(?:[^"\\\n]|\\.)*"`, String.raw`'(?:[^'\\\n]|\\.)*'`];
  if (TICKS.test(kind)) strings.push('`(?:[^`\\\\]|\\\\[\\s\\S])*`');
  const comments = HASH.test(kind) ? [String.raw`#[^\n]*`]
    : DASHES.test(kind) ? [String.raw`--[^\n]*`, String.raw`\/\*[\s\S]*?\*\/`]
      : MARKUP.test(kind) ? [String.raw`<!--[\s\S]*?-->`]
        : [String.raw`\/\*[\s\S]*?\*\/`, ...(kind === 'css' ? [] : [String.raw`\/\/[^\n]*`]), ...(kind === 'php' ? [String.raw`#[^\n]*`] : [])];
  return new RegExp(`(${comments.join('|')})|(${strings.join('|')})`, 'g');
}

/** Tokens `{ t, v }` for each line of the file. */
export function colourLines(text, path = '') {
  const kind = kindOf(path);
  const lines = [[]];
  const put = (t, v) => {
    const parts = v.split('\n');
    parts.forEach((p, i) => { if (i) lines.push([]); if (p) lines.at(-1).push({ t, v: p }); });
  };
  if (PROSE.test(kind) || text.length > TOO_LONG) { put('plain', text); return lines; }
  const code = (v) => { // between a comment and the next: only words and numbers are left to tell apart
    v.split('\n').forEach((p, i) => { if (i) lines.push([]); if (p) lines.at(-1).push(...words(p)); });
  };
  let last = 0;
  for (const m of text.matchAll(grammarOf(kind))) {
    code(text.slice(last, m.index));
    put(m[1] !== undefined ? 'comment' : 'string', m[0]);
    last = m.index + m[0].length;
  }
  code(text.slice(last));
  return lines;
}

/** `tokenize` also looks for comments and texts: what it would call one here is a stray mark, and stays code. */
const words = (v) => (/[#"'`]|\/\/|--|\/\*/.test(v) ? v.split(/([#"'`]|\/\/|--|\/\*)/).flatMap((p, i) => (!p ? [] : i % 2 ? [{ t: 'plain', v: p }] : tokenize(p))) : tokenize(v));

/** The same tokens with the parts between `from` and `to` marked: `ranges` are of this line, in order. */
export function mark(tokens, ranges) {
  if (!ranges.length) return tokens;
  const out = [];
  let at = 0;
  for (const tk of tokens) {
    let i = 0;
    while (i < tk.v.length) {
      const here = at + i;
      const r = ranges.find((x) => x.to > here);
      const inside = !!r && r.from <= here;
      const end = Math.min(tk.v.length, inside ? r.to - at : r ? r.from - at : Infinity);
      out.push({ ...tk, v: tk.v.slice(i, end), ...(inside ? { hit: r.now ? 'now' : 'yes' } : {}) });
      i = end;
    }
    at += tk.v.length;
  }
  return out;
}

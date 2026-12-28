import fs from 'node:fs';
import path from 'node:path';

/**
 * THE SAME CODE, SOMEWHERE ELSE.
 *
 * A model writes from what it has read, and now and then it writes something it has read word for word. The search is on
 * the words of the code, not on its lines: spaces, line breaks and comments do not count, and neither does where it was
 * pasted. A piece is the same when at least `LEAST` words in a row are, and they are not twenty times the same one, as
 * in a table of numbers.
 *
 * It has no memory of its own and touches nothing else of ISL: it runs in a thread apart, because it reads every
 * library of the project.
 */
const FAMILY = {
  js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', ts: 'js', tsx: 'js', mts: 'js', cts: 'js', vue: 'js', svelte: 'js', py: 'py', go: 'go', rs: 'rs', rb: 'rb', php: 'php',
  java: 'jvm', kt: 'jvm', kts: 'jvm', scala: 'jvm', cs: 'cs', c: 'c', h: 'c', cc: 'c', cpp: 'c', cxx: 'c', hpp: 'c', hh: 'c', dart: 'dart', ex: 'ex', exs: 'ex', swift: 'swift', lua: 'lua',
};
export const familyOf = (file) => (/\.d\.[mc]?ts$|\.min\.|[.-]bundle\./i.test(file) ? null : FAMILY[/\.(\w+)$/.exec(file)?.[1]?.toLowerCase()] ?? null);

const WINDOW = 25; //  the words looked for together
const LEAST = 75; //   the words in a row that make a copy: seven or eight lines
const DISTINCT = 18; // of these, how many different ones
const BASE = 0x01000193;
const TOP = (() => { let p = 1; for (let i = 1; i < WINDOW; i++) p = Math.imul(p, BASE); return p; })();

const WORD = /[\p{L}_$][\p{L}\p{N}_$]*|\d[\w.]*|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[^\s\p{L}\p{N}_$]/gu;
const spaces = (m) => m.replace(/[^\n]/g, ' ');
const HASH_COMMENTS = new Set(['py', 'rb', 'ex']);
/** The code without its comments, with every line still where it was. */
function bare(text, family) {
  if (HASH_COMMENTS.has(family)) return text.replace(/(^|\s)#[^\n]*/g, spaces);
  return text.replace(/\/\*[\s\S]*?\*\//g, spaces).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, spaces);
}
function hashOf(word) {
  let h = 0x811c9dc5;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), BASE);
  return h | 0;
}

/** @returns {{words: Int32Array, lines: Int32Array}} a number for each word, and the line it is on */
export function wordsOf(text, family, firstLine = 1) {
  const words = [];
  const lines = [];
  let line = firstLine;
  let at = 0;
  const code = bare(text, family);
  for (const m of code.matchAll(WORD)) {
    for (; at < m.index; at++) if (code.charCodeAt(at) === 10) line++;
    words.push(hashOf(m[0]));
    lines.push(line);
  }
  return { words: Int32Array.from(words), lines: Int32Array.from(lines) };
}

const mixed = (h) => { let x = h; x = Math.imul(x ^ (x >>> 16), 0x45d9f3b); return x ^ (x >>> 15); };
/** Calls `each(at, hash)` for the windows worth keeping: one in eight, always the same ones, so two equal texts keep the same. */
function windows(words, each) {
  if (words.length < WINDOW) return;
  let h = 0;
  for (let i = 0; i < words.length; i++) {
    if (i >= WINDOW) h = (h - Math.imul(words[i - WINDOW], TOP)) | 0;
    h = (Math.imul(h, BASE) + words[i]) | 0;
    if (i >= WINDOW - 1) { const m = mixed(h); if ((m & 7) === 0) each(i - WINDOW + 1, m); }
  }
}

/**
 * What is looked for.
 * @param {{file:string, text:string, line?:number}[]} pieces  new code, `line` being the one its text begins at
 */
export function lookingFor(pieces) {
  const mine = [];
  const known = new Map(); // `family` → window → [piece, place]
  for (const { file, text, line = 1 } of pieces) {
    const family = familyOf(file);
    if (!family) continue;
    const piece = { file, family, ...wordsOf(text, family, line), best: [] };
    if (piece.words.length < LEAST) continue;
    const at = known.get(family) ?? known.set(family, new Map()).get(family);
    windows(piece.words, (i, h) => { const list = at.get(h) ?? at.set(h, []).get(h); if (list.length < 20) list.push([piece, i]); });
    mine.push(piece);
  }
  return { mine, known };
}

/** Reads one file of somebody else and keeps what is the same. `from` is what is said about it. */
export function compareWith({ known }, file, text, from) {
  const family = familyOf(file);
  const at = known.get(family);
  if (!at) return;
  const theirs = wordsOf(text, family);
  let done = 0; // up to here this file was already found to be the same
  windows(theirs.words, (j, h) => {
    if (j < done) return;
    for (const [piece, i] of at.get(h) ?? []) {
      let a = 0;
      while (i - a > 0 && j - a > 0 && piece.words[i - a - 1] === theirs.words[j - a - 1]) a++;
      let b = 0;
      while (i + b < piece.words.length && j + b < theirs.words.length && piece.words[i + b] === theirs.words[j + b]) b++;
      if (a + b < LEAST || new Set(piece.words.subarray(i - a, i + b)).size < DISTINCT) continue;
      done = Math.max(done, j + b);
      const found = { start: i - a, end: i + b, line: piece.lines[i - a], lastLine: piece.lines[i + b - 1], theirLine: theirs.lines[j - a], from };
      const same = piece.best.findIndex((x) => x.start < found.end && found.start < x.end);
      if (same < 0) piece.best.push(found);
      else if (piece.best[same].end - piece.best[same].start < b + a) piece.best[same] = found; // the longest one is the one it comes from
    }
  });
}

export const foundIn = ({ mine }) => mine.flatMap((p) => p.best.map(({ start, end, ...f }) => ({ file: p.file, words: end - start, ...f }))).sort((a, b) => b.words - a.words);

/* ------------------------------- the libraries ------------------------------ */

const NOT_THEIRS = new Set(['node_modules', '.git', 'dist-info', '__pycache__', 'test', 'tests', '__tests__', 'examples', 'docs']);
const LARGEST = 400_000;

/** Every file of code under a folder, without what the package brought from others. */
function* filesUnder(dir, families) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const at = path.join(dir, e.name);
    if (e.isDirectory()) { if (!NOT_THEIRS.has(e.name)) yield* filesUnder(at, families); } else if (e.isFile() && families.has(familyOf(e.name))) yield at;
  }
}

/**
 * @param {object} looking  see `lookingFor`
 * @param {{name:string, version:string, licence:string|null, ecosystem:string, folder?:string|null, files?:string[]}[]} packages
 * @returns {{found: object[], files: number, packages: number, cut: boolean}}  `cut`: there was more than could be read in the time given
 */
export function searchPackages(looking, packages, { mostMs = 60_000, now = Date.now } = {}) {
  const families = new Set(looking.known.keys());
  const until = now() + mostMs;
  let files = 0;
  let read = 0;
  let cut = false;
  for (const p of families.size ? packages : []) {
    if (!p.folder) continue; // not on this computer
    if (now() > until) { cut = true; break; }
    read++;
    for (const at of p.files ?? filesUnder(p.folder, families)) {
      if (now() > until) { cut = true; break; }
      if (!families.has(familyOf(at))) continue;
      let text;
      try { if (fs.statSync(at).size > LARGEST) continue; text = fs.readFileSync(at, 'utf8'); } catch { continue; }
      if (text.length > 5_000 && text.length / (text.split('\n').length) > 400) continue; // squeezed on a few lines by a program
      files++;
      compareWith(looking, at, text, { name: p.name, version: p.version, licence: p.licence, ecosystem: p.ecosystem, file: path.relative(p.folder, at).split(path.sep).join('/') });
    }
  }
  return { found: foundIn(looking), files, packages: read, cut };
}

import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../config.js';
import { covered, wordsOf } from '../core/similar.js';
import { offLimits } from '../core/offLimits.js';
import { asData } from '../core/untrusted.js';
import { db } from '../db.js';
import { languageOf } from '../languages.js';
import { outlineOf } from '../tools/codeTools.js';
import { blastRadius } from './blastRadius.js';
import { unitsOf } from './codeUnits.js';
import { surfaceOfFile } from './regression.js';

/**
 * THE CODE A PLAN IS ABOUT, for the one who writes the plan and the one who checks it.
 *
 * A name, a path and a number of branches are not enough to write steps that leave nothing to guess: the steps were
 * guesses themselves, and the first surprise came when the change was half done. So a function comes with its text and
 * with who uses it, and a feature with the outline of the files that talk about the same things.
 */
const ONE = 5000; // characters for one candidate
const ALL = 36_000; // and for the whole plan: about a third of what the smallest usual model can read

/** What a plan may show is what an agent may open: the names come from the backlog, and anybody can write there. */
const sourceOf = (rel) => { if (offLimits(REPO_ROOT, rel)) return null; try { const t = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8'); return t.length > 1_500_000 ? null : t.replace(/\r?\n$/, ''); } catch { return null; } };
const numbered = (lines, from) => lines.map((l, i) => `${String(from + i).padStart(4)}  ${l.replace(/\r$/, '').slice(0, 220)}`).join('\n');
const fits = (text, most) => (text.length <= most ? text : `${text.slice(0, text.lastIndexOf('\n', most))}\n      […]`);

/** One function, from its first comment line to where the next one begins. */
export function functionText(rel, name, most = ONE) {
  const src = sourceOf(rel);
  if (src === null) return null;
  const lines = src.split('\n');
  const units = unitsOf(src, languageOf(rel)).filter((u) => u.kind !== 'class');
  const at = units.findIndex((u) => u.name === name);
  if (at < 0) return null;
  const start = units[at].startLine;
  const next = units[at + 1]?.startLine ?? lines.length + 1;
  // What follows a function may be a hundred lines of something else: it ends where its first column comes back.
  const depth = /^\s*/.exec(lines[start - 1])[0].length;
  let end = next - 1;
  for (let i = start; i < end; i++) {
    if (/^\s*[})\]]+[;,)]*\s*$/.test(lines[i]) && /^\s*/.exec(lines[i])[0].length === depth) { end = i + 1; break; }
  }
  let from = start;
  while (from > 1 && start - from < 12 && /^\s*(?:\/\/|\/?\*|#|@|--)/.test(lines[from - 2])) from--;
  return fits(numbered(lines.slice(from - 1, end), from), most);
}

/** The files that speak of the same things as a sentence, by the names of what they declare. */
export function filesAbout(text, { limit = 3 } = {}) {
  const wanted = wordsOf(text);
  if (wanted.size < 1) return [];
  const words = new Map();
  let rows = [];
  try { rows = db.prepare('SELECT path, name FROM functions').all(); } catch { return []; }
  for (const { path: file, name } of rows) {
    if (!words.has(file)) words.set(file, wordsOf(file.replace(/\.[^.]+$/, '')));
    for (const w of wordsOf(name)) words.get(file).add(w);
  }
  // A word that is everywhere (the name of the product) points nowhere.
  const spread = new Map();
  for (const set of words.values()) for (const w of set) if (wanted.has(w)) spread.set(w, (spread.get(w) || 0) + 1);
  return [...words].map(([file, set]) => ({ file, score: [...wanted].reduce((n, w) => n + (set.has(w) ? 1 / spread.get(w) : 0), 0) + covered(wanted, set) * 0.1 }))
    .filter((f) => f.score > 0.15).sort((a, b) => b.score - a.score || a.file.localeCompare(b.file)).slice(0, limit).map((f) => f.file);
}

/** The files a text names, among those that are there. */
export function filesNamedIn(text) {
  const out = [];
  for (const [m] of String(text || '').matchAll(/[\w@.-]+(?:\/[\w@.()[\]-]+)+\.\w+|\b[\w-]+\.[A-Za-z]{1,6}\b/g)) {
    if (!out.includes(m) && !m.split('/').includes('..') && languageOf(m) && !offLimits(REPO_ROOT, m) && fs.existsSync(path.join(REPO_ROOT, m))) out.push(m);
  }
  return out;
}

const usedBy = (rel) => {
  const b = blastRadius(rel);
  return [
    b.dependents.length && `used by ${b.dependents.slice(0, 6).join(', ')}${b.dependentCount > 6 ? ` and ${b.dependentCount - 6} more` : ''}`,
    b.tests.length && `tested in ${b.tests.slice(0, 3).join(', ')}`,
  ].filter(Boolean).join(' · ') || 'no other file uses it';
};

/** What to read about one candidate (or one task), as text. Empty when there is nothing to show. */
export function codeAbout({ file = null, name = null, files = [], text = '' }, most = ONE) {
  if (file && name) {
    const body = functionText(file, name, most);
    if (body) return `${file} — ${name} (${usedBy(file)})\n${body}`;
  }
  const list = [...new Set([file, ...files, ...filesNamedIn(text)].filter(Boolean))];
  const look = (list.length ? list : filesAbout(text)).slice(0, 4);
  const parts = [];
  for (const rel of look) {
    const src = sourceOf(rel);
    if (src === null) continue;
    const lines = src.split('\n').length;
    const small = src.length < most / Math.max(1, look.length);
    const open = [...surfaceOfFile(rel, src)].slice(0, 12);
    parts.push(`${rel} (${lines} lines, ${usedBy(rel)})\n${small ? numbered(src.split('\n'), 1) : fits(outlineOf(rel, src), Math.floor(most / look.length))}${!small && open.length ? `\nIt offers: ${open.join(', ')}` : ''}`);
  }
  return fits(parts.join('\n\n'), most);
}

/** The code behind every candidate, between the marks that say it is data. */
export function readForPlan(candidates) {
  const most = Math.max(1200, Math.min(ONE, Math.floor(ALL / Math.max(1, candidates.length))));
  const parts = candidates.map((c) => {
    let said = '';
    try {
      const name = String(c.target || '').includes('#') ? c.target.split('#').pop() : null;
      said = codeAbout(c.file ? { file: c.file, name } : { text: `${c.target} ${c.why}` }, most);
    } catch { /* a file that cannot be read is planned without its text */ }
    return said && `[${c.ref}]\n${said}`;
  }).filter(Boolean);
  return parts.length ? asData(parts.join('\n\n'), 'code of the candidates') : '';
}

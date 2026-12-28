import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { REPO_ROOT } from '../config.js';
import { licenceKind } from '../core/licences.js';
import { gitBin } from '../core/resolveBin.js';
import { getSetting, setSetting } from '../db.js';
import { familyOf } from './copiedSearch.js';

/**
 * CODE THAT SOMEBODY ELSE WROTE.
 *
 * Copying a function from a library is allowed or not depending on its licence, and it always asks for something: to
 * keep the notice, or to publish the rest under the same licence. A model does not say when it does it. So the lines a
 * change adds are looked for in every library installed for this project, and the marks a copy leaves are read: the
 * licence at the top of a file, the copyright of somebody else, the address of an answer on the web.
 *
 *   off       it is not looked for
 *   advisory  what is found is written in the run; a person decides when the licence asks for something serious
 *   enforce   the change is refused in that case
 *
 * What it cannot see: code of a project that is not installed here. A public index of the code of the world would find
 * more, and would have to be sent the code.
 */
export const COPIED_MODES = ['off', 'advisory', 'enforce'];
export const copiedMode = () => { const m = getSetting('copiedCode.mode', 'advisory'); return COPIED_MODES.includes(m) ? m : 'advisory'; };
export function setCopiedMode(mode) {
  if (!COPIED_MODES.includes(mode)) throw Object.assign(new Error('mode must be off, advisory or enforce'), { status: 400 });
  setSetting('copiedCode.mode', mode);
  return mode;
}

/** The blocks of lines a change adds, and the files as they were where it takes something away. */
export function piecesOf(diff) {
  const added = [];
  const removed = [];
  let file = null;
  let old = null;
  let line = 0;
  let block = null;
  for (const raw of String(diff || '').split(/\r?\n/)) {
    if (raw.startsWith('--- ')) { old = raw.slice(4).replace(/\t.*$/, '').replace(/^[ab]\//, ''); block = null; continue; }
    if (raw.startsWith('+++ ')) { const p = raw.slice(4).replace(/\t.*$/, ''); file = p === '/dev/null' ? null : p.replace(/^[ab]\//, ''); block = null; continue; }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(raw);
    if (hunk) { line = Number(hunk[1]); block = null; continue; }
    if (raw.startsWith('+') && file) {
      if (!block) added.push(block = { file, line, text: '' });
      block.text += `${raw.slice(1)}\n`;
      line++;
    } else if (raw.startsWith('-')) {
      const name = old === '/dev/null' ? file : old;
      const last = removed.at(-1);
      if (last?.file === name) last.text += `${raw.slice(1)}\n`; else if (name) removed.push({ file: name, text: `${raw.slice(1)}\n` });
    } else if (raw.startsWith(' ') || raw === '') { line++; block = null; }
  }
  return { added, removed };
}

/* ----------------------------- the marks of a copy ----------------------------- */

const SPDX = /SPDX-License-Identifier:\s*([\w.+() -]+?)\s*(?:\*\/|-->|$)/;
const COPYRIGHT = /(?:copyright|\u00a9)\s*(?:\(c\)|\u00a9)?\s*(?:\d{4}(?:\s*[-\u2013,]\s*(?:\d{4}|present))*,?\s+)(?:by\s+)?([\p{L}][\p{L}\p{N} .,&'-]{2,60})/iu;
const ADDRESS = /https?:\/\/(?:www\.)?(stackoverflow\.com\/(?:a|q|questions)\/\d+|[\w-]+\.stackexchange\.com\/(?:a|q|questions)\/\d+|gist\.github\.com\/[\w-]+\/\w+|github\.com\/[\w.-]+\/[\w.-]+\/blob\/[^\s'"`)>]+)/i;

/** Is this in the project already? Then this change did not bring it. */
function known(text, root) {
  try { execFileSync(gitBin(), ['grep', '-q', '-I', '-F', '-e', text, 'HEAD'], { cwd: root, stdio: 'ignore', windowsHide: true, timeout: 20_000 }); return true; } catch { return false; }
}
function marksIn(added, root) {
  const out = [];
  const seen = new Map();
  const before = (text) => { if (!seen.has(text)) seen.set(text, known(text, root)); return seen.get(text); };
  for (const { file, line, text } of added) {
    if (!familyOf(file)) continue; // the notices in a document are often a list of the libraries
    text.split('\n').forEach((l, i) => {
      if (out.length >= 50 || l.length > 500) return;
      const at = { file, line: line + i };
      const licence = SPDX.exec(l)?.[1]?.trim();
      if (licence) { if (!before(`SPDX-License-Identifier: ${licence}`)) out.push({ ...at, what: 'licence', text: licence, kind: licenceKind(licence) }); return; }
      const holder = COPYRIGHT.exec(l)?.[1]?.replace(/[\s.,]*all rights reserved.*$/i, '').replace(/[\s.,]+$/, '');
      if (holder && !before(holder)) out.push({ ...at, what: 'copyright', text: holder, kind: 'unknown' });
      const address = ADDRESS.exec(l)?.[1];
      // What is written on Stack Overflow is under CC BY-SA, which asks to be kept.
      if (address && !before(address)) out.push({ ...at, what: 'address', text: address, kind: /^(?:stackoverflow|[\w-]+\.stackexchange)/i.test(address) ? 'copyleft' : 'unknown' });
    });
  }
  return out;
}

/* ----------------------------------- the search ----------------------------------- */

let running = 0;
function search(data) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./copiedWorker.js', import.meta.url), { workerData: data, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    const timer = setTimeout(() => { w.terminate(); reject(new Error('it took too long')); }, data.mostMs + 30_000);
    w.once('message', resolve);
    w.once('error', reject);
    w.once('exit', () => { clearTimeout(timer); reject(new Error('the search stopped')); });
  });
}
const withKind = (found) => found.slice(0, 100).map((f) => ({ file: f.file, line: f.line, lastLine: f.lastLine, words: f.words, from: { ...f.from, line: f.theirLine, kind: licenceKind(f.from.licence) } }));

/** What is asked of a person, in one sentence, or null. */
function serious({ found, marks }) {
  const all = [...found.map((f) => ({ file: f.file, kind: f.from.kind, what: [f.from.name, f.from.licence].filter(Boolean).join(', ') })), ...marks.map((m) => ({ file: m.file, kind: m.kind, what: m.text }))].filter((x) => x.kind !== 'permissive');
  if (!all.length) return null;
  return `code of somebody else: ${all.slice(0, 3).map((x) => `${x.file} (${x.what})`).join(', ')}${all.length > 3 ? ` +${all.length - 3}` : ''}`;
}

/**
 * @param {string} diff  @param {{sandbox?: string, root?: string, home?: string, mostMs?: number}} where  `root`: the project as it is installed
 * @returns {Promise<{checked:boolean, reason?:string, found:object[], marks:object[], packages:number, files:number, cut:boolean, serious:string|null}>}
 */
export async function checkCopied(diff, { sandbox = REPO_ROOT, root = REPO_ROOT, home, mostMs = 45_000 } = {}) {
  const { added, removed } = piecesOf(diff);
  const marks = marksIn(added, sandbox);
  try {
    const { found, packages, files, cut } = await search({ pieces: added, before: removed, root, home, mostMs });
    const result = { checked: true, found: withKind(found), marks, packages, files, cut };
    return { ...result, serious: serious(result) };
  } catch (err) {
    return { checked: false, reason: err.message, found: [], marks, packages: 0, files: 0, cut: false, serious: serious({ found: [], marks }) };
  }
}

const NOT_WRITTEN_HERE = /(^|\/)(node_modules|vendor|third_party|dist|build|coverage)\//;
/** The whole project, when somebody asks: what was there before ISL arrived. */
export async function copiedInProject({ root = REPO_ROOT, home, mostMs = 60_000 } = {}) {
  if (running) throw Object.assign(new Error('It is searching already.'), { status: 409 });
  running++;
  try {
    const files = execFileSync(gitBin(), ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true }).split('\0').filter((f) => f && familyOf(f) && !NOT_WRITTEN_HERE.test(f));
    const pieces = files.slice(0, 20_000).flatMap((file) => { try { const at = path.join(root, file); return fs.statSync(at).size > 400_000 ? [] : [{ file, text: fs.readFileSync(at, 'utf8') }]; } catch { return []; } });
    const { found, ...read } = await search({ pieces, root, home, mostMs });
    return { total: found.length, found: withKind(found), searched: pieces.length, packages: read.packages, files: read.files, cut: read.cut, scannedAt: Date.now() };
  } finally { running--; }
}

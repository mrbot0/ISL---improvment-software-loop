import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listOfLibraries } from '../core/dependencyManifests.js';
import { isSecret } from '../core/offLimits.js';
import { gitBin } from '../core/resolveBin.js';
import { newer } from '../iteration/libraryNews.js';
import { parseCheckAll } from '../iteration/langRunners.js';
import { gitAsync, run } from '../sandbox/worktree.js';
import { lookupAllowed } from './depScan.js';

/**
 * TWO VERSIONS OF THE SAME LINES.
 *
 * What a rule can settle is settled by a rule: two libraries added to the same list, the list a package manager writes,
 * the names two people imported in the same place. For the rest a model is asked, one conflict at a time, and it only
 * writes the lines that are in conflict: it cannot touch the others, because it never gives back a whole file. What
 * nobody can settle is left to a person, and then nothing of the merge is kept.
 *
 * `ours` is the work of the agents, `theirs` what is new on the other side.
 */
const SIZE = 67; // of the marks git writes around a conflict, or more when the file has lines like these of its own
const MOST_FILES = 30, MOST_PLACES = 60, LONGEST = 300; // lines on one side of one place
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const raw = (args, cwd, input) => execFileSync(gitBin(), args, { cwd, input, maxBuffer: 64 << 20, windowsHide: true, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });

/** The files git could not join: for each one what there was before, here and there. */
async function inConflict(dir) {
  const files = new Map();
  for (const line of (await gitAsync(['ls-files', '-u', '-z'], dir)).split('\0').filter(Boolean)) {
    const [, mode, sha, stage, file] = /^(\d+) (\w+) (\d)\t([\s\S]+)$/.exec(line);
    if (!files.has(file)) files.set(file, {});
    files.get(file)[['', 'base', 'ours', 'theirs'][stage]] = { mode, sha };
  }
  return files;
}

/** The text of a side, or null when it is not text ISL can write again as it was. */
function textOf(dir, side) {
  if (!side) return '';
  const bytes = raw(['cat-file', 'blob', side.sha], dir);
  const text = bytes.toString('utf8');
  return bytes.includes(0) || !Buffer.from(text, 'utf8').equals(bytes) ? null : text;
}

/** The decision, as git has to keep it: no filter of this computer passes over it. */
function keep(dir, file, side, text) {
  const sha = raw(['hash-object', '-w', '--stdin'], dir, text).toString().trim();
  raw(['update-index', '--add', '--cacheinfo', `${side.mode},${sha},${file}`], dir);
  raw(['checkout-index', '-f', '--', file], dir);
}

/* ------------------------------------ the places ------------------------------------ */

const linesOf = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** The file in pieces: what is agreed as text, and each conflict with its three versions. */
async function piecesOf({ base, ours, theirs }) {
  let size = SIZE;
  while ([base, ours, theirs].some((t) => new RegExp(`^([<|=>])\\1{${size - 1}}(?!\\1)`, 'm').test(t))) size++;
  const at = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'isl-merge-'));
  let text;
  try {
    const files = Object.entries({ ours, base, theirs }).map(([name, t]) => { const f = path.join(at, name); fs.writeFileSync(f, t); return f; });
    text = await gitAsync(['merge-file', '-p', '--diff3', `--marker-size=${size}`, ...files], at).catch((err) => { if (err.status > 0 && err.status < 128) return err.stdout; throw err; });
  } finally { await fs.promises.rm(at, { recursive: true, force: true }).catch(() => {}); }
  const pieces = [];
  let to = null;
  for (const line of linesOf(text)) {
    const mark = /^(.)\1+/.exec(line)?.[0].length === size ? line[0] : null;
    if (mark === '<') { pieces.push({ ours: [], base: [], theirs: [] }); to = 'ours'; }
    else if (mark === '|' && to) to = 'base';
    else if (mark === '=' && to) to = 'theirs';
    else if (mark === '>' && to) to = null;
    else if (to) pieces.at(-1)[to].push(line);
    else if (pieces.at(-1)?.text) pieces.at(-1).text.push(line);
    else pieces.push({ text: [line] });
  }
  return pieces;
}
const joined = (pieces) => pieces.flatMap((p) => p.text ?? p.now).join('');

const IMPORT = /^\s*(?:import\s+[^;]*?\s+from\s+['"][^'"]+['"];?|import\s+['"][^'"]+['"];?|(?:const|let|var)\s+[^=]+=\s*require\(['"][^'"]+['"]\);?|from\s+\S+\s+import\s+[^()]+|import\s+[\w.*]+(?:\s+as\s+\w+)?;?|use\s+[\w\\:{}, ]+;|using\s+[\w.= ]+;|#include\s*[<"][^>"]+[>"])\s*$/;
const FROM = /from\s+['"]([^'"]+)['"]|require\(['"]([^'"]+)['"]\)|^\s*from\s+(\S+)\s+import|^\s*import\s+['"]?([\w./@-]+)/;
const whereFrom = (line) => FROM.exec(line)?.slice(1).find(Boolean) ?? line.trim();
/** Files where a line stands alone and its place does not count. */
const LOOSE = /(?:^|\/)(?:\.[a-z]+ignore|go\.sum)$/;

/** What both sides want, when each line stands alone: both additions, without what either of them took away. */
function union({ base, ours, theirs }) {
  const [b, o, t] = [base, ours, theirs].map((side) => side.map((l) => l.trimEnd()));
  const gone = new Set(b.filter((l) => !o.includes(l) || !t.includes(l)));
  return [...theirs, ...ours.filter((l) => !t.includes(l.trimEnd()))].filter((l) => !gone.has(l.trimEnd())).map((l) => (l.endsWith('\n') ? l : `${l}\n`));
}

/** A conflict no judgement is needed for, or null. */
function byRule(file, p) {
  const bare = (side) => side.map((l) => l.trimEnd()).join('\n');
  if (bare(p.ours) === bare(p.theirs)) return { now: p.theirs, how: 'the two sides say the same thing' };
  if (LOOSE.test(file)) return { now: union(p), how: 'the lines of both sides' };
  if (![...p.ours, ...p.theirs, ...p.base].every((l) => !l.trim() || IMPORT.test(l))) return null;
  const now = union(p);
  const places = now.filter((l) => l.trim()).map(whereFrom);
  return new Set(places).size === places.length ? { now, how: 'the imports of both sides' } : null; // two lines for the same module need somebody to join them
}

/* --------------------------------- the lists of libraries --------------------------------- */

const LISTS = new Set(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'require', 'require-dev', 'resolutions', 'overrides', 'engines']);
const VERSION = /^([\^~]|>=|)\s*v?\d+(?:\.\d+){0,2}$/;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const sorted = (keys) => keys.every((k, i) => !i || keys[i - 1] <= k);

/** Three versions of an object as one, or null when the same thing was changed in two ways. */
function mergeObjects(base, ours, theirs, chose, within = '') {
  const out = {};
  const keys = [...Object.keys(theirs), ...Object.keys(ours).filter((k) => !Object.hasOwn(theirs, k))];
  if (sorted(Object.keys(theirs)) && sorted(Object.keys(ours))) keys.sort((a, b) => (a < b ? -1 : 1));
  for (const k of keys) {
    const [b, o, t] = [base, ours, theirs].map((x) => (Object.hasOwn(x, k) ? x[k] : undefined));
    let v;
    if (same(o, t) || same(b, o)) v = t;
    else if (same(b, t)) v = o;
    else if (isObject(o) && isObject(t)) { v = mergeObjects(isObject(b) ? b : {}, o, t, chose, k); if (!v) return null; }
    else if ((LISTS.has(within) || k === 'version') && [o, t].every((x) => typeof x === 'string' && VERSION.test(x)) && VERSION.exec(o)[1] === VERSION.exec(t)[1]) {
      const bare = (x) => x.replace(/^\D+/, '');
      v = newer(bare(o), bare(t)) ? o : t;
      chose.push(`${k} ${v} instead of ${v === o ? t : o}`);
    } else return null;
    if (v !== undefined) Object.defineProperty(out, k, { value: v, enumerable: true, configurable: true, writable: true });
  }
  return out;
}

/** A file of JSON written the usual way, joined by what it says and not by its lines. */
function mergeJson({ base, ours, theirs }) {
  try {
    const read = [base || '{}', ours, theirs].map((t) => JSON.parse(t));
    if (!read.every(isObject)) return null;
    const eol = theirs.includes('\r\n') ? '\r\n' : '\n';
    const indent = /^\{\r?\n([ \t]+)"/.exec(theirs)?.[1];
    const write = (v) => JSON.stringify(v, null, indent);
    if (!indent || ![[ours, read[1]], [theirs, read[2]]].every(([text, v]) => text.replace(/\r\n/g, '\n').trimEnd() === write(v))) return null;
    const chose = [];
    const v = mergeObjects(...read, chose);
    return v && { text: `${write(v)}${/\n$/.test(theirs) ? '\n' : ''}`.replaceAll('\n', eol), how: chose.length ? `the newer of two versions: ${chose.join(', ')}` : 'what both sides added' };
  } catch { return null; }
}

/** The list a package manager writes is never joined by hand: it follows from the one people write. */
async function lockFile(dir, file, sides, { signal }) {
  const folder = path.posix.dirname(file);
  const lists = async (from, to = '--cached') => (await gitAsync(['diff', '--name-only', '--no-renames', '-z', ...(to === '--cached' ? [to, from] : [from, to])], dir)).split('\0').filter((f) => f && listOfLibraries(f) === 'manifest' && (folder === '.' || f.startsWith(`${folder}/`)));
  // Where nobody else changed what people write, the list of that side is already the right one.
  for (const [side, commit] of [['theirs', 'MERGE_HEAD'], ['ours', 'HEAD']]) {
    if (sides[side] && !(await lists(commit)).length) {
      const other = side === 'theirs' ? 'HEAD' : 'MERGE_HEAD';
      const before = (await gitAsync(['merge-base', 'HEAD', 'MERGE_HEAD'], dir)).trim().split('\n')[0];
      const alone = !(await lists(before, other)).length; // something was updated in this list only
      keep(dir, file, sides[side], raw(['cat-file', 'blob', sides[side].sha], dir));
      return { how: alone ? `the one of ${side === 'theirs' ? 'the main branch' : 'the agents'}: what the other side had updated in this list alone has to be updated again` : 'the one that goes with the libraries as they are now' };
    }
  }
  if (!/(?:^|\/)(?:package-lock|npm-shrinkwrap)\.json$/.test(file) || !sides.theirs) return { why: 'the list of the installed libraries has to be written again: install them and commit it' };
  if (!lookupAllowed()) return { why: 'the list of the installed libraries has to be written again, and asking the registries is switched off' };
  keep(dir, file, sides.theirs, raw(['cat-file', 'blob', sides.theirs.sha], dir));
  signal?.throwIfAborted();
  const made = await run('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: path.join(dir, folder), timeoutMs: 240_000 });
  if (made.exitCode !== 0) return { why: 'npm could not write the list of the installed libraries again' };
  await gitAsync(['add', '--', file], dir);
  return { how: 'written again by npm' };
}

/* ------------------------------------ all of them ------------------------------------ */

const ADDED = 3; // letters: a bracket or a comma says nothing about who wrote it
/** Whether the answer left out everything one of the two sides had added. */
function leavesOut(p, now) {
  const has = new Set(now.map((l) => l.trim()));
  const base = new Set(p.base.map((l) => l.trim()));
  return ['ours', 'theirs'].find((side) => {
    const added = p[side].map((l) => l.trim()).filter((l) => l.length > ADDED && !base.has(l));
    return added.length && !added.some((l) => has.has(l));
  }) ?? null;
}

async function oneFile(dir, file, sides, { ask, budget }) {
  if (!sides.ours || !sides.theirs) return { why: 'one side deleted it and the other changed it' };
  if (![sides.base, sides.ours, sides.theirs].every((s) => !s || /^100/.test(s.mode))) return { why: 'it is a link or another repository' };
  const text = { base: textOf(dir, sides.base), ours: textOf(dir, sides.ours), theirs: textOf(dir, sides.theirs) };
  if (Object.values(text).includes(null)) return { why: 'it is not a text' };
  const whole = /\.json$/i.test(file) ? mergeJson(text) : null;
  if (whole) { keep(dir, file, sides.theirs, whole.text); return { how: whole.how, by: 'rule' }; }

  const pieces = await piecesOf(text);
  const how = [];
  const open = [];
  for (const p of pieces.filter((x) => !x.text)) {
    const ruled = byRule(file, p);
    if (ruled) { p.now = ruled.now; how.push(ruled.how); } else open.push(p);
  }
  budget.places += open.length;
  if (open.some((p) => p.ours.length > LONGEST || p.theirs.length > LONGEST) || budget.places > MOST_PLACES) return { why: 'too much of it was changed on both sides' };
  if (open.length && isSecret(file)) return { why: 'it may hold secrets, and no model reads it' };
  if (open.length && !ask) return { why: 'the same lines were changed in two ways' };
  if (!open.length) { keep(dir, file, sides.theirs, joined(pieces)); return { how: [...new Set(how)].join('; '), by: 'rule' }; }

  // What is around each place, so that who decides sees where it is.
  const around = (p, step) => (pieces[pieces.indexOf(p) + step]?.text ?? []).slice(...(step < 0 ? [-25] : [0, 25])).join('');
  const places = open.map((p, i) => ({ n: i + 1, before: around(p, -1), after: around(p, 1), base: p.base.join(''), ours: p.ours.join(''), theirs: p.theirs.join('') }));
  const eol = /\r\n/.test(text.theirs) ? '\r\n' : '\n';
  for (let turn = 0, wrong = null; turn < 2; turn++) {
    const said = await ask({ file, places, wrong });
    const notes = [];
    wrong = null;
    for (const [i, p] of open.entries()) {
      const a = said?.find((x) => x.n === i + 1);
      if (!a || a.sure === false || typeof a.lines !== 'string') return { why: a?.why ? `the agent is not sure: ${a.why}` : 'the agent did not know how to join them' };
      if (/^(?:<{7}|\|{7}|>{7})(?: |$)/m.test(a.lines)) return { why: 'the agent left the marks of the conflict in it' };
      p.now = linesOf(a.lines.replace(/\r\n/g, '\n')).map((l) => `${l.replace(/\n$/, '')}${eol}`);
      const lost = leavesOut(p, p.now);
      if (lost) notes.push(lost === 'ours' ? 'only what was new on the other side was kept in one place' : 'only the work of the agents was kept in one place');
      if (a.why) notes.push(a.why);
    }
    keep(dir, file, sides.theirs, joined(pieces));
    const { issues } = await parseCheckAll(dir, [file]);
    if (!issues.length) return { how: [...new Set([...how, ...notes])].join('; ').slice(0, 1200) || 'the lines of both sides', by: 'model' };
    wrong = issues[0];
  }
  return { why: 'what the agent wrote does not compile' };
}

/**
 * Settles what git left in conflict in a checkout where a merge was begun. A file is either whole or not touched.
 * @param {string} dir
 * @param {object} [o]
 * @param {(c: {file: string, places: object[], wrong: string|null}) => Promise<{n: number, lines: string, why?: string, sure?: boolean}[]|null>} [o.ask]  who decides where no rule does
 * @returns {Promise<{solved: {file: string, how: string, by: 'rule'|'model'}[], left: {file: string, why: string}[]}>}
 */
export async function solveConflicts(dir, { ask = null, signal } = {}) {
  const files = await inConflict(dir);
  const solved = [], left = [];
  if (files.size > MOST_FILES) return { solved, left: [...files.keys()].map((file) => ({ file, why: 'too many files were changed on both sides' })) };
  const budget = { places: 0 };
  const locks = [...files].filter(([f]) => listOfLibraries(f) === 'lock' && !LOOSE.test(f));
  for (const [file, sides] of [...files].filter(([f]) => !locks.some(([l]) => l === f))) {
    signal?.throwIfAborted();
    const r = await oneFile(dir, file, sides, { ask, budget });
    if (r.why) left.push({ file, why: r.why }); else solved.push({ file, how: r.how, by: r.by });
  }
  for (const [file, sides] of locks) {
    const r = await lockFile(dir, file, sides, { signal });
    if (r.why) left.push({ file, why: r.why }); else solved.push({ file, how: r.how, by: 'rule' });
  }
  return { solved, left };
}

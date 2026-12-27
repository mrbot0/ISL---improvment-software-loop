import fs from 'node:fs';
import path from 'node:path';
import { getSetting, setSetting } from '../db.js';
import { isTestPath, projectsTouched } from '../core/projectRoots.js';
import { runSuite } from '../sandbox/runSuite.js';
import { judgedChangedLines } from './changedLines.js';
import { testCommandFor, toolMissing } from './langRunners.js';

/**
 * DOES A TEST NOTICE WHEN THE CODE IS WRONG?
 *
 * Coverage says that a line was run. A test that calls a function and checks nothing runs every line of it,
 * and passes whatever the function does. The only way to know is to break the code on purpose, in the copy
 * this change was made in, and see whether anything turns red: a `<` that becomes `>=`, an `and` that becomes
 * an `or`. Three small breaks on the lines the change wrote, one run of the tests each.
 *
 * It costs up to three runs of the suite, so it is skipped when one run is slow, and says so. The file is
 * put back as it was after every break, whatever happens.
 */

export const MODES = ['off', 'advisory', 'enforce'];
const MUTANTS = 3;
const SLOW_MS = 60_000; //     a suite slower than this is not run three more times
const BUDGET_MS = 180_000; //  and all of it together never takes longer than this

export function mutationMode() {
  const v = String(getSetting('mutationCheck.mode', 'advisory'));
  return MODES.includes(v) ? v : 'advisory';
}
export function setMutationMode(mode) {
  if (!MODES.includes(mode)) throw new Error(`unknown mode: ${mode}`);
  setSetting('mutationCheck.mode', mode);
  return mode;
}

/** `[what, instead, how much a test should care]`. Only changes that leave the file valid in every language they are used in. */
const BREAKS = [
  [/===/, '!==', 3], [/!==/, '===', 3], [/(?<![=!<>])==(?!=)/, '!=', 3], [/!=(?!=)/, '==', 3],
  [/(?<=\s)<=(?=\s)/, '>', 3], [/(?<=\s)>=(?=\s)/, '<', 3], [/(?<=\s)<(?=\s)/, '>=', 3], [/(?<=\s)>(?=\s)/, '<=', 3],
  [/&&/, '||', 2], [/\|\|/, '&&', 2], [/(?<=\s)and(?=\s)/, 'or', 2, /\.(py|rb)$/], [/(?<=\s)or(?=\s)/, 'and', 2, /\.(py|rb)$/],
  [/\btrue\b/, 'false', 1], [/\bfalse\b/, 'true', 1], [/\bTrue\b/, 'False', 1], [/\bFalse\b/, 'True', 1],
  [/(?<=[\w)]\s)-(?=\s[\w(])/, '+', 1], [/(?<=[\w)]\s)\*(?=\s[\w(])/, '+', 1],
  // A `+` may join two texts: where the types are checked before running, taking it away does not compile.
  [/(?<=[\w)]\s)\+(?=\s[\w(])/, '-', 1, /\.([cm]?jsx?|py|rb|php)$/],
];
const NOT_CODE = /^\s*(\/\/|#|\*|\/\*|import\b|from\b|use\b|using\b|package\b|require\b|@|<\/?\w)|\b(console\.|logger?\.|log\.|print\(|fmt\.Print|throw |raise |assert)/i;

/** The line with its strings and trailing comment blanked, same length: a break must fall on code. */
const codeOnly = (line) => line
  .replace(/(["'`])(?:\\.|(?!\1).)*\1/g, (s) => s[0] + ' '.repeat(Math.max(0, s.length - 2)) + s[0])
  .replace(/\s(?:\/\/|#).*$/, (c) => ' '.repeat(c.length));

/** The best way to break one line, or null. */
export function breakLine(file, line) {
  if (NOT_CODE.test(line)) return null;
  const code = codeOnly(line);
  for (const [what, instead, weight, only] of BREAKS) {
    if (only && !only.test(file)) continue;
    const at = code.search(what);
    if (at < 0) continue;
    const from = what.exec(code)[0];
    return { text: line.slice(0, at) + instead + line.slice(at + from.length), from, to: instead, weight };
  }
  return null;
}

/**
 * May this file be broken for a moment? Only a file of this copy. A test names what it imports, and
 * `../../..` or a linked `node_modules` would lead out of the copy, into the code somebody is using.
 */
function ownFile(root, file) {
  if (/(^|\/)(\.\.|node_modules)(\/|$)/.test(file) || path.isAbsolute(file)) return false;
  try {
    const abs = path.join(root, file);
    if (!fs.lstatSync(abs).isFile()) return false;
    const inside = path.relative(fs.realpathSync(root), fs.realpathSync(abs));
    return inside.split(path.sep).join('/') === path.posix.normalize(file);
  } catch {
    return false;
  }
}

const readLines = (root, file) => { try { return ownFile(root, file) ? fs.readFileSync(path.join(root, file), 'utf8').split('\n') : []; } catch { return []; } };

/** The source files a test is about, by what it imports. For a change that only writes tests. */
function testedBy(root, tests) {
  const out = new Set();
  for (const t of tests) {
    const src = readLines(root, t).join('\n');
    const dir = path.posix.dirname(t);
    for (const m of src.matchAll(/(?:from|import|require)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const base = path.posix.normalize(`${dir}/${m[1]}`);
      const hit = [base, ...['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '/index.js', '/index.ts'].map((e) => base.replace(/\.js$/, '') + e)].find((f) => ownFile(root, f));
      if (hit) out.add(hit);
    }
    for (const m of src.matchAll(/^\s*from\s+([\w.]+)\s+import|^\s*import\s+([\w.]+)/gm)) {
      const rel = `${(m[1] || m[2]).replace(/^\.+/, '').replace(/\./g, '/')}.py`;
      for (const at of ['', `${dir}/`, `${path.posix.dirname(dir)}/`]) {
        const f = path.posix.normalize(at + rel);
        if (ownFile(root, f)) { out.add(f); break; }
      }
    }
  }
  return [...out].filter((f) => !isTestPath(f)).slice(0, 6);
}

/** Where to break: the lines a test should care about most first, not all in one file. */
export function chooseBreaks(root, diff, changed) {
  let where = judgedChangedLines(diff);
  if (!where.length) where = testedBy(root, changed.filter(isTestPath)).map((file) => ({ file, lines: readLines(root, file).map((_, i) => i + 1) }));
  const perFile = where.map(({ file, lines }) => {
    const src = readLines(root, file);
    return lines.map((n) => ({ file, line: n, ...breakLine(file, src[n - 1] ?? '') })).filter((b) => b.text != null).sort((a, b) => b.weight - a.weight);
  }).filter((l) => l.length);
  const out = [];
  for (let i = 0; out.length < MUTANTS && perFile.some((l) => l.length > i); i++) for (const l of perFile) if (l[i] && out.length < MUTANTS) out.push(l[i]);
  return out;
}

/**
 * @param {object} o
 * @param {Array}  o.results   what the test grader found: only suites that ran and passed can notice anything
 * @returns {Promise<{checked:boolean, reason?:string, tried:number, noticed:number, missed:Array<{file,line,from,to}>}>}
 */
export async function mutationCheck({ root, diff, changed = [], results = [], signal, run = runSuite, now = Date.now }) {
  const not = (reason) => ({ checked: false, reason, tried: 0, noticed: 0, missed: [] });
  const green = results.filter((r) => r.ok && !r.skipped && !r.flaky && !r.excused);
  if (!green.length) return not('no suite passed cleanly, so there is nothing to compare with');
  const breaks = chooseBreaks(root, diff, changed);
  if (!breaks.length) return not('the change has no line that can be broken in a simple way');

  const started = now();
  const missed = [];
  let tried = 0;
  let why = '';
  for (const b of breaks) {
    if (signal?.aborted) throw new Error('interrupted');
    if (!ownFile(root, b.file)) { why = 'the change has no line that can be broken in a simple way'; continue; }
    // Every suite that looks at this file; the first that turns red has noticed.
    const suites = projectsTouched(root, [b.file]).filter((d) => green.some((g) => g.project === d)).map((d) => ({ suite: testCommandFor(root, d), ms: green.find((g) => g.project === d).ms }));
    if (!suites.length) { why = 'no suite looks at the changed files'; continue; }
    const cost = suites.reduce((n, s) => n + (s.ms || 0), 0);
    if (cost > SLOW_MS || now() - started + cost > BUDGET_MS) { why = `the tests are too slow to be run again for this (${Math.round(cost / 1000)}s each time)`; continue; }

    const abs = path.join(root, b.file);
    const before = fs.readFileSync(abs);
    const lines = before.toString('utf8').split('\n');
    lines[b.line - 1] = b.text;
    let noticed = false;
    try {
      fs.writeFileSync(abs, lines.join('\n'));
      for (const { suite, ms } of suites) {
        // A break can turn a loop into one that never ends. That is noticed too, and must not take five minutes.
        const res = await run(root, suite, { timeoutMs: Math.max(20_000, (ms || 0) * 3) });
        if (toolMissing(res)) return not('the tests could not be started again');
        if (res.exitCode !== 0) { noticed = true; break; }
      }
    } finally {
      fs.writeFileSync(abs, before);
    }
    tried++;
    if (!noticed) missed.push({ file: b.file, line: b.line, from: b.from, to: b.to });
  }
  return tried ? { checked: true, tried, noticed: tried - missed.length, missed } : not(why);
}

/** Refused only when nothing at all was noticed, at least twice: one line may really make no difference. */
export const mutationVeto = (r) => r.checked && r.tried >= 2 && r.noticed === 0;

export const sayMutation = (r) => (r.checked
  ? `the tests noticed ${r.noticed} of ${r.tried} mistakes put in the code on purpose`
  : `not tried: ${r.reason}`);

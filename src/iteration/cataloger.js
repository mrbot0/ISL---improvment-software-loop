import fs from 'node:fs';
import path from 'node:path';
import { CODE_DIRS, REPO_ROOT } from '../config.js';
import { GENERATED_DIRS, isTestPath } from '../core/projectRoots.js';
import { languageOf } from '../languages.js';
import { countFunctionsByStatus, forgetGoneFunctions, upsertFunction } from '../db_iteration.js';
import { log } from '../logger.js';
import { hasUnits, unitsOf } from './codeUnits.js';

/**
 * Builds the code inventory that drives what the planner improves, in every language `codeUnits.js`
 * reads. Deliberately a regex/heuristic scan, not a full AST parse: it must run in a second or two
 * over the whole repo every iteration, and never throw on a file it doesn't fully understand.
 * Precision matters less than having a stable, ranked list of the heaviest code units.
 */

/**
 * Files that contain code but are not code worth *improving*. Seed scripts, mock
 * fixtures and generated data are full of one-letter helpers and enormous literal
 * arrays; left in, they dominate the ranking on sheer size and the planner
 * cheerfully sends a specialist off to refactor a pile of fake listings.
 */
const SKIP = /\.min\.|(^|\/)(seed|mock|fixtures?|generated)[^/]*\.\w+$|(^|\/)(seeds?|mocks?|__mocks__|fixtures?|__generated__)\/|\.(pb|g|gen|generated)\.\w+$|_pb2(_grpc)?\.py$/i;

/** Every source file under `dir`, as paths from the root of the project. */
const walk = (dir, out = []) => {
  let entries;
  try {
    entries = fs.readdirSync(path.join(REPO_ROOT, dir), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) {
      if (!GENERATED_DIRS.has(e.name) && !e.name.startsWith('.')) walk(rel, out);
    } else if (hasUnits(languageOf(e.name)) && !SKIP.test(rel) && !isTestPath(rel)) {
      out.push(rel);
    }
  }
  return out;
};

/**
 * Identifiers so common that their name tells you nothing about what they are.
 * A unit called `handler` or `err` is a local, not a shared abstraction, and
 * counting every file that happens to mention it produces nonsense.
 */
const COMMON_IDENT = new Set([
  'err', 'error', 'data', 'item', 'items', 'list', 'value', 'val', 'result', 'res', 'req', 'next',
  'ctx', 'cb', 'fn', 'args', 'opts', 'options', 'params', 'props', 'state', 'init', 'main', 'run',
  'get', 'set', 'add', 'remove', 'update', 'create', 'handler', 'callback', 'index', 'key', 'name',
  'type', 'id', 'idx', 'obj', 'arr', 'str', 'num', 'temp', 'tmp', 'test', 'noop', 'now', 'load',
]);

/**
 * @returns {Promise<{files:number, functions:number, summary:string, counts:object}>}
 */
export async function catalog({ logger = log.for('cataloger') } = {}) {
  // Read CODE_DIRS at call time — it is a live binding that is empty until a
  // project is activated, so capturing it at import would scan nothing.
  const files = [...new Set(CODE_DIRS.flatMap((d) => walk(d.split(path.sep).join('/'))))];
  logger.info?.(`scanning ${files.length} source file(s)`);

  // Pass 1: read every file once, extract units, and tokenise it into the set of
  // identifiers it uses. Reading hundreds of files is synchronous I/O, so we yield
  // to the event loop every so often — otherwise the whole server (HTTP + the live
  // WebSocket) freezes for the duration of the scan, and the dashboard shows
  // "connection lost" mid-iteration.
  const perFile = [];
  let read = 0;
  for (const rel of files) {
    let src;
    try {
      src = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    } catch {
      continue;
    }
    const units = unitsOf(src, languageOf(rel));
    const todos = (src.match(/TODO|FIXME|XXX|HACK/g) || []).length;
    // Every distinct identifier in the file — computed once, so fan-in becomes a set
    // lookup instead of a regex per candidate name per file.
    const idents = new Set(src.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) || []);
    perFile.push({ rel, units, loc: src.split('\n').length, todos, idents });
    if (++read % 40 === 0) await new Promise((r) => setImmediate(r));
  }

  /**
   * Fan-in: how many OTHER files reference this unit.
   *
   * Two traps here, both of which the naive version fell into.
   *
   * Correctness: "does any file contain this string?" ranks a local handler called
   * `onClick` as the most depended-upon code in the app. So only EXPORTED names count
   * (a non-export cannot be referenced cross-file at all), matched as whole words.
   *
   * Cost: testing every exported name against every file with a regex is
   * O(files × names) regex executions — hundreds of thousands of them — and it ran
   * synchronously at the top of every iteration, blocking the event loop for seconds.
   * Instead we build an inverted index from the identifier sets we already have:
   * one pass, O(total identifiers), no regex.
   */
  const exportDefiners = new Map(); // exported name → Set(files that define+export it)
  for (const f of perFile) {
    for (const u of f.units) {
      if (u.exported && !u.name.includes(' ') && !COMMON_IDENT.has(u.name)) {
        if (!exportDefiners.has(u.name)) exportDefiners.set(u.name, new Set());
        exportDefiners.get(u.name).add(f.rel);
      }
    }
  }

  const fanIn = new Map(); // exported name → count of OTHER files that reference it
  for (const f of perFile) {
    for (const name of exportDefiners.keys()) {
      if (exportDefiners.get(name).has(f.rel)) continue; // its own defining file isn't fan-in
      if (f.idents.has(name)) fanIn.set(name, (fanIn.get(name) || 0) + 1);
    }
  }

  let count = 0;
  for (const f of perFile) {
    const fileTodo = f.todos;
    for (const u of f.units) {
      // A non-exported unit keeps an honest zero.
      const units = u.exported ? (fanIn.get(u.name) ?? 0) : 0;
      // Weight favours complex, widely-referenced, TODO-laden, larger units.
      const weight = u.complexity * 6 + units * 10 + fileTodo * 8 + Math.min(40, Math.round(f.loc / 10));
      upsertFunction({
        path: f.rel,
        name: u.name,
        kind: u.kind,
        signature: u.signature,
        startLine: u.startLine,
        loc: f.loc,
        complexity: u.complexity,
        fanIn: units,
        todos: fileTodo,
        weight,
      });
      count++;
    }
  }

  // What was deleted or renamed since the last look is not work any more: the planner went on choosing it,
  // and the task failed on a file that is not there. Only after a look that saw something.
  if (count) forgetGoneFunctions(perFile.flatMap((f) => f.units.map((u) => [f.rel, u.name])));

  const counts = countFunctionsByStatus();
  const summary = `Catalogued ${count} unit(s) across ${files.length} files · ${counts.pending} pending, ${counts.improved} improved`;
  logger.info?.(summary);
  return { files: files.length, functions: count, counts, summary };
}

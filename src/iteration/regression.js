import fs from 'node:fs';
import path from 'node:path';
import { isCodeLanguage, languageOf } from '../languages.js';
import { git } from '../sandbox/worktree.js';
import { extractExports, extractOtherRoutes } from './contractDiff.js';
import { stillImported } from './importGraph.js';
import { fileAtBase } from './sandboxTools.js';
import { log } from '../logger.js';

/**
 * Regression guard on the public surface: what other code can import from a file, and the routes it
 * answers. A change that removes or renames one of them has probably broken a caller the tests do not
 * cover, so it is vetoed whatever the other scores say.
 *
 * The comparison is with the commit the sandbox was cut from, file by file. A list kept from an earlier
 * day would blame this change for what a person removed on purpose since then, on every run.
 */

const JS = /\.(js|jsx|mjs|cjs|ts|tsx|mts|cts)$/;
const NOT_PUBLIC = /(^|\/)(node_modules|dist|build|coverage|__tests__|tests?)\/|\.(test|spec|min)\./;
const NAME = /^[A-Za-z_$][\w$]*$/;
/** The other languages whose public names ISL can tell. */
const READ = new Set(['python', 'go', 'java', 'kotlin', 'csharp', 'rust', 'swift', 'ruby', 'php', 'dart']);

/*
 * Where a name can move without anybody noticing. In these languages callers name the package or the
 * namespace, never the file; in the others (Python, Rust) the file is part of the name.
 */
const BY_FOLDER = new Set(['go', 'java', 'kotlin']);
const ANYWHERE = new Set(['csharp', 'php', 'ruby', 'swift', 'dart']);

/** Python: what stands at the edge of the file, and the methods of its classes. A function inside a function is private. */
function pythonNames(src) {
  const names = [];
  let cls = null;
  for (const line of src.split('\n')) {
    const m = /^([ \t]*)(?:async\s+)?(def|class)\s+([A-Za-z]\w*)/.exec(line);
    if (!m) { if (/^\S/.test(line) && !/^[#)\]}]/.test(line)) cls = null; continue; }
    const depth = m[1].length;
    if (!depth) { names.push(m[3]); cls = m[2] === 'class' ? { depth: null } : null; continue; }
    if (!cls) continue;
    cls.depth ??= depth;
    if (depth === cls.depth) names.push(m[3]);
  }
  return names;
}

/** Ruby: what comes after a bare `private` or `protected` in a class is nobody else's business. */
function rubyPublic(src) {
  const out = [];
  let hidden = null; // how far in the methods under `private` stand
  const lines = src.split('\n');
  for (const [i, line] of lines.entries()) {
    const depth = /^\s*/.exec(line)[0].length;
    if (/^\s*(?:private|protected)\s*(?:#.*)?$/.test(line)) {
      const next = lines.slice(i + 1).find((l) => l.trim()) || '';
      hidden = /^\s*/.exec(next)[0].length;
      continue;
    }
    // The class ends, or says `public` again.
    if (hidden != null && line.trim() && (depth < hidden || /^\s*public\s*$/.test(line))) hidden = null;
    if (hidden == null) out.push(line);
  }
  return out.join('\n');
}

/** The public surface of a file in one of the languages in READ. */
function otherSurface(file, src) {
  const lang = languageOf(file);
  const code = String(src || '');
  const names = lang === 'python' ? pythonNames(code) : extractExports(file, lang === 'ruby' ? rubyPublic(code) : code);
  return new Set([...names, ...extractOtherRoutes(file, code).map((r) => `${r.method} ${r.path}`)]);
}

/** What one JavaScript or TypeScript file exposes: names, and routes as "GET /path". */
export function surfaceOf(src) {
  const surface = new Set();
  const put = (name) => { if (NAME.test(name)) surface.add(name); };
  const code = String(src || '');

  for (const m of code.matchAll(/(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g)) put(m[1]);
  const block = code.match(/module\.exports\s*=\s*\{([\s\S]*?)\}/);
  if (block) for (const part of block[1].split(',')) put(part.split(':')[0].trim());

  for (const m of code.matchAll(/^\s*export\s+(?:declare\s+)?(?:async\s+|abstract\s+)*(?:const\s+enum|const|let|var|function\s*\*?|class|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/gm)) put(m[1]);
  // `export { a as b }`: a caller sees b.
  for (const m of code.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)) {
    for (const part of m[1].split(',')) put(part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop().trim());
  }
  if (/^\s*export\s+default\b/m.test(code)) surface.add('default');

  for (const m of code.matchAll(/\b(?:router|app)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g)) surface.add(`${m[1].toUpperCase()} ${m[2]}`);
  return surface;
}

/** The public surface of any file ISL can read; empty for the others. */
export const surfaceOfFile = (file, src) => (JS.test(file) ? surfaceOf(src) : READ.has(languageOf(file)) ? otherSurface(file, src) : new Set());

/** Does what the plan declared cover this item? The name itself has to be there, not something like it. */
const covers = (declared, name) => declared.some((d) => {
  const at = String(d).indexOf(name);
  return at >= 0 && !/[\w$/]/.test(d[at - 1] || '') && !/[\w$]/.test(d[at + name.length] || '');
});

/**
 * Compare a candidate checkout with the commit it was cut from.
 *
 * `declared` is what the plan said it removes on purpose. Those items do not refuse the change, and they
 * are returned apart, because a person has to decide about them.
 * @returns {{score:number, removed:string[], declared:string[], added:number, veto:boolean, summary:string}}
 */
export function check({ root, declared = [], logger = log.for('regression') } = {}) {
  // The new files of a run are staged before the graders look, so this sees them too.
  const changed = git(['diff', '--name-only', '--no-renames', '-z', 'HEAD'], root).split('\0').filter((f) => f && !NOT_PUBLIC.test(f));
  const read = (rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; } };

  const files = [];
  let unread = 0;
  for (const file of changed) {
    const src = read(file);
    const was = fileAtBase(root, file);
    if (JS.test(file)) {
      files.push({ file, before: surfaceOf(was), after: surfaceOf(src), passesOn: /^\s*export\s*\*/m.test(src) });
      continue;
    }
    const lang = languageOf(file);
    if (!isCodeLanguage(lang)) continue;
    if (!READ.has(lang)) { unread++; continue; }
    files.push({ file, lang, before: otherSurface(file, was), after: otherSurface(file, src) });
  }
  const everywhere = new Set(files.flatMap((f) => [...f.after]));
  const inFolder = (file, lang, name) => files.some((f) => f.lang === lang && path.posix.dirname(f.file) === path.posix.dirname(file) && f.after.has(name));

  // A file that moved took its names with it. They are lost only for who still looks for them in the old place.
  const isThere = (rel) => fs.existsSync(path.join(root, rel));
  const arrived = files.filter((f) => isThere(f.file) && fileAtBase(root, f.file) == null);
  const moved = new Map();
  const movedAway = (file) => {
    if (!moved.has(file)) moved.set(file, !isThere(file) && !stillImported(root, file));
    return moved.get(file);
  };

  const gone = [];
  let added = 0;
  for (const { file, lang, before, after, passesOn } of files) {
    for (const name of before) {
      if (after.has(name)) continue;
      // A route has no file for whoever calls it; an export moved behind `export *` is still there.
      if ((name.includes(' ') || passesOn || ANYWHERE.has(lang)) && everywhere.has(name)) continue;
      if (BY_FOLDER.has(lang) && inFolder(file, lang, name)) continue;
      if ((JS.test(file) || lang === 'python') && arrived.some((f) => f.lang === lang && f.after.has(name)) && movedAway(file)) continue;
      gone.push({ item: `${file}#${name}`, name });
    }
    for (const name of after) if (!before.has(name)) added++;
  }
  const removed = gone.filter((g) => !covers(declared, g.name)).map((g) => g.item);
  const onPurpose = gone.filter((g) => covers(declared, g.name)).map((g) => g.item);

  // Every removed public item is a potential breaking change. Score falls fast.
  const score = Math.max(0, 100 - removed.length * 20);
  const summary = (removed.length
    ? `${removed.length} public surface item(s) removed: ${removed.slice(0, 5).join(', ')}${removed.length > 5 ? '…' : ''}`
    : onPurpose.length ? `Nothing public was removed except what the plan declared: ${onPurpose.slice(0, 5).join(', ')}.`
    : files.length ? `Public surface intact (+${added} new). No regressions.` : 'No public surface to compare in this change.')
    + (unread ? ` ${unread} changed file(s) in languages whose exports ISL does not read were not compared.` : '');
  logger[removed.length ? 'warn' : 'info']?.(summary);
  return { score, removed, declared: onPurpose, added, veto: removed.length > 0, summary };
}

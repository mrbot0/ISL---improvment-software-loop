import fs from 'node:fs';
import path from 'node:path';
import { isCodeLanguage, languageOf } from '../languages.js';
import { git } from '../sandbox/worktree.js';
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

/**
 * Compare a candidate checkout with the commit it was cut from.
 * @returns {{score:number, removed:string[], added:number, veto:boolean, summary:string}}
 */
export function check({ root, logger = log.for('regression') } = {}) {
  // The new files of a run are staged before the graders look, so this sees them too.
  const changed = git(['diff', '--name-only', '--no-renames', '-z', 'HEAD'], root).split('\0').filter((f) => f && !NOT_PUBLIC.test(f));
  const read = (rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; } };

  const files = changed.filter((f) => JS.test(f)).map((file) => {
    const src = read(file);
    return { file, before: surfaceOf(fileAtBase(root, file)), after: surfaceOf(src), passesOn: /^\s*export\s*\*/m.test(src) };
  });
  const everywhere = new Set(files.flatMap((f) => [...f.after]));

  const removed = [];
  let added = 0;
  for (const { file, before, after, passesOn } of files) {
    for (const name of before) {
      if (after.has(name)) continue;
      // A route has no file for whoever calls it; an export moved behind `export *` is still there.
      if ((name.includes(' ') || passesOn) && everywhere.has(name)) continue;
      removed.push(`${file}#${name}`);
    }
    for (const name of after) if (!before.has(name)) added++;
  }

  const unread = changed.filter((f) => !JS.test(f) && isCodeLanguage(languageOf(f))).length;
  // Every removed public item is a potential breaking change. Score falls fast.
  const score = Math.max(0, 100 - removed.length * 20);
  const summary = (removed.length
    ? `${removed.length} public surface item(s) removed: ${removed.slice(0, 5).join(', ')}${removed.length > 5 ? '…' : ''}`
    : files.length ? `Public surface intact (+${added} new). No regressions.` : 'No public surface to compare in this change.')
    + (unread ? ` ${unread} changed file(s) in languages whose exports ISL does not read were not compared.` : '');
  logger[removed.length ? 'warn' : 'info']?.(summary);
  return { score, removed, added, veto: removed.length > 0, summary };
}

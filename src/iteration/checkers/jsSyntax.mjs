/**
 * Syntax check for JavaScript: what `node --check` says, and the two cases where its answer is wrong.
 *
 * 1. A `.js` file with `import` or `export`, in a project whose package.json does not say `"type"`. Node has
 *    to guess whether it is a module, and when the file does not parse it gives up guessing and exits 0: a
 *    broken file passed the gate as a good one. So a file like that is read again as a module.
 * 2. A `.js` file with JSX in it, as React and React Native projects write them. Node refuses it and the
 *    build of the project does not, so it goes to the parser the project itself uses.
 *
 * Run as: node jsSyntax.mjs <repo-root> <file>
 *   exit 0 → parses        exit 1 → a diagnostic on stdout        exit 3 → nobody here can tell
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [, , root, file] = process.argv;
const node = (args, input) => spawnSync(process.execPath, args, { input, encoding: 'utf8', windowsHide: true });
const answer = (r) => {
  process.stdout.write(`${r.stdout || ''}${r.stderr || ''}`.replaceAll('[stdin]', file));
  process.exit(r.status ?? 3);
};

let source;
try { source = fs.readFileSync(file, 'utf8'); } catch { answer({ stdout: `cannot read ${file}\n`, status: 3 }); }

let result = node(['--check', file]);
if (result.status === 0 && /\.js$/i.test(file) && /^[ \t]*(import|export)\b/m.test(source)) {
  result = node(['--input-type=module', '--check', '-'], source);
}
// A closing tag or a self-closing one. A comparison or a type argument has neither.
if (result.status && /<\/[\w.]*>|\/>|@flow\b/.test(source)) {
  if (/@flow\b/.test(source)) answer({ stdout: 'typed with Flow: no parser here reads it\n', status: 3 });
  const other = node([path.join(path.dirname(fileURLToPath(import.meta.url)), 'tsSyntax.mjs'), root, file]);
  answer(other);
}
answer(result);

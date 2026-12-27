import fs from 'node:fs';
import path from 'node:path';
import { DENY_GLOBS, SECRET_GLOBS } from '../config.js';
import { matchesAny } from '../glob.js';

/**
 * WHICH FILES OF A PROJECT NOBODY MAY OPEN THROUGH ISL: git's own, dependencies, generated output, secrets,
 * and anything outside the project.
 *
 * The rules are written as names, and one file can be named in many ways. Windows opens `.env` for `.ENV`,
 * `.env.`, `.env::$DATA` and `ENV~1`, and `.git` for `.GIT`: compared letter by letter, every one of those
 * walked past the rule, and a page could write a git hook. So the name that is judged is the one on the disk.
 */

/** A name that says "secret" says so in any case. */
export const isSecret = (rel, globs = SECRET_GLOBS) => matchesAny(rel.toLowerCase(), globs.map((g) => g.toLowerCase()));

const real = (p) => fs.realpathSync.native(p);
const posix = (p) => p.split(path.sep).join('/');

/** The path as the disk spells it, as far as it exists; `null` when it leads out of the project. */
function onDisk(root, rel) {
  const parts = rel.split('/').filter(Boolean);
  for (let n = parts.length; n > 0; n--) {
    let there;
    try { there = real(path.join(root, ...parts.slice(0, n))); } catch { continue; }
    const inside = posix(path.relative(real(root), there));
    if (inside.startsWith('..') || path.isAbsolute(inside)) return null;
    return [inside, ...parts.slice(n)].filter(Boolean).join('/');
  }
  return rel;
}

/**
 * Why `rel` cannot be opened, or null.
 * @param {string} root the checkout the path is read in
 * @returns {null|'outside'|'denied'|'secret'}
 */
export function offLimits(root, rel) {
  let name = path.posix.normalize(String(rel).replace(/\\/g, '/'));
  if (name === '.' || name === './') return null;
  if (name.startsWith('..') || path.posix.isAbsolute(name) || path.isAbsolute(name)) return 'outside';
  const judged = [name];
  if (process.platform === 'win32') {
    if (name.includes(':')) return 'denied'; // a second stream of a file, or another disk
    name = name.split('/').map((part) => part.replace(/[. ]+$/, '')).join('/'); // Windows drops them too
    judged.push(name);
  }
  const spelled = onDisk(root, name);
  // A dependency folder is a link in a sandbox: it is denied by its name before asking where it leads.
  if (judged.some((p) => matchesAny(p, DENY_GLOBS))) return 'denied';
  if (spelled === null) return 'outside';
  judged.push(spelled);
  if (judged.some((p) => matchesAny(p, DENY_GLOBS) || matchesAny(`${p}/`, DENY_GLOBS))) return 'denied';
  return judged.some((p) => isSecret(p)) ? 'secret' : null;
}

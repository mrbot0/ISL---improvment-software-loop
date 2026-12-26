import fs from 'node:fs';
import path from 'node:path';

/**
 * THE ABSOLUTE PATH OF A PROGRAM, NEVER TAKEN FROM THE CURRENT FOLDER.
 *
 * On Windows, spawning a bare name searches the child's working directory BEFORE the PATH. ISL runs
 * `git` and `docker` with the working directory set to the repository it is improving — somebody
 * else's code — so a `git.exe` committed at the root of that repository would be executed in place of
 * the real one. Resolving the name ourselves, over the absolute PATH entries only, removes that.
 */
const cache = new Map();
const EXTENSIONS = process.platform === 'win32' ? ['.exe', '.com'] : [''];
const SCRIPTS = process.platform === 'win32' ? ['.cmd', '.bat'] : [];

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch (e) {
    return e.code !== 'ENOENT' && e.code !== 'ENOTDIR'; // a Windows app alias exists and cannot be stat'ed
  }
};

/** @param {object} [o]  @param {boolean} [o.scripts]  also find `.cmd`/`.bat`, which need cmd.exe to run */
export function resolveBin(name, { env = process.env, scripts = false } = {}) {
  if (path.isAbsolute(name)) return isFile(name) ? name : null;
  const searchPath = env.PATH ?? env.Path ?? '';
  const key = `${name}\0${scripts}\0${searchPath}`;
  const extensions = scripts ? [...EXTENSIONS, ...SCRIPTS] : EXTENSIONS;
  const hit = cache.get(key);
  if (hit) return hit;
  for (const dir of searchPath.split(path.delimiter)) {
    const clean = dir.trim().replace(/^"|"$/g, '');
    if (!clean || !path.isAbsolute(clean)) continue; // "." or "bin" would mean the untrusted folder again
    for (const ext of extensions) {
      const full = path.join(clean, name.toLowerCase().endsWith(ext) && ext ? name : name + ext);
      if (isFile(full)) { cache.set(key, full); return full; }
    }
  }
  return null; // not cached: the operator may install it while ISL is running
}

/** `git`, resolved. Falls back to a name that cannot be found in a working folder by accident. */
export const gitBin = () => {
  const bin = resolveBin('git');
  if (!bin) throw new Error('git was not found on the PATH — install Git, then restart ISL');
  return bin;
};

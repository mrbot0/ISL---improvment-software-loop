import path from 'node:path';
import { GENERATED_DIRS, isTestPath } from '../core/projectRoots.js';
import { git } from '../sandbox/worktree.js';
import { testFileCommand } from './langRunners.js';

/**
 * A TEST THAT IS MOVED MUST STILL BE FOUND BY ITS SUITE.
 *
 * Under a name or in a folder no suite looks at, a test is deleted without saying so. Which names and which folders is
 * up to the configuration of each suite, and ISL cannot read them all, so it goes by what the commit shows: the mark in
 * the name stays the one it had, and another folder is fine only when it already holds tests with that mark. One
 * written a moment ago proves nothing, and neither does a file that only its folder calls a test.
 */
const JVM = /\.(?:java|kt|scala|groovy|cs|fs|vb|swift|php)$/;
/** The part of a name its suite looks for, in the place where it looks for it. Empty when only the folder says it. */
export function testMark(file) {
  const name = path.posix.basename(file);
  if (name.endsWith('.py')) return /^conftest\.py$|^test_|_test(?=\.py$)/.exec(name)?.[0] ?? '';
  if (JVM.test(name)) return /Tests?(?=\.\w+$)/.exec(name)?.[0] ?? '';
  return /[._](?:test|spec)(?=\.\w+$)/.exec(name)?.[0] ?? '';
}

/** Folders of material for the tests: a file in them is read, not run. */
const MATERIAL = /^\.|^(?:testdata|fixtures?|mocks?|stubs|snapshots|__(?:fixtures|mocks|snapshots)__|examples?|helpers|support|tmp|temp)$/i;
const foldersOf = (file) => path.posix.dirname(file).split('/').filter((s) => s !== '.');

/** Go leaves out a file whose name ends with another system, processor or both: which ones is its business, so no new ending. */
const goEnding = (name) => /_(.+)_test\.go$/.exec(name)?.[1] ?? '';
const leftOut = (name) => /^[._]/.test(name);

function runs(root, file, how) {
  try { return !!testFileCommand(root, file, how); } catch { return false; }
}

/** The tests of the starting commit in a folder that look like this one. */
function alike(root, dir, file) {
  try {
    return git(['ls-tree', '--name-only', '-z', 'HEAD', '--', dir === '.' ? '.' : `${dir}/`], root).split('\0').filter(Boolean)
      .filter((f) => path.posix.extname(f) === path.posix.extname(file) && testMark(f) === testMark(file) && isTestPath(f) && !leftOut(path.posix.basename(f)));
  } catch { return []; }
}

export function mayMoveTest(root, from, to) {
  const name = path.posix.basename(to);
  if (path.posix.extname(from) !== path.posix.extname(to) || !isTestPath(to) || testMark(from) !== testMark(to)) return false;
  const before = path.posix.basename(from);
  if ((leftOut(name) && name !== before) || (goEnding(name) && goEnding(name) !== goEnding(before))) return false;
  if (runs(root, from) && !runs(root, to, { planned: true })) return false;
  const dir = path.posix.dirname(to);
  if (dir === path.posix.dirname(from)) return true;
  if (!testMark(from)) return false;
  const had = new Set(foldersOf(from));
  if (foldersOf(to).some((s) => (MATERIAL.test(s) || GENERATED_DIRS.has(s)) && !had.has(s))) return false;
  return alike(root, dir, to).length > 0;
}

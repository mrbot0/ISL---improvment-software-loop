import path from 'node:path';
import { GENERATED_DIRS, isTestPath } from '../core/projectRoots.js';
import { git } from '../sandbox/worktree.js';
import { testFileCommand } from './langRunners.js';

/**
 * A TEST THAT IS MOVED MUST STILL BE FOUND BY ITS SUITE.
 *
 * Under a name or in a folder no suite looks at, a test is deleted without saying so. Which names and which folders is
 * up to the configuration of each suite, so nothing is guessed: the mark in the name stays the one it had, and the test
 * stays in its own test folder, or goes where the commit already has tests with that mark: one written a moment ago proves nothing.
 */
const JVM = /\.(?:java|kt|scala|groovy|cs|fs|vb|swift|php)$/;
/** The part of a name its suite looks for, in the place where it looks for it. Empty when only the folder says it. */
export function testMark(file) {
  const name = path.posix.basename(file);
  if (name.endsWith('.py')) return /^conftest\.py$|^test_|_test(?=\.py$)/.exec(name)?.[0] ?? '';
  if (JVM.test(name)) return /Tests?(?=\.\w+$)/.exec(name)?.[0] ?? '';
  return /[._](?:test|spec)(?=\.\w+$)/.exec(name)?.[0] ?? '';
}

const NOT_COLLECTED = /^\.|^(?:testdata|fixtures?|mocks?|stubs|snapshots|__(?:fixtures|mocks|snapshots)__|examples?|tmp|temp)$/i;
const ROOT = /^(?:.*?\/)??(?:__tests__|tests?|specs?|androidTest|[\w.]*Tests)(?=\/)/;
const foldersOf = (file) => path.posix.dirname(file).split('/').filter((s) => s !== '.');

function runs(root, file, how) {
  try { return !!testFileCommand(root, file, how); } catch { return false; }
}

export function mayMoveTest(root, from, to) {
  if (path.posix.extname(from) !== path.posix.extname(to) || !isTestPath(to) || testMark(from) !== testMark(to)) return false;
  const had = new Set(foldersOf(from));
  if (foldersOf(to).some((s) => (NOT_COLLECTED.test(s) || GENERATED_DIRS.has(s)) && !had.has(s))) return false;
  if (runs(root, from) && !runs(root, to, { planned: true })) return false;
  const own = ROOT.exec(from)?.[0];
  if (path.posix.dirname(from) === path.posix.dirname(to) || (own && to.startsWith(`${own}/`))) return true;
  if (!testMark(from)) return false; // only its folder said it was a test
  try {
    return git(['ls-tree', '--name-only', '-z', 'HEAD', '--', `${path.posix.dirname(to)}/`], root).split('\0')
      .some((n) => path.posix.extname(n) === path.posix.extname(to) && testMark(n) === testMark(to));
  } catch { return false; }
}

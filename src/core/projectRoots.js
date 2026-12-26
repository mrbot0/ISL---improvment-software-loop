import fs from 'node:fs';
import path from 'node:path';

/**
 * WHERE THE PROJECTS OF A REPOSITORY ARE.
 *
 * A project is a directory with a manifest: that is what can be installed, tested and started. The
 * sandbox, the proposal checker, the agents' `run_tests` and the preflight each assumed two folders
 * called `backend` and `frontend`, so on any other layout they quietly checked nothing.
 */
const MANIFESTS = new Set([
  'package.json', 'pyproject.toml', 'setup.py', 'requirements.txt', 'go.mod', 'Cargo.toml',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'composer.json', 'Gemfile', 'mix.exs',
  'build.sbt', 'stack.yaml', 'pubspec.yaml', 'Package.swift', 'CMakeLists.txt',
]);
const MANIFEST_EXT = /\.(sln|csproj|fsproj|vbproj|cabal)$/;
const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'target', 'fixtures', '__fixtures__']);

const MAX_DEPTH = 3;
const MAX_ROOTS = 40;

/** Every project directory, relative to `root` with forward slashes; the repository itself is `.`. */
export function projectRoots(root) {
  const out = [];
  let level = ['.'];
  // Breadth first, so that the cap drops the deepest projects and never a top-level one.
  for (let depth = 0; depth <= MAX_DEPTH && level.length && out.length < MAX_ROOTS; depth++) {
    const next = [];
    for (const rel of level) {
      let entries;
      try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
      if (entries.some((e) => e.isFile() && (MANIFESTS.has(e.name) || MANIFEST_EXT.test(e.name)))) out.push(rel);
      for (const e of entries) {
        if (e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)) next.push(rel === '.' ? e.name : `${rel}/${e.name}`);
      }
    }
    level = next;
  }
  return out.slice(0, MAX_ROOTS);
}

/** The innermost project a file belongs to, or null. */
export function owningProject(file, roots) {
  const f = String(file).replace(/\\/g, '/');
  return roots
    .filter((r) => r === '.' || f.startsWith(`${r}/`))
    .sort((a, b) => (b === '.' ? 0 : b.length) - (a === '.' ? 0 : a.length))[0] ?? null;
}

/**
 * The directories whose suites say something about these files: the repository root, each file's own
 * project, and its top-level folder. The folder alone was not enough — a change to
 * `services/payments/src/x.js` looked for a suite in `services/`, where there is none, and the tests of
 * `payments` were never run.
 */
export function projectsTouched(root, files = []) {
  const roots = projectRoots(root);
  const out = new Set(['.']);
  for (const f of files) {
    const owner = owningProject(f, roots);
    if (owner) out.add(owner);
    const top = String(f).replace(/\\/g, '/').split('/')[0];
    if (top && !top.includes('.')) out.add(top);
  }
  return [...out];
}

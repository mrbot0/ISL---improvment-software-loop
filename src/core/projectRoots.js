import fs from 'node:fs';
import path from 'node:path';
import { LANGUAGES, isCodeLanguage, languageOf } from '../languages.js';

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
const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', 'target', 'venv', '__pycache__', 'Pods', 'fixtures', '__fixtures__', 'testdata']);

const MAX_DEPTH = 3;
const MAX_ROOTS = 40;

/** Every project directory with its manifests, relative to `root`; the repository itself is `.`. */
function findProjects(root) {
  const out = [];
  let level = ['.'];
  // Breadth first, so that the cap drops the deepest projects and never a top-level one.
  for (let depth = 0; depth <= MAX_DEPTH && level.length && out.length < MAX_ROOTS; depth++) {
    const next = [];
    for (const rel of level) {
      let entries;
      try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
      const manifests = entries.filter((e) => e.isFile() && (MANIFESTS.has(e.name) || MANIFEST_EXT.test(e.name))).map((e) => e.name);
      if (manifests.length) out.push({ dir: rel, manifests });
      for (const e of entries) {
        if (e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name)) next.push(rel === '.' ? e.name : `${rel}/${e.name}`);
      }
    }
    level = next;
  }
  return out.slice(0, MAX_ROOTS);
}

/** Every project directory, relative to `root` with forward slashes; the repository itself is `.`. */
export const projectRoots = (root) => findProjects(root).map((p) => p.dir);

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

/* ------------------------------ the whole repository ----------------------------- */

/** Folders that hold dependencies or generated output, in any ecosystem. */
export const GENERATED_DIRS = new Set([
  'node_modules', 'bower_components', 'dist', 'build', 'coverage', 'vendor', 'target', 'obj', 'venv', '.venv', '.tox',
  '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.next', '.nuxt', '.turbo', '.cache', '.gradle', '.dart_tool', '.terraform', 'Pods',
]);

const MAX_FILES = 20_000;

/** The files of a repository by name: no dependencies, no build output, no hidden folder but `.github`. */
export function repoFiles(root) {
  const out = [];
  let level = [''];
  for (let depth = 0; depth < 15 && level.length && out.length < MAX_FILES; depth++) {
    const next = [];
    for (const dir of level) {
      let entries;
      try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        if (e.isFile()) out.push(dir + e.name);
        else if (e.isDirectory() && !GENERATED_DIRS.has(e.name) && (!e.name.startsWith('.') || e.name === '.github')) next.push(`${dir}${e.name}/`);
      }
    }
    level = next;
  }
  return out.slice(0, MAX_FILES);
}

const TEST_DIR = /(^|\/)(__tests__|tests?|specs?|testdata|androidTest|[\w.]*Tests)\//;
const TEST_NAME = /\.(test|spec)\.[^/]+$|(^|\/)(test_[^/]+|conftest)\.py$|_(test|spec)\.\w+$|[a-z0-9]Tests?\.(java|kt|scala|groovy|cs|fs|vb|swift|php)$/;

/**
 * The part of a name that says it is a test: `test_` of test_x.py, `.spec` of x.spec.js. Each suite looks for its own,
 * so a test that changes this one is no longer collected. Empty when the name does not say it.
 */
export function testMark(file) {
  const name = String(file).split('/').pop();
  if (!TEST_NAME.test(name)) return '';
  return /^conftest\.py$|^test_|\.(?:test|spec)(?=\.)|_(?:test|spec)(?=\.)|Tests?(?=\.)/.exec(name)?.[0] ?? '';
}
/** Whether a file is test code, by the conventions of the languages ISL knows. */
export const isTestPath = (file) => TEST_DIR.test(file) || TEST_NAME.test(file);
/** The same, for who works by globs: the scope of an agent. */
export const TEST_GLOBS = Object.freeze([
  '**/*.{test,spec}.*', '**/{__tests__,test,tests,spec,specs,testdata,androidTest}/**', '**/test_*.py', '**/conftest.py', '**/*_{test,spec}.*',
  '**/*{Test,Tests}.{java,kt,scala,groovy,cs,fs,vb,swift,php}', '**/*Tests/**',
]);

const tally = (names) => {
  const n = new Map();
  for (const x of names) n.set(x, (n.get(x) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]);
};
const languagesOf = (files) => tally(files.map(languageOf).filter((k) => k && isCodeLanguage(k)))
  .map(([key, count]) => ({ key, name: LANGUAGES[key].name, files: count }));

let lastShape = null;

/**
 * What a repository is made of: its files, its projects, its languages (most used first) and its
 * top-level folders that hold code. Remembered for a few seconds, because the planner asks once per task.
 */
export function repoShape(root) {
  if (lastShape?.root === root && Date.now() - lastShape.at < 20_000) return lastShape.shape;
  const files = repoFiles(root);
  const byTop = new Map();
  for (const f of files) {
    const cut = f.indexOf('/');
    if (cut < 1) continue;
    const top = f.slice(0, cut);
    if (!byTop.has(top)) byTop.set(top, []);
    byTop.get(top).push(f);
  }
  const folders = [...byTop]
    .map(([dir, inside]) => ({
      dir,
      languages: languagesOf(inside),
      inside: [...new Set(inside.map((f) => f.split('/').slice(1, -1)[0]).filter(Boolean))].sort(),
    }))
    .filter((f) => f.languages.length)
    .sort((a, b) => a.dir.localeCompare(b.dir));
  const shape = { files, projects: findProjects(root), languages: languagesOf(files), folders };
  lastShape = { root, at: Date.now(), shape };
  return shape;
}

const INTERFACE = /\.(jsx|tsx|vue|svelte|astro|html?|css|scss|sass|less|storyboard|xib|xaml|qml|razor|cshtml|erb|dart)$|(^|\/)(components|screens|widgets|pages|layouts|templates|ui)\//;

/** Whether people look at this project: a library or a daemon has no interface to improve. */
export const hasInterface = (shape) => shape.files.some((f) => INTERFACE.test(f) && !/^docs?\//.test(f));

const few = (list, max) => list.slice(0, max).join(', ') + (list.length > max ? `, +${list.length - max} more` : '');

/** The shape in a few lines, for a prompt. */
export function describeShape(shape) {
  const { languages, projects, folders } = shape;
  return [
    languages.length ? `- Languages: ${few(languages.map((l) => `${l.name} (${l.files} file${l.files === 1 ? '' : 's'})`), 6)}.` : '- No source code yet.',
    projects.length ? `- Projects, each with its own manifest: ${few(projects.map((p) => `${p.dir === '.' ? 'the repository root' : p.dir} (${p.manifests.join(', ')})`), 12)}.` : '',
    folders.length ? `- Folders with code: ${few(folders.map((f) => `${f.dir}/${f.inside.length ? ` [${few(f.inside, 8)}]` : ''}`), 14)}.` : '',
  ].filter(Boolean).join('\n');
}

/** A glob that really matches files of this repository, for the examples in the tool descriptions. */
export function exampleGlob(shape) {
  const main = shape.languages[0]?.key;
  const [top] = shape.folders
    .map((f) => ({ dir: f.dir, n: f.languages.find((l) => l.key === main)?.files || 0 }))
    .sort((a, b) => b.n - a.n);
  const [ext] = tally(shape.files.filter((f) => languageOf(f) === main).map((f) => path.extname(f)))[0] || [];
  if (!main || !ext) return '**/*';
  return top?.n ? `${top.dir}/**/*${ext}` : `*${ext}`;
}

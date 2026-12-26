import fs from 'node:fs';
import path from 'node:path';
import { isTestPath } from '../core/projectRoots.js';
import { isCodeLanguage, languageOf } from '../languages.js';
import { git, gitAsync } from '../sandbox/worktree.js';
import { extractExports } from './contractDiff.js';
import { addedLinesByFile } from './changedLines.js';

/**
 * Deterministic DEAD-CODE detector.
 *
 * The failure mode this closes: a "refactor" task that creates a new hook / helper /
 * util file (or adds a new exported symbol) but never wires it in — the original code
 * is untouched, the new abstraction is imported by nobody, and the reviewer waves it
 * through with a high score. That is not an improvement, it is cruft plus the same
 * duplication as before.
 *
 * We catch it structurally: take the newly-added files and newly-exported names, then ask
 * git whether anything ELSE in the repository mentions them. A finding costs the whole change,
 * so it stays quiet whenever the answer is not certain: a search that failed, a file a framework
 * finds by its name, a folder somebody reads as a whole.
 */

const SCRIPT = /\.([cm]?[jt]s|[jt]sx)$/i;

/** Languages where whoever uses a file writes its name. In the others they write the name of what is inside. */
const NAMED_BY_FILE = new Set(['javascript', 'typescript', 'vue', 'svelte', 'python', 'rust', 'dart']);
/** Languages whose public names ISL can tell. For the rest a file is judged by its name alone, and only if it is the way to use it. */
const NAMED_BY_SYMBOL = new Set(['go', 'java', 'kotlin', 'csharp', 'swift', 'ruby', 'php']);

/**
 * Files that nobody names, whatever the project: where a program starts, what a tool looks for by name,
 * what a person runs from a terminal.
 */
const ALWAYS_LOADED = [
  /(^|\/)(index|main|server|app|routes?|migrations?|seeds?|setup|worker|cli)\.[cm]?[jt]sx?$/i,
  /\.d\.[cm]?ts$/i,
  /\.(config|conf|setup|stories|story|worker|bench)\.[cm]?[jt]sx?$/i,
  /(^|\/)(migrations?|prisma|seeds?|seeders|alembic|fixtures|stubs)\//i,
  /(^|\/)(bin|scripts?|tools?|cmd|examples?|benches)\//i,
  /(^|\/)(sw|service-?worker)\.[jt]s$/i,
  // Python
  /(^|\/)(__init__|__main__|conftest|manage|wsgi|asgi|setup|settings|urls|noxfile|tasks|fabfile|gunicorn[\w.]*)\.pyi?$/i,
  // Go, Rust
  /(^|\/)(main|doc|tools)\.go$/i,
  /(^|\/)(main|lib|mod|build)\.rs$/i,
  // .NET, JVM, Apple, Ruby, PHP, Dart
  /(^|\/)(Program|Startup|AssemblyInfo|GlobalUsings)\.cs$/i,
  /(^|\/)(\w*Application|Main|package-info|module-info)\.(java|kt)$/i,
  /\.kts$/i,
  /(^|\/)(\w*AppDelegate|\w*SceneDelegate|\w*App|main|Package)\.swift$/i,
  /(^|\/)(Rakefile|.*\.rake|config\.ru|application|environment|boot)\.?(rb)?$/i,
  /(^|\/)(public|web)\/[^/]+\.php$/i,
  /(^|\/)(main|firebase_options)\.dart$/i,
  /\.(blade|phtml)\.?(php)?$/i,
];

/** What frameworks load by its place, when the project uses that framework: `uses` is asked of the file's own package. */
const BY_CONVENTION = [
  { uses: (p) => p.npm('next'), files: /(^|\/)(pages\/.+|app\/(.+\/)?(page|layout|route|loading|error|not-found|template|default|global-error|sitemap|robots|manifest|icon|apple-icon|opengraph-image|twitter-image)|middleware|proxy|instrumentation(-client)?)\.[jt]sx?$/ },
  { uses: (p) => p.npm('nuxt', 'nuxt3'), files: /(^|\/)(pages|layouts|middleware|plugins|components|composables|utils|modules|server)\/.+\.(vue|[jt]s)$/ },
  { uses: (p) => p.npm('@sveltejs/kit'), files: /(^|\/)(routes\/(.+\/)?\+[\w.]+|hooks(\.\w+)?|params\/.+)\.(svelte|[jt]s)$/ },
  { uses: (p) => p.npm('@remix-run/react', '@react-router/dev', '@tanstack/react-start', 'expo-router'), files: /(^|\/)app\/(routes\/.+|.+)\.[jt]sx?$/ },
  { uses: (p) => p.npm('astro'), files: /(^|\/)(pages|content|middleware)(\/.+)?\.(astro|[jt]sx?)$/ },
  { uses: (p) => p.npm('gatsby'), files: /(^|\/)(pages|templates|api)\/.+\.[jt]sx?$/ },
  { uses: (p) => p.npm('@docusaurus/core', 'vitepress', 'vuepress'), files: /(^|\/)(pages|theme|\.vitepress|\.vuepress)\/.+/ },
  { uses: (p) => p.has('manage.py'), files: /(^|\/)(management\/commands\/.+|admin|apps|models|signals|receivers|tests|tasks|forms|templatetags\/.+|migrations\/.+|settings\/.+)\.py$/ },
  { uses: (p) => p.has('config/application.rb') || p.has('config.ru'), files: /(^|\/)(app|config|lib\/tasks|db)\/.+\.(rb|rake|erb)$/ },
  { uses: (p) => p.has('artisan'), files: /(^|\/)(app\/(Http|Console|Providers|Policies|Listeners|Observers|Jobs|Models|View|Livewire)|config|routes|database|resources|lang|bootstrap)\/.+\.php$/ },
  { uses: (p) => p.has('bin/console'), files: /(^|\/)src\/(Controller|Command|EventListener|EventSubscriber|Entity|Repository|Form|Twig|MessageHandler|DataFixtures)\/.+\.php$/ },
];

/** Registered by an annotation or a base class: the framework finds it, no line of the project names it. */
const REGISTERED = {
  java: /@(?:Rest)?Controller(?:Advice)?\b|@(?:Component|Service|Repository|Configuration|SpringBootApplication|Entity|MappedSuperclass|Named|ApplicationScoped|Singleton|Path|Provider|WebServlet|WebFilter|WebListener|Mapper|KafkaListener|Aspect|HiltAndroidApp|AndroidEntryPoint|Mojo|AutoService)\b/,
  csharp: /\[(?:ApiController|Controller|Route|Export|Function|FunctionName|Generator|McpServerToolType)\b|:\s*(?:[\w<>, ]*\b)?(?:Controller(?:Base)?|PageModel|Hub|Profile|Migration|AbstractValidator<|IEntityTypeConfiguration<|INotificationHandler<|IRequestHandler<|BackgroundService|ComponentBase|ViewComponent|TagHelper)\b/,
  swift: /@main\b|\bPreviewProvider\b|#Preview\b/,
  php: /#\[(?:Route|AsCommand|AsEventListener|AsMessageHandler|ORM\\Entity)\b/,
};
REGISTERED.kotlin = REGISTERED.java;

/** Code that reads a whole folder instead of naming each file. */
const READS_FOLDER = 'import\\.meta\\.glob|require\\.context|readdir|[gG]lob(Sync|\\.sync|\\.glob)?\\(|importlib|pkgutil|import_module|Dir\\[|Dir\\.glob|scandir|autoload|require_all|filepath\\.Walk|ReadDir';

const read = (root, file) => { try { return fs.readFileSync(path.join(root, file), 'utf8'); } catch { return ''; } };
const stem = (file) => path.posix.basename(file).replace(/\.[^.]+$/, '');

/** Questions about one checkout, each asked once. */
function lookup(root) {
  const seen = new Map();
  const once = (key, ask) => { if (!seen.has(key)) seen.set(key, ask()); return seen.get(key); };
  const WHO_NAMES = (name) => ['grep', '-lIwF', '--untracked', '-e', name, '--', '.', ':(exclude,icase)*.md', ':(exclude,icase)*.txt', ':(exclude,icase)*.lock', ':(exclude,icase)*.snap'];

  /** Ask about many names while the server goes on working. What is found here is not looked up again below. */
  const learn = async (names) => {
    const left = [...new Set(names)].filter((n) => !seen.has(`m:${n}`));
    const next = async () => {
      for (let name = left.pop(); name != null; name = left.pop()) {
        const key = `m:${name}`;
        await gitAsync(WHO_NAMES(name), root).then(
          (out) => seen.set(key, out.split('\n').map((s) => s.trim()).filter(Boolean)),
          (err) => seen.set(key, err.status === 1 ? [] : null),
        );
      }
    };
    await Promise.all(Array.from({ length: 4 }, next));
  };

  /** The files that mention `name` as a whole word, or null when git could not say. Documentation does not use code. */
  const mentions = (name) => once(`m:${name}`, () => {
    try {
      const out = git(WHO_NAMES(name), root);
      return out.split('\n').map((s) => s.trim()).filter(Boolean);
    } catch (err) {
      return err.status === 1 ? [] : null; // 1 is "nothing found"; anything else is "I do not know"
    }
  });

  const loaders = () => once('loaders', () => {
    try {
      const out = git(['grep', '-lIE', '--untracked', '-e', READS_FOLDER, '--', '.', ':(exclude,icase)*.md', ':(exclude,icase)*.lock'], root);
      return out.split('\n').filter(Boolean).filter((f) => !isTestPath(f)).slice(0, 80).map((file) => ({ file, text: read(root, file).slice(0, 200_000) }));
    } catch { return []; }
  });

  /** The package a file belongs to: the nearest folder above it with a manifest, and the ones above that. */
  const packageOf = (file) => {
    const above = [];
    for (let d = path.posix.dirname(file); ; d = path.posix.dirname(d)) { above.push(d); if (d === '.' || d === '/') break; }
    return {
      has: (rel) => above.some((d) => once(`e:${d}/${rel}`, () => fs.existsSync(path.join(root, d, rel)))),
      npm: (...names) => above.some((d) => {
        const deps = once(`p:${d}`, () => { try { const p = JSON.parse(read(root, `${d}/package.json`)); return { ...p.dependencies, ...p.devDependencies }; } catch { return {}; } });
        return names.some((n) => deps[n]);
      }),
    };
  };

  return { once, learn, mentions, loaders, packageOf };
}

/** Is this file found by its place or its kind, so that nobody has to name it? */
function loadedByName(root, file, ask) {
  if (ALWAYS_LOADED.some((re) => re.test(file))) return true;
  const pkg = ask.packageOf(file);
  if (BY_CONVENTION.some((c) => c.files.test(file) && c.uses(pkg))) return true;
  return !!REGISTERED[languageOf(file)]?.test(read(root, file));
}

/** Does something read the whole folder this file is in? */
function folderIsRead(root, file, ask) {
  const dir = path.posix.dirname(file);
  const name = path.posix.basename(dir);
  const word = new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\w-]|$)`);
  return ask.loaders().some((l) => l.file !== file && (path.posix.dirname(l.file) === dir || (name !== '.' && word.test(l.text))));
}

/**
 * Do the neighbours go unnamed too? Then this folder is used in some way not seen from here, and one more file
 * in it is no evidence of anything.
 */
function neighboursUnnamed(root, file, created, ask) {
  const dir = path.posix.dirname(file);
  // The folder where the code starts holds programs and leftovers side by side: its files say nothing about each other.
  if (/^(\.|src|lib|source|app)$/.test(path.posix.basename(dir))) return false;
  const near = ask.once(`n:${dir}:${path.posix.extname(file)}`, () => {
    let names = [];
    try { names = fs.readdirSync(path.join(root, dir)); } catch { /* the folder is gone: nothing to compare with */ }
    const others = names
      .map((n) => (dir === '.' ? n : `${dir}/${n}`))
      .filter((f) => path.posix.extname(f) === path.posix.extname(file) && !created.has(f) && !isTestPath(f) && !ALWAYS_LOADED.some((re) => re.test(f)))
      .slice(0, 8);
    return { all: others.length, unnamed: others.filter((f) => used(root, f, ask) === false).length };
  });
  return near.unnamed >= 2 && near.unnamed * 2 >= near.all;
}

/** What other code would call this file by: its own name, and for some languages the names of what is in it. */
function namesOf(root, file) {
  const bySymbol = NAMED_BY_SYMBOL.has(languageOf(file));
  const names = bySymbol ? extractExports(file, read(root, file)) : [];
  return bySymbol && !names.length ? null : [...new Set([stem(file), ...names])].slice(0, 30);
}

/** Does anything else mention this file, by its name or by what is in it? `null`: no way to tell. */
function used(root, file, ask) {
  const names = namesOf(root, file);
  if (!names) return null; // nothing public in it: used, if at all, by names we do not read
  const found = names.map((n) => ask.mentions(n));
  if (found.some((f) => f?.some((other) => other !== file))) return true;
  return found.includes(null) ? null : false;
}

const judgedFile = (file) => {
  const lang = languageOf(file);
  return (NAMED_BY_FILE.has(lang) || NAMED_BY_SYMBOL.has(lang)) && isCodeLanguage(lang) && !isTestPath(file);
};

/** Is this new file used by nobody? Only when it is certain. */
function isOrphan(root, file, created, ask) {
  if (!judgedFile(file) || loadedByName(root, file, ask)) return false;
  return used(root, file, ask) === false && !folderIsRead(root, file, ask) && !neighboursUnnamed(root, file, created, ask);
}

/** The files a diff creates. */
function createdIn(diff) {
  const created = new Set();
  let fromNothing = false;
  for (const line of String(diff).split('\n')) {
    if (line.startsWith('--- ')) fromNothing = line.trim() === '--- /dev/null';
    const m = /^\+\+\+ b\/(.+?)\t?$/.exec(line);
    if (m) { if (fromNothing) created.add(m[1].trim()); fromNothing = false; }
  }
  return created;
}

const JS_EXPORTS = [
  /^\s*export\s+(?:async\s+)?(?:function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/,
  /^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/,
];
/*
 * Outside JavaScript only what stands at the edge of the file: a public method is often called by whoever
 * defined the interface, never by name in this repository.
 */
const TOP_LEVEL = {
  python: /^(?:async\s+)?(?:def|class)\s+([A-Za-z]\w*)/,
  go: /^(?:func|type)\s+([A-Z]\w*)/,
  rust: /^pub\s+(?:(?:async|unsafe|const)\s+)*(?:fn|struct|enum|trait|type|static|const)\s+(\w+)/,
  php: /^function\s+(\w+)/,
  dart: /^(?:abstract\s+)?(?:class|mixin|enum)\s+([A-Za-z]\w*)/,
  kotlin: /^(?:(?:public|suspend|inline|data|sealed|open|abstract)\s+)*(?:fun|class|object|interface)\s+([A-Za-z]\w*)/,
};

/** The public names on the lines a change added to a file. A name under a decorator is used by the decorator. */
function namesAdded(root, file, lines) {
  const src = read(root, file).split('\n');
  const lang = languageOf(file);
  const names = [];
  for (const n of lines) {
    const line = src[n - 1] ?? '';
    if (SCRIPT.test(file)) {
      const list = /^\s*export\s*\{\s*([^}]+)\}/.exec(line);
      if (list) names.push(...list[1].split(',').map((p) => p.trim().split(/\s+as\s+/)[0].trim()));
      else names.push(JS_EXPORTS.map((re) => re.exec(line)?.[1]).find(Boolean));
      continue;
    }
    const name = TOP_LEVEL[lang]?.exec(line)?.[1];
    if (name && !/^\s*(?:@|#\[|\[)|[)\]]\s*$/.test(src[n - 2] ?? '')) names.push(name);
  }
  return [...new Set(names.filter((n) => n && /^[A-Za-z_$][\w$]*$/.test(n)))];
}

/**
 * @returns {Promise<Array<{file, symbol, kind:'unused-file'|'unused-export', message}>>}
 */
export async function findDeadCode({ diff, sandboxRoot }) {
  if (!diff || !diff.trim()) return [];
  const created = createdIn(diff);
  const ask = lookup(sandboxRoot);
  const findings = [];
  const added = addedLinesByFile(diff);
  await ask.learn([
    ...[...created].filter(judgedFile).flatMap((f) => namesOf(sandboxRoot, f) ?? []),
    ...[...added].filter(([f]) => !created.has(f) && judgedFile(f)).flatMap(([f, lines]) => namesAdded(sandboxRoot, f, lines)),
  ]);

  // 1) A brand-new module that nothing imports.
  for (const f of created) {
    if (isOrphan(sandboxRoot, f, created, ask)) {
      findings.push({ file: f, symbol: stem(f), kind: 'unused-file', message: `New file ${f} is imported by nothing — dead code. Wire it in or drop it.` });
    }
  }

  // 2) A new export added to an existing file that nothing uses.
  for (const [file, lines] of added) {
    if (created.has(file) || !judgedFile(file)) continue;
    const names = namesAdded(sandboxRoot, file, lines);
    if (!names.length || (!/(^|\/)index\.[cm]?[jt]sx?$/.test(file) && loadedByName(sandboxRoot, file, ask))) continue;
    for (const symbol of names) {
      const where = ask.mentions(symbol);
      if (where && !where.some((other) => other !== file)) {
        // Used further down in the same file is used: only the word `export` is one too many, and that is no reason to stop.
        const here = read(sandboxRoot, file).match(new RegExp(`(?<![\\w$])${symbol.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))?.length ?? 0;
        if (here < 2 || SCRIPT.test(file)) findings.push({ file, symbol, kind: 'unused-export', message: `New export "${symbol}" in ${file} is used nowhere — dead code.` });
      }
    }
  }

  return findings.slice(0, 12);
}

/**
 * Given the files a task CREATED, return the ones nothing imports. Used by the
 * implementer to catch dead code at the source — before it ever reaches review — so
 * it can wire the new module in (or delete it) instead of shipping cruft.
 */
export async function unusedCreatedFiles(sandboxRoot, files = []) {
  const created = new Set(files);
  const ask = lookup(sandboxRoot);
  await ask.learn(files.filter(judgedFile).flatMap((f) => namesOf(sandboxRoot, f) ?? []));
  return files.filter((f) => isOrphan(sandboxRoot, f, created, ask));
}

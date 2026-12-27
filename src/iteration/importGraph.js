import fs from 'node:fs';
import path from 'node:path';
import { languageOf } from '../languages.js';
import { git } from '../sandbox/worktree.js';
import { surfaceOfFile } from './regression.js';

/**
 * Who depends on a file, in the languages people write programs in.
 *
 * In JavaScript, Python, Ruby, Dart, C and with a PHP `require`, a file names the file it needs. Elsewhere it names a
 * package or a namespace, or nothing at all when it stands in the same one. There the question has two halves: can this
 * file see that one, and does it use a name declared there. Both have to be true, or a whole package would depend on
 * each of its files.
 */
const dirOf = (rel) => { const d = path.posix.dirname(rel); return d === '.' ? '' : d; };
const noExt = (rel) => rel.replace(/\.[^./]+$/, '');
const each = (src, re, pick = (m) => m[1]) => [...src.matchAll(re)].map(pick).filter(Boolean);

const SCRIPT = new Set(['javascript', 'typescript', 'vue', 'svelte']);
const JS_IMPORT = /(?:from\s*|require\s*\(\s*|import\s*\(\s*|import\s+|jest\.mock\(\s*|vi\.mock\(\s*)['"]([^'"\n]+)['"]/g;
const JS_EXT = /\.(js|mjs|cjs|jsx|ts|tsx|mts|cts|vue|svelte)$/;
/** `src/a/index.js` and `src/a` are the same module, and so are `a.ts` and the `a.js` that names it. */
const moduleKey = (rel) => rel.replace(JS_EXT, '').replace(/(^|\/)index$/, '');

/** The files a source names by their place. Each is a key of `byKey`, or it is not a file of this project. */
function namedFiles(rel, lang, src) {
  const here = dirOf(rel);
  const from = (spec) => path.posix.normalize(path.posix.join(here, spec));
  if (SCRIPT.has(lang)) {
    return each(src, JS_IMPORT).flatMap((spec) => {
      if (spec.startsWith('.')) return [moduleKey(from(spec))];
      if (!/^[@~]\//.test(spec)) return [];
      // `@/x` is the usual alias for the sources of the project the file is in.
      const out = [];
      for (let d = here; ; d = dirOf(d)) { out.push(moduleKey(path.posix.join(d, 'src', spec.slice(2))), moduleKey(path.posix.join(d, spec.slice(2)))); if (!d) break; }
      return out;
    });
  }
  if (lang === 'python') {
    const out = [];
    for (const m of src.matchAll(/^\s*(?:from\s+(\.*)([\w.]*)\s+import\s+(\([^)]*\)|[^\n#]+)|import\s+([\w.,\s]+))/gm)) {
      const mods = m[4] ? m[4].split(',').map((x) => x.trim().split(/\s/)[0]) : [m[2]];
      const names = (m[3] || '').replace(/[()]/g, '').split(',').map((n) => n.trim().split(/\s/)[0]).filter((n) => /^\w+$/.test(n));
      for (const mod of mods) {
        const at = mod.replace(/\./g, '/');
        // Relative: from the folder of this file. Absolute: from any folder above it, the usual roots included.
        const bases = m[1] ? [path.posix.normalize(path.posix.join(here, '../'.repeat(m[1].length - 1) || '.'))] : null;
        const tops = bases || (() => { const o = ['', 'src', 'lib', 'app']; for (let d = here; d; d = dirOf(d)) o.push(d, `${d}/src`); return o; })();
        for (const top of tops) for (const more of ['', ...names]) out.push(path.posix.normalize(path.posix.join(top, at, more)));
      }
    }
    return out;
  }
  if (lang === 'ruby') return [...each(src, /^\s*require_relative\s*\(?\s*['"]([^'"]+)['"]/gm).map(from), ...each(src, /^\s*require\s*\(?\s*['"]([^'"]+)['"]/gm).flatMap((s) => [s, `lib/${s}`])].map((s) => s.replace(/\.rb$/, ''));
  if (lang === 'dart') return each(src, /^\s*(?:import|export|part)\s+['"]([^'"]+)['"]/gm).map((s) => (/^package:/.test(s) ? `*lib/${s.replace(/^package:[^/]+\//, '')}` : /^dart:/.test(s) ? '' : from(s))).map((s) => s.replace(/\.dart$/, ''));
  if (/^(c|cpp|objc)$/.test(lang)) return each(src, /^\s*#\s*(?:include|import)\s*"([^"]+)"/gm).flatMap((s) => [from(s), `*${path.posix.normalize(s)}`]).map(noExt);
  if (lang === 'php') return each(src, /\b(?:require|include)(?:_once)?\b[^;'"]*['"]\/?([^'"]+\.\w+)['"]/g).map(from).map(noExt);
  return [];
}

/** Where a source stands (its package or namespace), what it lets itself see, and the words it uses. */
const PLACE = {
  go: { near: (rel) => dirOf(rel), sees: (src) => each(src, /"([\w.~/-]+)"/g) },
  java: { near: (_r, src) => /^\s*package\s+([\w.]+)/m.exec(src)?.[1] ?? '', sees: (src) => each(src, /^\s*import\s+(?:static\s+)?([\w.*]+)/gm) },
  csharp: { near: (_r, src) => /^\s*namespace\s+([\w.]+)/m.exec(src)?.[1] ?? '', sees: (src) => each(src, /^\s*(?:global\s+)?using\s+(?:static\s+)?(?:\w+\s*=\s*)?([\w.]+)\s*;/gm) },
  php: { near: (_r, src) => /^\s*namespace\s+([\w\\]+)/m.exec(src)?.[1] ?? '', sees: (src) => each(src, /^\s*use\s+(?:function\s+|const\s+)?([^;(]+);/gm).flatMap((s) => { const g = /^(.*)\{(.*)\}$/s.exec(s.trim()); return g ? g[2].split(',').map((x) => g[1].trim() + x.trim()) : s.split(','); }).map((s) => s.trim().split(/\s+as\s+/i)[0].replace(/^\\/, '')) },
  rust: { near: (rel) => /^(.*?)(?:^|\/)src\//.exec(rel)?.[1] ?? dirOf(rel), sees: () => [] },
  swift: { near: (rel) => /(?:^|\/)Sources\/([^/]+)/.exec(rel)?.[1] ?? '', sees: (src) => each(src, /^\s*(?:@testable\s+)?import\s+(\w+)/gm) },
};
PLACE.kotlin = PLACE.scala = PLACE.groovy = PLACE.java;
const FAMILY = { kotlin: 'jvm', java: 'jvm', scala: 'jvm', groovy: 'jvm' };

/** Can a source that stands in `a` and imports `sees` use what the target declares without saying where it is? */
function canSee(lang, a, target, modules) {
  if (lang === 'go') return a.near === target.near || modules.some((m) => a.sees.includes([m.name, target.near.slice(m.dir.length).replace(/^\//, '')].filter(Boolean).join('/')) && (target.near === m.dir || !m.dir || target.near.startsWith(`${m.dir}/`)));
  if (lang === 'rust') return a.near === target.near || a.words.has(modules.find((m) => m.dir === target.near)?.name);
  if (lang === 'csharp') return a.near === target.near || a.near.startsWith(`${target.near}.`) || a.sees.includes(target.near) || a.sees.some((s) => s.startsWith(`${target.near}.`));
  if (lang === 'php') return a.near === target.near || a.sees.some((s) => s.slice(0, s.lastIndexOf('\\')) === target.near || s === target.near);
  if (lang === 'swift') return !target.near || a.near === target.near || a.sees.includes(target.near);
  return a.near === target.near || a.sees.some((s) => s === `${target.near}.*` || (s.startsWith(`${target.near}.`) && !/^[a-z]/.test(s.slice(target.near.length + 1)) ) || (s.startsWith(`${target.near}.`) && [...target.names].some((n) => s === `${target.near}.${n}`)));
}

/** Words that every program uses: finding one says nothing about where it comes from. */
const COMMON = new Set('new get set run main init from into String Error Result Config Options len map add default close open read write next value name data list item index string'.split(' '));

/**
 * @param {Array<{file:string}>} files  what is looked at
 * @param {(rel) => string} read
 */
export function buildImportGraph(files, read) {
  const byKey = new Map(); // file, or the end of its path → those that name it
  const nodes = new Map();
  const modules = { go: [], rust: [] };

  for (const { file } of files) {
    const lang = languageOf(file);
    let src;
    try { src = read(file); } catch { continue; }
    for (const key of new Set(namedFiles(file, lang, src))) {
      if (!key) continue;
      if (!byKey.has(key)) byKey.set(key, new Set());
      byKey.get(key).add(file);
    }
    const place = PLACE[lang];
    if (place) {
      nodes.set(file, { lang, family: FAMILY[lang] || lang, near: place.near(file, src), sees: place.sees(src), words: new Set(src.match(/[A-Za-z_]\w*/g) || []) });
    }
  }
  for (const [lang, name, re] of [['go', 'go.mod', /^module\s+(\S+)/m], ['rust', 'Cargo.toml', /^\s*name\s*=\s*"([^"]+)"/m]]) {
    const dirs = new Set([...nodes].filter(([, n]) => n.lang === lang).flatMap(([f]) => { const out = ['']; for (let d = dirOf(f); d; d = dirOf(d)) out.push(d); return out; }));
    for (const dir of dirs) { try { const m = re.exec(read(path.posix.join(dir, name))); if (m) modules[lang].push({ dir, name: lang === 'rust' ? m[1].replace(/-/g, '_') : m[1] }); } catch { /* no module of that language starts here */ } }
  }

  /** The files that use this one, itself excluded. */
  function dependentsOf(rel) {
    const lang = languageOf(rel);
    const key = SCRIPT.has(lang) ? moduleKey(rel) : noExt(rel).replace(/\/__init__$/, '');
    const out = new Set(byKey.get(key));
    if (lang === 'dart' || /^(c|cpp|objc)$/.test(lang)) for (const [k, who] of byKey) if (k.startsWith('*') && (key === k.slice(1) || key.endsWith(`/${k.slice(1)}`))) for (const f of who) out.add(f);

    const target = nodes.get(rel);
    if (target) {
      let names = [];
      try { names = [...surfaceOfFile(rel, read(rel))]; } catch { /* a file that is not there yet has no dependents */ }
      target.names = new Set(names.filter((n) => /^[A-Za-z_]\w{2,}$/.test(n) && !COMMON.has(n)));
      if (target.names.size) {
        // In a crate every name is seen from everywhere once it is brought in, so the module has to be named too.
        const module = lang === 'rust' ? path.posix.basename(noExt(rel)).replace(/^(mod|lib|main)$/, '') || path.posix.basename(dirOf(rel)) : null;
        for (const [file, n] of nodes) {
          if (file === rel || n.family !== target.family || out.has(file)) continue;
          if (![...target.names].some((w) => n.words.has(w))) continue;
          if (module && !['src', ''].includes(module) && !n.words.has(module) && !n.words.has('super')) continue;
          if (canSee(lang, n, target, modules[lang] || [])) out.add(file);
        }
      }
    }
    out.delete(rel);
    return [...out];
  }
  return { dependentsOf };
}

/** Does a file still import `gone`, a file that is not there any more? Only where a file names a file. */
export function stillImported(root, gone) {
  const lang = languageOf(gone);
  const stem = path.posix.basename(noExt(gone)).replace(/^(index|__init__)$/, '') || path.posix.basename(dirOf(gone));
  let files = [];
  try { files = git(['grep', '--untracked', '-lwF', '-z', '-e', stem], root).split('\0').filter(Boolean); } catch { return false; } // git answers 1 when nothing is found
  const key = SCRIPT.has(lang) ? moduleKey(gone) : noExt(gone).replace(/\/__init__$/, '');
  return files.some((f) => {
    const l = languageOf(f);
    if (l !== lang && !(SCRIPT.has(l) && SCRIPT.has(lang))) return false;
    try { return namedFiles(f, l, fs.readFileSync(path.join(root, f), 'utf8')).includes(key); } catch { return false; }
  });
}

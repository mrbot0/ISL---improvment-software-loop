import fs from 'node:fs';
import path from 'node:path';
import { repoFiles } from './projectRoots.js';

/**
 * WHAT A PROJECT DEPENDS ON, in the words of its own package manager.
 *
 * Read from the lock file when there is one, because that is what is really installed; otherwise from the
 * manifest, and then only the versions written in full: "at least 2.0" is not a version anybody can look up.
 * Those are counted apart (`loose`), and so are the packages taken from an address; a list that cannot be read
 * is kept and marked (`unreadable`). "Nothing found" is never said about something nobody looked at.
 *
 * The ecosystem names are the ones of osv.dev.
 */

const json = (s) => JSON.parse(s) ?? {}; // one that is not JSON throws, and the list is marked unreadable
const all = (s, re) => [...String(s).matchAll(re)];
const EXACT = /^[vV]?\d[\w.+!-]*$/;

/** `[[package]]` tables: Cargo, Poetry, uv, PDM. `skip` leaves out the project's own packages. */
const tomlPackages = (src, skip = () => false) => src.split(/^\[\[package\]\]\s*$/m).slice(1)
  .map((block) => block.split(/^\[/m)[0]) // its own lines, not the tables that follow
  .filter((block) => !skip(block))
  .map((block) => ({ name: /^name\s*=\s*"([^"]+)"/m.exec(block)?.[1], version: /^version\s*=\s*"([^"]+)"/m.exec(block)?.[1] }));

const REQUIREMENTS = /^requirements[\w.-]*\.txt$/;
const requirements = (src) => src.split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*$/, '').trim()).filter(Boolean)
  .map((l) => {
    if (l.startsWith('-')) {
      const [, option, value = ''] = /^(--?[\w-]+)(?:[\s=]+(.*))?$/.exec(l) || [];
      // Another list: one named like this one is read by itself. An address, or a folder that is not this project.
      const another = /^(-r|--requirement)$/.test(option) && !REQUIREMENTS.test(path.posix.basename(value.trim()));
      const elsewhere = /^(-e|--editable)$/.test(option) && !/^\.\/?(\[.*\])?$/.test(value.trim());
      return another || elsewhere ? { name: value.trim() || l, version: null } : null;
    }
    const m = /^([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*(.*)$/.exec(l.split(';')[0]);
    if (!m || /^@|:\/\//.test(m[2])) return { name: m?.[1] || l, version: null };
    return { name: m[1], version: /^={2,3}\s*([^\s,*]+)$/.exec(m[2].trim())?.[1] ?? null };
  }).filter(Boolean);

const properties = (src) => Object.fromEntries(all(/<properties>([\s\S]*?)<\/properties>/.exec(src)?.[1] || '', /<([\w.-]+)>([^<]*)<\/\1>/g).map((m) => [m[1], m[2].trim()]));
function pom(src) {
  const known = { ...properties(src), 'project.version': /<version>([^<]+)<\/version>/.exec(src.replace(/<parent>[\s\S]*?<\/parent>/, ''))?.[1] };
  const value = (v) => String(v || '').trim().replace(/\$\{([^}]+)\}/g, (whole, k) => known[k] ?? whole);
  return all(src, /<dependency>([\s\S]*?)<\/dependency>/g).map(([, d]) => {
    const at = (tag) => value(new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(d)?.[1]);
    return { name: `${at('groupId')}:${at('artifactId')}`, version: at('version') };
  });
}

/** `name@range, name@range:` then its version. The first form is Yarn 1, the second the ones after. */
const yarn = (src) => all(src, /^"?((?:@[^@/\s"]+\/)?[^@\s"]+)@[^\n]*:\r?\n\s+version:?\s+"?([^"\s]+)"?/gm)
  .filter((m) => !/^__metadata/.test(m[1]) && !/@workspace:/.test(m[0].split('\n')[0]))
  .map((m) => ({ name: m[1], version: m[2] }));

const pnpm = (src) => all(/^packages:\s*$([\s\S]*?)(?=^\S|(?![\s\S]))/m.exec(src)?.[1] || '', /^ {2}'?\/?((?:@[^@/\s']+\/)?[^@/\s']+)[@/](\d[^\s:'()]*)/gm)
  .map((m) => ({ name: m[1], version: m[2] }));

function npmLock(src) {
  const lock = json(src);
  if (lock.packages) {
    return Object.entries(lock.packages).filter(([at, p]) => at.includes('node_modules/') && !p.link && p.version)
      .map(([at, p]) => ({ name: p.name || at.split('node_modules/').pop(), version: p.version, license: p.license }));
  }
  const out = [];
  const walk = (deps) => { for (const [name, d] of Object.entries(deps || {})) { out.push({ name, version: d.version }); walk(d.dependencies); } };
  walk(lock.dependencies);
  return out;
}

function goMod(src) {
  const text = src.replace(/\/\/.*$/gm, '');
  const lines = [...all(text, /^require\s*\(([\s\S]*?)^\)/gm).flatMap((m) => m[1].split('\n')), ...all(text, /^require\s+([^(\n]+)$/gm).map((m) => m[1])];
  return lines.map((l) => /^\s*(\S+)\s+(v\S+)/.exec(l)).filter(Boolean).map((m) => ({ name: m[1], version: m[2] }));
}

const gemLock = (src) => all(/^GEM\s*$([\s\S]*?)(?=^\S|(?![\s\S]))/m.exec(src)?.[1] || '', /^ {4}([\w.-]+) \(([^)\s]+)\)\s*$/gm)
  .map((m) => ({ name: m[1], version: m[2].replace(/-(?:x86_64|x86|arm64|aarch64|java|x64|universal).*$/, '') }));

const pubLock = (src) => all(src, /^ {2}(\w+):\r?\n((?: {4}.*\r?\n?)+)/gm)
  .filter((m) => /source:\s*hosted/.test(m[2]))
  .map((m) => ({ name: m[1], version: /^ {4}version:\s*"?([^"\s]+)/m.exec(m[2])?.[1] }));

/* Manifests with no lock file: what is installed changes from day to day, and only a version written in full is one. */

const LOCAL = /^(?:file|link|portal|workspace):/;
const packageJson = (src) => { const p = json(src); return Object.entries({ ...p.dependencies, ...p.devDependencies, ...p.optionalDependencies }).filter(([, v]) => !LOCAL.test(v)).map(([name, version]) => ({ name, version })); };
const composerJson = (src) => { const p = json(src); return Object.entries({ ...p.require, ...p['require-dev'] }).filter(([name]) => name.includes('/')).map(([name, version]) => ({ name, version })); };

/** `[name, text]` of every table of a TOML file. */
const tables = (src) => { const p = src.split(/^\[\[?([^\]\n]+)\]\]?\s*$/m); return p.slice(1).flatMap((name, i) => (i % 2 ? [] : [[name.trim(), p[i + 2] || '']])); };
const strings = (list) => all(list, /"([^"\n]*)"|'([^'\n]*)'/g).map((m) => m[1] ?? m[2]).join('\n');
function pyproject(src) {
  return tables(src).flatMap(([name, body]) => {
    if (name === 'project') return requirements(strings(/^dependencies\s*=\s*\[([\s\S]*?)\]\s*$/m.exec(body)?.[1] || ''));
    if (/^(?:project\.optional-dependencies|dependency-groups)$/.test(name)) return requirements(strings(all(body, /^[\w-]+\s*=\s*\[([\s\S]*?)\]\s*$/gm).map((m) => m[1]).join('\n')));
    if (!/^tool\.poetry\.(?:group\.[\w-]+\.)?(?:dev-)?dependencies$/.test(name)) return [];
    return all(body, /^([\w.-]+)\s*=\s*(.+)$/gm).filter((m) => m[1] !== 'python').map((m) => ({ name: m[1], version: /^"={0,2}(\d[^"*]*)"/.exec(m[2])?.[1] ?? null }));
  });
}
const cargoToml = (src) => tables(src).flatMap(([name, body]) => {
  const one = /(?:^|\.)(?:dev-|build-)?dependencies\.([\w-]+)$/.exec(name);
  if (one) return /^path\s*=/m.test(body) ? [] : [{ name: one[1], version: null }];
  if (!/(?:^|\.)(?:dev-|build-)?dependencies$/.test(name)) return [];
  return all(body, /^([\w-]+)\s*=\s*(.+)$/gm).filter((m) => !/\bpath\s*=/.test(m[2])).map((m) => ({ name: m[1], version: null })); // "1.2.3" means "1.2.3 or later" there
});
const gemfile = (src) => all(src, /^\s*gem\s*\(?\s*['"]([\w.-]+)['"](.*)$/gm).filter((m) => !/\bpath:|:path\b/.test(m[2])).map((m) => ({ name: m[1], version: /^\s*,\s*['"](?:=\s*)?(\d[\w.]*)['"]\s*\)?\s*$/.exec(m[2])?.[1] ?? null }));
const pubspec = (src) => all(src, /^(?:dev_)?dependencies:\s*$\r?\n((?:[ \t]+.*(?:\r?\n|$)|\s*\r?\n)*)/gm)
  .flatMap((m) => all(m[1], /^ {2}(\w+):[ \t]*(.*)(?:\r?\n {4}(sdk|path):)?/gm)).filter((m) => !m[3]).map((m) => ({ name: m[1], version: m[2].trim() || null }));
const mixExs = (src) => all(src, /\{:(\w+),\s*(?:"(?:==\s*)?([^"]+)")?([^}]*)\}/g).filter((m) => m[2] || /\b(?:git|github):/.test(m[3])).map((m) => ({ name: m[1], version: m[2] || null }));

/** `[file name, ecosystem, reader, is it a lock file]`, in the order they are preferred. */
const READERS = [
  [/^(?:package-lock|npm-shrinkwrap)\.json$/, 'npm', npmLock, true],
  [/^yarn\.lock$/, 'npm', yarn, true],
  [/^pnpm-lock\.yaml$/, 'npm', pnpm, true],
  [/^(?:poetry|uv|pdm)\.lock$/, 'PyPI', (s) => tomlPackages(s, (b) => /^source\s*=\s*\{\s*(?:virtual|editable)/m.test(b)), true],
  [/^Pipfile\.lock$/, 'PyPI', (s) => { const l = json(s); return Object.entries({ ...l.default, ...l.develop }).map(([name, d]) => ({ name, version: String(d.version || '').replace(/^==/, '') })); }, true],
  [REQUIREMENTS, 'PyPI', requirements, false],
  [/^pyproject\.toml$/, 'PyPI', pyproject, false],
  [/^go\.mod$/, 'Go', goMod, true],
  [/^Cargo\.lock$/, 'crates.io', (s) => tomlPackages(s, (b) => !/^source\s*=/m.test(b)), true],
  [/^Gemfile\.lock$/, 'RubyGems', gemLock, true],
  [/^composer\.lock$/, 'Packagist', (s) => { const l = json(s); return [...(l.packages || []), ...(l['packages-dev'] || [])].map((p) => ({ name: p.name, version: String(p.version || '').replace(/^v/, ''), license: [p.license].flat().filter(Boolean).join(' OR ') || undefined })); }, true],
  [/^packages\.lock\.json$/, 'NuGet', (s) => Object.values(json(s).dependencies || {}).flatMap((f) => Object.entries(f).filter(([, d]) => d.resolved).map(([name, d]) => ({ name, version: d.resolved }))), true],
  [/\.(?:cs|fs|vb)proj$|^Directory\.Packages\.props$/, 'NuGet', (s) => all(s, /<Package(?:Reference|Version)\b([^>]*)>/g).map(([, a]) => ({ name: /\bInclude="([^"]+)"/.exec(a)?.[1], version: /\bVersion="([^"]+)"/.exec(a)?.[1] })), false],
  [/^gradle\.lockfile$/, 'Maven', (s) => all(s, /^([\w.-]+:[\w.-]+):([^=\s]+)=/gm).map((m) => ({ name: m[1], version: m[2] })), true],
  [/^pom\.xml$/, 'Maven', pom, false],
  [/^build\.gradle(?:\.kts)?$/, 'Maven', (s) => all(s, /['"]([\w.-]+:[\w.-]+):([\w.+-]+)(?:@\w+)?['"]/g).map((m) => ({ name: m[1], version: m[2] })), false],
  [/^pubspec\.lock$/, 'Pub', pubLock, true],
  [/^mix\.lock$/, 'Hex', (s) => all(s, /"[^"]+":\s*\{:hex,\s*:"?([\w-]+)"?,\s*"([^"]+)"/g).map((m) => ({ name: m[1], version: m[2] })), true],
  [/^package\.json$/, 'npm', packageJson, false],
  [/^Cargo\.toml$/, 'crates.io', cargoToml, false],
  [/^Gemfile$/, 'RubyGems', gemfile, false],
  [/^composer\.json$/, 'Packagist', composerJson, false],
  [/^pubspec\.yaml$/, 'Pub', pubspec, false],
  [/^mix\.exs$/, 'Hex', mixExs, false],
];

const TOO_BIG = 30_000_000;
/** What a reader finds in a file, or null when nobody can tell. */
function readList(file, reader) {
  try {
    return fs.statSync(file).size > TOO_BIG ? null : reader(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** The folders above this one, the nearest first. */
const above = (dir) => (dir === '.' ? [] : [path.posix.dirname(dir), ...above(path.posix.dirname(dir))]);

/**
 * Every set of dependencies in a repository.
 * @returns {Array<{dir:string, ecosystem:string, file:string, locked:boolean, loose:number, unreadable:boolean,
 *   packages:Array<{name:string, version:string, license?:string}>}>}
 */
export function readDependencies(root, { files = repoFiles(root) } = {}) {
  const found = new Map();
  for (const file of files) {
    const name = path.posix.basename(file);
    const rank = READERS.findIndex(([re]) => re.test(name));
    if (rank < 0) continue;
    const [, ecosystem, , locked] = READERS[rank];
    const dir = path.posix.dirname(file);
    const key = `${dir}\0${ecosystem}`;
    const set = found.get(key) || { dir, ecosystem, sources: [] };
    set.sources.push({ file, rank, locked });
    found.set(key, set);
  }
  const locked = (dir, ecosystem) => found.get(`${dir}\0${ecosystem}`)?.sources.some((s) => s.locked);
  return [...found.values()]
    // A member of a workspace: the lock file of the folder above holds what it uses.
    .filter(({ dir, ecosystem, sources }) => sources.some((s) => s.locked) || !above(dir).some((d) => locked(d, ecosystem)))
    .map(({ dir, ecosystem, sources }) => {
      sources.sort((a, b) => a.rank - b.rank);
      // One lock file says it all. Without one, every manifest adds its part (requirements.txt, requirements-dev.txt).
      const use = sources[0].locked ? sources.slice(0, 1) : sources.filter((s) => !s.locked);
      const packages = new Map();
      let loose = 0;
      let unreadable = false;
      for (const s of use) {
        const list = readList(path.join(root, s.file), READERS[s.rank][2]);
        if (!list) { unreadable = true; continue; }
        for (const p of list) {
          if (!p?.name || /[<>{}$]/.test(p.name)) continue;
          if (!p.version || !EXACT.test(p.version)) { loose++; continue; }
          packages.set(`${p.name}@${p.version}`, p);
        }
      }
      return { dir, ecosystem, file: use[0].file, locked: use[0].locked, loose, unreadable, packages: [...packages.values()] };
    }).filter((d) => d.packages.length || d.loose || d.unreadable).sort((a, b) => a.dir.localeCompare(b.dir) || a.ecosystem.localeCompare(b.ecosystem));
}

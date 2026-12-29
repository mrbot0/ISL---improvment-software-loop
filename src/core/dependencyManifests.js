import fs from 'node:fs';
import path from 'node:path';
import { matches } from '../glob.js';
import { repoFiles } from './projectRoots.js';
import { parseToml } from './toml.js';

/**
 * WHAT A PROJECT DEPENDS ON, in the words of its own package manager.
 *
 * Read from the lock file when there is one, because that is what is really installed; otherwise from the
 * manifest, and then only the versions written in full: "at least 2.0" is not a version anybody can look up.
 * Those are counted apart (`loose`), and so are the packages taken from an address; a list that cannot be read
 * is kept and marked (`unreadable`). "Nothing found" is never said about something nobody looked at.
 *
 * A reader answers `{name, version}` for each package, `{name, version: null}` for one whose version nobody can
 * tell, `{local: true}` for what is part of the project itself, and throws when it does not understand the file.
 *
 * The ecosystem names are the ones of osv.dev.
 */

function json(src) {
  const v = JSON.parse(src);
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
  return v;
}
const all = (s, re) => [...String(s).matchAll(re)];
const EXACT = /^[vV]?\d[\w.+!-]*$/;
const LOCAL = { local: true };
const UNKNOWN = { name: 'unknown', version: null };
const pairs = (...tables) => tables.flatMap((t) => Object.entries(t || {}));

/* ------------------------------- lock files ------------------------------- */

/** `[[package]]` tables: Cargo, Poetry, uv, PDM. `own` recognises the project's own packages. */
const tomlPackages = (src, own) => (parseToml(src).package || []).map((p) => (own(p) ? LOCAL : { name: p.name, version: p.version }));

/** `name@range, name@range:` then its version. The first form is Yarn 1, the second the ones after. */
const yarn = (src) => all(src, /^"?((?:@[^@/\s"]+\/)?[^@\s"]+)@[^\n]*:\r?\n\s+version:?\s+"?([^"\s]+)"?/gm)
  .map((m) => (/@workspace:/.test(m[0].split('\n')[0]) ? LOCAL : { name: m[1], version: m[2] }));

const pnpm = (src) => all(/^packages:\s*$([\s\S]*?)(?=^\S|(?![\s\S]))/m.exec(src)?.[1] || '', /^ {2}'?\/?((?:@[^@/\s']+\/)?[^@/\s']+)[@/](\d[^\s:'()]*)?/gm)
  .map((m) => ({ name: m[1], version: m[2] }));

function npmLock(src) {
  const lock = json(src);
  if (lock.packages) {
    return Object.entries(lock.packages).filter(([at]) => at.includes('node_modules/'))
      .map(([at, p]) => (p.link ? LOCAL : { name: p.name || at.split('node_modules/').pop(), version: p.version, license: p.license }));
  }
  const out = [];
  const walk = (deps) => { for (const [name, d] of Object.entries(deps || {})) { out.push({ name, version: d.version }); walk(d.dependencies); } };
  walk(lock.dependencies);
  return out;
}

function goMod(src) {
  const text = src.replace(/\/\/.*$/gm, '');
  const lines = (word) => [...all(text, new RegExp(`^${word}\\s*\\(([\\s\\S]*?)^\\)`, 'gm')).flatMap((m) => m[1].split('\n')), ...all(text, new RegExp(`^${word}\\s+([^(\\n]+)$`, 'gm')).map((m) => m[1])];
  // `replace a v1 => b v2` is only about that version of a; without one, about all of them.
  const instead = new Map(lines('replace').map((l) => /^\s*(\S+)(?:\s+(v\S+))?\s+=>\s+(\S+)(?:\s+(v\S+))?/.exec(l)).filter(Boolean)
    .map((m) => [m[2] ? `${m[1]}@${m[2]}` : m[1], m[4] ? { name: m[3], version: m[4] } : LOCAL]));
  return lines('require').map((l) => /^\s*(\S+)\s+(v\S+)/.exec(l)).filter(Boolean)
    .map((m) => instead.get(`${m[1]}@${m[2]}`) || instead.get(m[1]) || { name: m[1], version: m[2] });
}

/** What comes from an address (GIT) has a version of its own that no public list knows. */
const gemLock = (src) => all(src, /^(GEM|GIT|PATH)\s*$([\s\S]*?)(?=^\S|(?![\s\S]))/gm).flatMap(([, kind, body]) => all(body, /^ {4}([\w.-]+)(?: \(([^)\s]+)\))?\s*$/gm)
  .map((m) => (kind === 'PATH' ? LOCAL : { name: m[1], version: kind === 'GEM' ? m[2]?.replace(/-(?:x86_64|x86|arm64|aarch64|java|x64|universal).*$/, '') : null })));

const pubLock = (src) => all(src, /^ {2}(\w+):\r?\n((?: {4}.*\r?\n?)+)/gm).map(([, name, body]) => {
  const source = /source:\s*"?(\w+)/.exec(body)?.[1];
  return source === 'path' || source === 'sdk' ? LOCAL : { name, version: source === 'hosted' ? /^ {4}version:\s*"?([^"\s]+)/m.exec(body)?.[1] : null };
});

const mixLock = (src) => all(src, /"([^"]+)":\s*\{:(\w+),\s*:?"?([\w-]+)"?,\s*"([^"]+)"/g).map((m) => (m[2] === 'hex' ? { name: m[3], version: m[4] } : { name: m[1], version: null }));

const pipfileLock = (src) => { const l = json(src); return pairs(l.default, l.develop).map(([name, d]) => (d.path ? LOCAL : { name, version: String(d.version || '').replace(/^==/, '') })); };
const composerLock = (src) => { const l = json(src); return [...(l.packages || []), ...(l['packages-dev'] || [])].map((p) => ({ name: p.name, version: String(p.version || '').replace(/^v/, ''), license: [p.license].flat().filter(Boolean).join(' OR ') || undefined })); };
const nugetLock = (src) => Object.values(json(src).dependencies || {}).flatMap((f) => Object.entries(f).map(([name, d]) => (d.type === 'Project' ? LOCAL : { name, version: d.resolved })));

/* -------------------------------- manifests ------------------------------- */

const REQUIREMENTS = /^requirements[\w.-]*\.txt$/;
/** Options that say how to install, not what. */
const HOW = /^(?:-i|--index-url|--extra-index-url|--no-index|-f|--find-links|--no-binary|--only-binary|--prefer-binary|--require-hashes|--pre|--trusted-host|--use-feature|-c|--constraint|--hash)$/;

/** One line the way pip reads it: `flask[async]==2.0.1 ; python_version > "3" --hash=…`. */
function requirement(line) {
  const text = line.replace(/\s--[\w-]+(?:[= ].*)?$/, '').split(';')[0].trim();
  const m = /^([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*(.*)$/.exec(text);
  return m ? { name: m[1], version: /^={2,3}\s*([^\s,*]+)$/.exec(m[2].trim())?.[1] ?? null } : UNKNOWN;
}

function requirements(src, { file, files }) {
  return src.replace(/\\\r?\n/g, ' ').split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*$/, '').trim()).filter(Boolean).map((l) => {
    if (!l.startsWith('-')) return requirement(l);
    const [, option, value] = /^(--[\w-]+|-\w)[\s=]*(.*)$/.exec(l) || [];
    const about = String(value || '').trim();
    if (HOW.test(option)) return LOCAL;
    if (/^(?:-e|--editable)$/.test(option)) return /^\.\/?(?:\[.*\])?$/.test(about) ? LOCAL : UNKNOWN;
    // Another list. One this program reads by itself is counted there.
    const other = path.posix.normalize(path.posix.join(path.posix.dirname(file), about));
    const readApart = /^(?:-r|--requirement)$/.test(option) && !/:\/\//.test(about) && REQUIREMENTS.test(path.posix.basename(other)) && files.includes(other);
    return readApart ? LOCAL : UNKNOWN;
  });
}

const texts = (list) => (Array.isArray(list) ? list : [UNKNOWN]).filter((x) => !x?.['include-group']).map((x) => (typeof x === 'string' ? requirement(x) : UNKNOWN));
/** `"1.2"` is exactly 1.2 for Poetry; anything with a sign in front is a range. */
const poetry = ([name, v]) => (v?.path ? LOCAL : { name, version: v?.git || v?.url ? null : String(v?.version ?? v).replace(/^==\s*/, '') });
function pyproject(src) {
  const { project = {}, tool = {}, 'dependency-groups': groups } = parseToml(src);
  const p = tool.poetry || {};
  return [
    ...texts(project.dependencies ?? []),
    ...(project.dynamic || []).filter((x) => /dependencies$/.test(x)).map(() => UNKNOWN), // written in another file
    ...pairs(project['optional-dependencies'], groups, tool.pdm?.['dev-dependencies'], { uv: tool.uv?.['dev-dependencies'] ?? [] }).flatMap(([, list]) => texts(list)),
    ...pairs(p.dependencies, p['dev-dependencies'], ...Object.values(p.group || {}).map((g) => g.dependencies)).filter(([name]) => name !== 'python').map(poetry),
  ];
}
const setupPy = (src) => { if (/install_requires|requires\s*=/.test(src)) throw new Error('written in a program, not in a list'); return []; };

const CARGO = ['dependencies', 'dev-dependencies', 'build-dependencies'];
/** `"1.2.3"` means "1.2.3 or later" here, and only `"=1.2.3"` is that version. */
const crate = ([name, v]) => (v?.path ? LOCAL : { name: v?.package || name, version: /^=\s*(\S+)$/.exec(v?.version ?? v)?.[1] ?? null });
const cargoToml = (src) => { const t = parseToml(src); return [t, t.workspace || {}, ...Object.values(t.target || {})].flatMap((x) => pairs(...CARGO.map((k) => x[k]))).map(crate); };

const NPM_LOCAL = /^(?:file|link|portal|workspace):/;
const packageJson = (src) => { const p = json(src); return pairs(p.dependencies, p.devDependencies, p.optionalDependencies).map(([name, version]) => (NPM_LOCAL.test(version) ? LOCAL : { name, version })); };
const composerJson = (src) => { const p = json(src); return pairs(p.require, p['require-dev']).filter(([name]) => name.includes('/')).map(([name, version]) => ({ name, version })); };

const properties = (src) => Object.fromEntries(all(/<properties>([\s\S]*?)<\/properties>/.exec(src)?.[1] || '', /<([\w.-]+)>([^<]*)<\/\1>/g).map((m) => [m[1], m[2].trim()]));
function pom(src) {
  const known = { ...properties(src), 'project.version': /<version>([^<]+)<\/version>/.exec(src.replace(/<parent>[\s\S]*?<\/parent>/, ''))?.[1] };
  const value = (v) => String(v || '').trim().replace(/\$\{([^}]+)\}/g, (whole, k) => known[k] ?? whole);
  return all(src, /<dependency>([\s\S]*?)<\/dependency>/g).map(([, d]) => {
    const at = (tag) => value(new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(d)?.[1]);
    return { name: `${at('groupId')}:${at('artifactId')}`, version: at('version') };
  });
}

const COORDINATE = /['"]([\w.-]+:[\w.-]+):([\w.+-]+)(?:@\w+)?['"]/g;
/** A line that asks for a package: with its version, from this project, or with the version written elsewhere. */
const gradle = (src) => [
  ...all(src, COORDINATE).map((m) => ({ name: m[1], version: m[2] })),
  ...all(src, /^\s*(?:\w*(?:[iI]mplementation|[aA]pi|[cC]ompile(?:Only)?|[rR]untime(?:Only)?|[pP]rocessor)|kapt|ksp|classpath)[\s(]+(.+)$/gm)
    .filter((m) => !new RegExp(COORDINATE.source).test(m[1]) && !/^\s*[={]/.test(m[1])).map((m) => (/\b(?:project|files|fileTree|gradleApi|localGroovy)\s*\(/.test(m[1]) ? LOCAL : UNKNOWN)),
];
const csproj = (src) => all(src, /<Package(?:Reference|Version)\b([^>]*)>/g).map(([, a]) => ({ name: /\bInclude="([^"]+)"/.exec(a)?.[1], version: /\bVersion="([^"]+)"/.exec(a)?.[1] })).map((p) => (p.name ? p : LOCAL));
const gemfile = (src) => all(src, /^\s*gem[\s(]+(.*)$/gm).map(([, rest]) => {
  const m = /^['"]([\w.-]+)['"](.*)$/.exec(rest);
  if (!m) return UNKNOWN;
  return /\bpath:|:path\b/.test(m[2]) ? LOCAL : { name: m[1], version: /^\s*,\s*['"](?:=\s*)?(\d[\w.]*)['"]\s*\)?\s*$/.exec(m[2])?.[1] ?? null };
});
const pubspec = (src) => all(src, /^(?:dev_)?dependencies:\s*$\r?\n((?:[ \t]+.*(?:\r?\n|$)|\s*\r?\n)*)/gm)
  .flatMap((m) => all(m[1], /^ {2}(\w+):[ \t]*(.*)(?:\r?\n {4}(sdk|path):)?/gm)).map((m) => (m[3] ? LOCAL : { name: m[1], version: m[2].trim() }));
const mixExs = (src) => all(src, /\{:(\w+),([^}]*)\}/g).filter((m) => /"|\b(?:git|github|path|in_umbrella):/.test(m[2]))
  .map((m) => (/\b(?:path|in_umbrella):/.test(m[2]) ? LOCAL : { name: m[1], version: /^\s*"(?:==\s*)?([^"]+)"/.exec(m[2])?.[1] ?? null }));

/**
 * `[file name, ecosystem, reader, is it a lock file, a line that says there is something]`, in the order they are
 * preferred. The last one is for the formats read by looking for a shape: when nothing has it and yet something is
 * written there, the shape is not the one this program knows.
 */
const READERS = [
  [/^(?:package-lock|npm-shrinkwrap)\.json$/, 'npm', npmLock, true],
  [/^yarn\.lock$/, 'npm', yarn, true, /^[^#\s].*@.*:\s*$/m],
  [/^pnpm-lock\.yaml$/, 'npm', pnpm, true, /^packages:\s*\n\s+\S/m],
  [/^(?:poetry|uv|pdm)\.lock$/, 'PyPI', (s) => tomlPackages(s, (p) => p.source?.virtual || p.source?.editable), true],
  [/^Pipfile\.lock$/, 'PyPI', pipfileLock, true],
  [REQUIREMENTS, 'PyPI', requirements, false],
  [/^pyproject\.toml$/, 'PyPI', pyproject, false],
  [/^setup\.(?:py|cfg)$/, 'PyPI', setupPy, false],
  [/^go\.mod$/, 'Go', goMod, true, /^\s*(?:require\s+)?\S+\s+v\d/m],
  [/^Cargo\.lock$/, 'crates.io', (s) => tomlPackages(s, (p) => !p.source), true],
  [/^Gemfile\.lock$/, 'RubyGems', gemLock, true, /^\s*specs:\s*\n\s+\S/m],
  [/^composer\.lock$/, 'Packagist', composerLock, true],
  [/^packages\.lock\.json$/, 'NuGet', nugetLock, true],
  [/\.(?:cs|fs|vb)proj$|^Directory\.Packages\.props$/, 'NuGet', csproj, false, /<Package(?:Reference|Version)\b/],
  [/^gradle\.lockfile$/, 'Maven', (s) => all(s, /^([\w.-]+:[\w.-]+):([^=\s]+)=/gm).map((m) => ({ name: m[1], version: m[2] })), true, /^[\w.-]+:[\w.-]+:/m],
  [/^pom\.xml$/, 'Maven', pom, false, /<dependency\b/],
  [/^build\.gradle(?:\.kts)?$/, 'Maven', gradle, false],
  [/^pubspec\.lock$/, 'Pub', pubLock, true, /^packages:\s*\n\s+\S/m],
  [/^mix\.lock$/, 'Hex', mixLock, true, /"[^"]+":\s*\{/],
  [/^package\.json$/, 'npm', packageJson, false],
  [/^Cargo\.toml$/, 'crates.io', cargoToml, false],
  [/^Gemfile$/, 'RubyGems', gemfile, false],
  [/^composer\.json$/, 'Packagist', composerJson, false],
  [/^pubspec\.yaml$/, 'Pub', pubspec, false, /^(?:dev_)?dependencies:\s*\n\s+\w/m],
  [/^mix\.exs$/, 'Hex', mixExs, false],
];

/** Whether a file says which libraries a project uses (`manifest`), or was written by a package manager from that one (`lock`). */
export function listOfLibraries(file) {
  const name = path.posix.basename(file);
  if (name === 'go.sum') return 'lock';
  const r = name === 'go.mod' ? null : READERS.find(([re]) => re.test(name));
  return name === 'go.mod' || (r && !r[3]) ? 'manifest' : r ? 'lock' : null;
}

/** What a list of libraries says, as the text it is: name and version as it was written. Nothing, when it cannot be read. */
export function librariesIn(file, text) {
  const r = READERS.find(([re]) => re.test(path.posix.basename(file)));
  try { return r ? r[2](String(text).replace(/^\uFEFF/, ''), { file, files: [file] }).filter((p) => p.name) : []; } catch { return []; }
}

const TOO_BIG = 30_000_000;
function textOf(file) {
  if (fs.statSync(file).size > TOO_BIG) throw new Error('too big');
  return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
}

/** What a reader finds in a file, or null when nobody can tell. */
function readList(root, file, [, , reader, , something], files) {
  try {
    const src = textOf(path.join(root, file));
    const list = reader(src, { file, files });
    return !list.length && something?.test(src) ? null : list;
  } catch {
    return null;
  }
}

/* -------------------------------- workspaces ------------------------------ */

const yamlList = (src, name) => all(new RegExp(`^${name}:[ \\t]*\\r?\\n((?:[ \\t]*(?:-.*|#.*)?(?:\\r?\\n|$))*)`, 'm').exec(src)?.[1] || '', /^\s*-\s*['"]?([^'"#\s]+)/gm).map((m) => m[1]);
const without = (w) => [...(w?.members || []), ...(w?.exclude || []).map((x) => `!${x}`)];

/** The folders a workspace says are part of it, per ecosystem: the manifest of a member, and how to read them. */
const WORKSPACE = {
  npm: ['package.json', (read) => { const w = json(read('package.json') || '{}').workspaces; return [...(Array.isArray(w) ? w : w?.packages || []), ...yamlList(read('pnpm-workspace.yaml'), 'packages')]; }],
  PyPI: ['pyproject.toml', (read) => without(parseToml(read('pyproject.toml')).tool?.uv?.workspace)],
  'crates.io': ['Cargo.toml', (read) => without(parseToml(read('Cargo.toml')).workspace)],
  Pub: ['pubspec.yaml', (read) => yamlList(read('pubspec.yaml'), 'workspace')],
  Hex: ['mix.exs', (read) => all(read('mix.exs'), /\bapps_path:\s*"([^"]+)"/g).map((m) => `${m[1]}/*`)],
};

/** Is `dir` a member of the workspace of `top`? Only then the lock file of `top` holds what it uses. */
function isMember(root, top, dir, ecosystem) {
  try {
    const read = (name) => { const f = path.join(root, top, name); return fs.existsSync(f) ? textOf(f) : ''; };
    const globs = WORKSPACE[ecosystem][1](read).map((g) => String(g).replace(/^(!?)\.\//, '$1').replace(/\/+$/, ''));
    const at = top === '.' ? dir : dir.slice(top.length + 1);
    return globs.some((g) => !g.startsWith('!') && matches(at, g)) && !globs.some((g) => g.startsWith('!') && matches(at, g.slice(1)));
  } catch {
    return false;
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

  const read = ({ dir, ecosystem, sources }) => {
    sources.sort((a, b) => a.rank - b.rank);
    // One lock file says it all. Without one, every manifest adds its part (requirements.txt, requirements-dev.txt).
    const use = sources[0].locked ? sources.slice(0, 1) : sources;
    const packages = new Map();
    let loose = 0;
    let unreadable = false;
    for (const s of use) {
      const list = readList(root, s.file, READERS[s.rank], files);
      if (!list) { unreadable = true; continue; }
      for (const p of list) {
        if (p.local) continue;
        if (!p.name || /[<>{}$]/.test(p.name) || !p.version || !EXACT.test(p.version)) { loose++; continue; }
        packages.set(`${p.name}@${p.version}`, p);
      }
    }
    return { dir, ecosystem, file: use[0].file, locked: use[0].locked, loose, unreadable, packages: [...packages.values()] };
  };

  const sets = [...found.values()];
  const locks = new Map(sets.filter((s) => s.sources.some((x) => x.locked)).map((s) => [`${s.dir}\0${s.ecosystem}`, read(s)]));
  const held = (dir, ecosystem) => above(dir).some((top) => locks.get(`${top}\0${ecosystem}`)?.unreadable === false && isMember(root, top, dir, ecosystem));
  const loose = sets.filter((s) => !locks.has(`${s.dir}\0${s.ecosystem}`)).map((s) => {
    const own = s.sources.filter((x) => path.posix.basename(x.file) !== WORKSPACE[s.ecosystem]?.[0]);
    return own.length < s.sources.length && held(s.dir, s.ecosystem) ? { ...s, sources: own } : s;
  });
  return [...locks.values(), ...loose.filter((s) => s.sources.length).map(read)]
    .filter((d) => d.packages.length || d.loose || d.unreadable).sort((a, b) => a.dir.localeCompare(b.dir) || a.ecosystem.localeCompare(b.ecosystem));
}

/**
 * The libraries the project asks for itself, with the version it has. What they bring along is left out.
 * @returns {Array<{name:string, version:string|null, ecosystem:string, dir:string}>}
 */
export function directDependencies(root, { files = repoFiles(root) } = {}) {
  const held = new Map();
  for (const s of readDependencies(root, { files })) for (const p of s.packages) held.set(`${s.ecosystem}\0${p.name}`, p.version);
  const out = new Map();
  for (const file of files) {
    const reader = READERS.find(([re]) => re.test(path.posix.basename(file)));
    if (!reader || (reader[3] && reader[1] !== 'Go')) continue;
    const [, ecosystem] = reader;
    const dir = path.posix.dirname(file);
    const brought = ecosystem === 'Go' ? new Set(all(textOf(path.join(root, file)), /^\s*(?:require\s+)?(\S+)\s+v\S+\s*\/\/\s*indirect/gm).map((m) => m[1])) : null;
    for (const p of readList(root, file, reader, files) || []) {
      if (p.local || !p.name || p.name === UNKNOWN.name || brought?.has(p.name) || out.has(`${ecosystem}\0${p.name}`)) continue;
      let version = held.get(`${ecosystem}\0${p.name}`) ?? (EXACT.test(p.version || '') ? p.version : null);
      // A lock can hold more versions of one package: the project's own is the one that is installed.
      if (ecosystem === 'npm') try { version = json(textOf(path.join(root, dir, 'node_modules', p.name, 'package.json'))).version ?? version; } catch { /* not installed here */ }
      out.set(`${ecosystem}\0${p.name}`, { name: p.name, version, ecosystem, dir });
    }
  }
  return [...out.values()];
}

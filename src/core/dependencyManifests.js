import fs from 'node:fs';
import path from 'node:path';
import { repoFiles } from './projectRoots.js';

/**
 * WHAT A PROJECT DEPENDS ON, in the words of its own package manager.
 *
 * Read from the lock file when there is one, because that is what is really installed; otherwise from the
 * manifest, and then only the versions written in full: "at least 2.0" is not a version anybody can look up.
 * Those are counted apart (`loose`), so that "nothing found" is never said about something nobody looked at.
 *
 * The ecosystem names are the ones of osv.dev.
 */

const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const all = (s, re) => [...String(s).matchAll(re)];
const EXACT = /^[vV]?\d[\w.+!-]*$/;

/** `[[package]]` tables: Cargo, Poetry, uv, PDM. `skip` leaves out the project's own packages. */
const tomlPackages = (src, skip = () => false) => src.split(/^\[\[package\]\]\s*$/m).slice(1)
  .map((block) => block.split(/^\[/m)[0]) // its own lines, not the tables that follow
  .filter((block) => !skip(block))
  .map((block) => ({ name: /^name\s*=\s*"([^"]+)"/m.exec(block)?.[1], version: /^version\s*=\s*"([^"]+)"/m.exec(block)?.[1] }));

const requirements = (src) => src.split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*$/, '').trim()).filter((l) => l && !l.startsWith('-'))
  .map((l) => {
    const m = /^([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*(.*)$/.exec(l.split(';')[0]);
    if (!m || /^@|:\/\//.test(m[2])) return null;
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
  if (lock?.packages) {
    return Object.entries(lock.packages).filter(([at, p]) => at.includes('node_modules/') && !p.link && p.version)
      .map(([at, p]) => ({ name: p.name || at.split('node_modules/').pop(), version: p.version, license: p.license }));
  }
  const out = [];
  const walk = (deps) => { for (const [name, d] of Object.entries(deps || {})) { out.push({ name, version: d.version }); walk(d.dependencies); } };
  walk(lock?.dependencies);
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

/** `[file name, ecosystem, reader, is it a lock file]`, in the order they are preferred. */
const READERS = [
  [/^(?:package-lock|npm-shrinkwrap)\.json$/, 'npm', npmLock, true],
  [/^yarn\.lock$/, 'npm', yarn, true],
  [/^pnpm-lock\.yaml$/, 'npm', pnpm, true],
  [/^(?:poetry|uv|pdm)\.lock$/, 'PyPI', (s) => tomlPackages(s, (b) => /^source\s*=\s*\{\s*(?:virtual|editable)/m.test(b)), true],
  [/^Pipfile\.lock$/, 'PyPI', (s) => { const l = json(s); return Object.entries({ ...l?.default, ...l?.develop }).map(([name, d]) => ({ name, version: String(d.version || '').replace(/^==/, '') })); }, true],
  [/^requirements[\w.-]*\.txt$/, 'PyPI', requirements, false],
  [/^go\.mod$/, 'Go', goMod, true],
  [/^Cargo\.lock$/, 'crates.io', (s) => tomlPackages(s, (b) => !/^source\s*=/m.test(b)), true],
  [/^Gemfile\.lock$/, 'RubyGems', gemLock, true],
  [/^composer\.lock$/, 'Packagist', (s) => { const l = json(s); return [...(l?.packages || []), ...(l?.['packages-dev'] || [])].map((p) => ({ name: p.name, version: String(p.version || '').replace(/^v/, ''), license: [p.license].flat().filter(Boolean).join(' OR ') || undefined })); }, true],
  [/^packages\.lock\.json$/, 'NuGet', (s) => Object.values(json(s)?.dependencies || {}).flatMap((f) => Object.entries(f).filter(([, d]) => d.resolved).map(([name, d]) => ({ name, version: d.resolved }))), true],
  [/\.(?:cs|fs|vb)proj$|^Directory\.Packages\.props$/, 'NuGet', (s) => all(s, /<Package(?:Reference|Version)\b([^>]*)>/g).map(([, a]) => ({ name: /\bInclude="([^"]+)"/.exec(a)?.[1], version: /\bVersion="([^"]+)"/.exec(a)?.[1] })), false],
  [/^gradle\.lockfile$/, 'Maven', (s) => all(s, /^([\w.-]+:[\w.-]+):([^=\s]+)=/gm).map((m) => ({ name: m[1], version: m[2] })), true],
  [/^pom\.xml$/, 'Maven', pom, false],
  [/^build\.gradle(?:\.kts)?$/, 'Maven', (s) => all(s, /['"]([\w.-]+:[\w.-]+):([\w.+-]+)(?:@\w+)?['"]/g).map((m) => ({ name: m[1], version: m[2] })), false],
  [/^pubspec\.lock$/, 'Pub', pubLock, true],
  [/^mix\.lock$/, 'Hex', (s) => all(s, /"[^"]+":\s*\{:hex,\s*:"?([\w-]+)"?,\s*"([^"]+)"/g).map((m) => ({ name: m[1], version: m[2] })), true],
];

const readFile = (file) => { try { return fs.statSync(file).size > 30_000_000 ? '' : fs.readFileSync(file, 'utf8'); } catch { return ''; } };

/**
 * Every set of dependencies in a repository.
 * @returns {Array<{dir:string, ecosystem:string, file:string, locked:boolean, loose:number,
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
  return [...found.values()].map(({ dir, ecosystem, sources }) => {
    sources.sort((a, b) => a.rank - b.rank);
    // One lock file says it all. Without one, every manifest adds its part (requirements.txt, requirements-dev.txt).
    const use = sources[0].locked ? sources.slice(0, 1) : sources.filter((s) => !s.locked);
    const packages = new Map();
    let loose = 0;
    for (const s of use) {
      for (const p of READERS[s.rank][2](readFile(path.join(root, s.file)))) {
        if (!p?.name || /[<>{}$]/.test(p.name)) continue;
        if (!p.version || !EXACT.test(p.version)) { loose++; continue; }
        packages.set(`${p.name}@${p.version}`, p);
      }
    }
    return { dir, ecosystem, file: use[0].file, locked: use[0].locked, loose, packages: [...packages.values()] };
  }).filter((d) => d.packages.length || d.loose).sort((a, b) => a.dir.localeCompare(b.dir) || a.ecosystem.localeCompare(b.ecosystem));
}

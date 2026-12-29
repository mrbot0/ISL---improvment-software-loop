import fs from 'node:fs';
import path from 'node:path';

/**
 * WHICH VERSIONS A PROJECT SAYS IT WORKS WITH.
 *
 * The handbook marks what needs a newer version. An agent that does not know the one of the project writes code that is
 * right today and does not start there. So the project's own word is read, and given together with the pages.
 */
/*
 * What is found goes in front of a model, and anybody who can write a file of the project can write there: so it is a
 * number with its comparison, or one of the few words that stand for a version. Anything else is left out, whole.
 */
const NUMBER = String.raw`(?:~>|~=|[<>=!]=|===|[\^~<>=])?\s?v?\d{1,4}(?:[._]\d{1,5}){0,3}(?:[._][x*])?(?:-?(?:alpha|beta|preview|rc|dev)[.\d]{0,20})?`;
const WORD = String.raw`latest|stable|preview|nightly(?:-\d{4}-\d\d-\d\d)?|lts(?:/(?:\*|gallium|hydrogen|iron|jod|krypton))?|es(?:next|\d{1,4})|net(?:standard|coreapp)?\d{1,3}(?:\.\d)?(?:-(?:windows|android|ios|macos|maccatalyst)[\d.]{0,12})?`;
const VALUE = new RegExp(String.raw`^(?:${NUMBER}|${WORD})(?:(?:\s?(?:,|\|\|?)\s?|\s-\s|\s)(?:${NUMBER}|${WORD})){0,4}$`, 'i');
const LONGEST = 60;
/** The kind of file, never its path: the name of a folder is written by others too. */
const kindOf = (name) => /\.(?:cs|fs|vb)proj$/.exec(name)?.[0] ?? (name.startsWith('tsconfig') ? 'tsconfig.json' : name);
const pick = (text, re) => re.exec(text)?.[1]?.trim();
const json = (text) => { try { return JSON.parse(text); } catch { return {}; } };

/** file → [language, what the file calls it, the value] … */
const READERS = [
  [/^package\.json$/, (t) => { const j = json(t); return [['javascript', 'Node', j.engines?.node], ['typescript', 'Node', j.engines?.node], ['typescript', 'TypeScript', j.devDependencies?.typescript ?? j.dependencies?.typescript]]; }],
  [/^\.(nvmrc|node-version)$/, (t) => [['javascript', 'Node', t.trim()], ['typescript', 'Node', t.trim()]]],
  [/^tsconfig(\.\w+)?\.json$/, (t) => [['typescript', 'target', pick(t, /"target"\s*:\s*"([^"]+)"/)]]],
  [/^pyproject\.toml$/, (t) => [['python', 'requires-python', pick(t, /^\s*requires-python\s*=\s*["']([^"']+)/m) ?? pick(t, /^\s*python\s*=\s*["']([^"']+)/m)]]],
  [/^setup\.(py|cfg)$/, (t) => [['python', 'python_requires', pick(t, /python_requires\s*=\s*["']?([^"'\n,)]+)/)]]],
  [/^\.python-version$/, (t) => [['python', 'Python', t.trim().split(/\s/)[0]]]],
  [/^go\.mod$/, (t) => [['go', 'go', pick(t, /^go\s+(\S+)/m)]]],
  [/^Cargo\.toml$/, (t) => [['rust', 'edition', pick(t, /^\s*edition\s*=\s*"([^"]+)"/m)], ['rust', 'rust-version', pick(t, /^\s*rust-version\s*=\s*"([^"]+)"/m)]]],
  [/^rust-toolchain(\.toml)?$/, (t) => [['rust', 'toolchain', pick(t, /channel\s*=\s*"([^"]+)"/) ?? t.trim()]]],
  [/^pom\.xml$/, (t) => { const v = pick(t, /<(?:maven\.compiler\.(?:release|source|target)|java\.version|release)>\s*([\d.]+)\s*</); return [['java', 'Java', v], ['kotlin', 'Java', v], ['kotlin', 'Kotlin', pick(t, /<kotlin\.version>\s*([^<\s]+)/)], ['scala', 'Scala', pick(t, /<scala\.version>\s*([^<\s]+)/)]]; }],
  [/^build\.gradle(\.kts)?$/, (t) => { const v = pick(t, /JavaLanguageVersion\.of\((\d+)\)/) ?? pick(t, /jvmToolchain\((\d+)\)/) ?? pick(t, /sourceCompatibility\s*=\s*(?:JavaVersion\.VERSION_|["'])?([\d_.]+)/); return [['java', 'Java', v], ['kotlin', 'Java', v], ['kotlin', 'Kotlin', pick(t, /kotlin\("[\w.-]+"\)\s+version\s+"([^"]+)"/)]]; }],
  [/\.(csproj|fsproj|vbproj)$|^Directory\.Build\.props$/, (t) => ['csharp', 'fsharp', 'vbnet'].flatMap((l) => [[l, '.NET', pick(t, /<TargetFrameworks?>\s*([^<]+?)\s*</)?.replaceAll(';', ', ')], [l, 'LangVersion', pick(t, /<LangVersion>\s*([^<\s]+)/)]])],
  [/^global\.json$/, (t) => ['csharp', 'fsharp', 'vbnet'].map((l) => [l, 'SDK', json(t).sdk?.version])],
  [/^composer\.json$/, (t) => [['php', 'PHP', json(t).require?.php]]],
  [/^Gemfile$/, (t) => [['ruby', 'Ruby', pick(t, /^\s*ruby\s+["']([^"']+)/m)]]],
  [/^\.ruby-version$/, (t) => [['ruby', 'Ruby', t.trim().replace(/^ruby-/, '')]]],
  [/^pubspec\.yaml$/, (t) => [['dart', 'sdk', pick(t, /^\s+sdk:\s*["']?([^"'\n]+)/m)]]],
  [/^mix\.exs$/, (t) => [['elixir', 'Elixir', pick(t, /elixir:\s*"([^"]+)"/)]]],
  [/^Package\.swift$/, (t) => [['swift', 'swift-tools-version', pick(t, /swift-tools-version:\s*([\d.]+)/)]]],
  [/^build\.sbt$/, (t) => [['scala', 'Scala', pick(t, /scalaVersion\s*:=\s*"([^"]+)"/)]]],
  [/^foundry\.toml$/, (t) => [['solidity', 'solc', pick(t, /^\s*solc(?:_version)?\s*=\s*["']([^"']+)/m)]]],
  [/^versions?\.tf$|^main\.tf$/, (t) => [['terraform', 'required_version', pick(t, /required_version\s*=\s*"([^"]+)"/)]]],
];

const MOST = 40; // files that are opened
const DEEP = 3;

/** @returns {{language: string, what: string, version: string, file: string}[]} the ones nearest to the root first, each said once */
export function declaredVersions(root, files) {
  const at = files.map((f) => ({ f, name: path.posix.basename(f), deep: f.split('/').length }))
    .filter(({ name, deep }) => deep <= DEEP + 1 && READERS.some(([re]) => re.test(name)))
    .sort((a, b) => a.deep - b.deep || a.f.localeCompare(b.f)).slice(0, MOST);
  const out = [];
  for (const { f, name } of at) {
    let text;
    try { text = fs.readFileSync(path.join(root, f), 'utf8').slice(0, 200_000); } catch { continue; }
    for (const [re, read] of READERS) {
      if (!re.test(name)) continue;
      for (const [language, what, value] of read(text)) {
        const version = typeof value === 'string' ? value.trim() : '';
        if (version.length > LONGEST || !VALUE.test(version)) continue;
        if (!out.some((o) => o.language === language && o.what === what && o.version === version)) out.push({ language, what, version, file: kindOf(name) });
      }
    }
  }
  return out;
}

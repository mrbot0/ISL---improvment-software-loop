/**
 * THE NAMED PIECES OF A SOURCE FILE, IN THE LANGUAGE IT IS WRITTEN IN.
 *
 * Lines and patterns, not a parser: it runs over the whole project at every run, and it has to survive files
 * it does not fully understand. What matters is a stable list of the heaviest pieces of code.
 *
 * It used to know JavaScript and nothing else. A project in Python, Go or TypeScript had no piece of code to
 * offer, so the planner never had one to improve there, and nothing said so.
 */

const isType = (name) => /^[A-Z]/.test(name);

/** Each rule: a pattern whose named groups are `name`, and if they exist `args`, `verb` and `route`. */
const JS = {
  rules: [
    [/^\s*(?<open>export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s+(?<name>[\w$]+)\s*(?:<[^>(]*>)?\s*\((?<args>[^)]*)\)?/, 'function'],
    [/^\s*(?<open>export\s+)?(?:const|let)\s+(?<name>[\w$]+)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:<[^>(]*>\s*)?\((?<args>[^)]*)\)\s*(?::[^=]+)?=>/, 'function'],
    [/^\s*(?<open>export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+(?<name>[\w$]+)/, 'class'],
    [/\b(?:router|app)\.(?<verb>get|post|put|patch|delete)\(\s*['"`](?<route>[^'"`]+)['"`]/, 'route'],
  ],
  open: (m) => !!m.groups.open,
  branch: /\b(if|for|while|case|catch|&&|\|\||\?)\b|\?\./g,
  component: true,
};

const BRACES = /\b(if|for|foreach|while|case|catch|when|guard|select|match)\b|&&|\|\|/g;
/** `public static List<String> names(int a) {`: a return type, a name, and nothing that is a statement. */
const METHOD = /^\s*(?<mods>(?:(?:public|protected|private|internal|static|final|abstract|override|virtual|async|sealed|synchronized|suspend|open|inline)\s+)*)(?!return\b|new\b|else\b|throw\b|await\b|yield\b|using\b|case\b|package\b|import\b)[\w<>[\],.?]+(?:\s*<[^>]*>)?\s+(?<name>[A-Za-z_]\w*)\s*\((?<args>[^;)]*)\)?\s*(?:throws\s+[\w.,\s]+)?(?:\{|=>|$)/;
const CLASS = /^\s*(?<mods>(?:\w+\s+)*?)(?:class|interface|enum|record|struct|object|trait|protocol|extension|mixin)\s+(?<name>[A-Z]\w*)/;
const notPrivate = (m) => !/\bprivate\b/.test(m.groups.mods || '');

const LANGUAGE = {
  javascript: JS,
  typescript: JS,
  vue: JS,
  svelte: JS,
  python: {
    rules: [
      [/^\s*@\w+(?:\.\w+)*\.(?<verb>get|post|put|patch|delete|route)\(\s*['"](?<route>[^'"]+)['"]/, 'route'],
      [/^(?<indent>\s*)(?:async\s+)?def\s+(?<name>\w+)\s*\((?<args>[^)]*)\)?/, 'function'],
      [/^(?<indent>\s*)class\s+(?<name>\w+)/, 'class'],
    ],
    open: (m) => !m.groups.indent && !m.groups.name.startsWith('_'),
    branch: /\b(if|elif|for|while|except|and|or|case)\b/g,
  },
  go: {
    rules: [
      [/^func\s+(?:\([^)]*\)\s*)?(?<name>\w+)\s*(?:\[[^\]]*\])?\((?<args>[^)]*)\)?/, 'function'],
      [/^type\s+(?<name>\w+)\s+(?:struct|interface)\b/, 'class'],
    ],
    open: (m) => isType(m.groups.name),
    branch: /\b(if|for|case|select)\b|&&|\|\|/g,
  },
  rust: {
    rules: [
      [/^\s*(?<open>pub(?:\([^)]*\))?\s+)?(?:const\s+|async\s+|unsafe\s+)*fn\s+(?<name>\w+)\s*(?:<[^>(]*>)?\((?<args>[^)]*)\)?/, 'function'],
      [/^\s*(?<open>pub(?:\([^)]*\))?\s+)?(?:struct|enum|trait)\s+(?<name>\w+)/, 'class'],
    ],
    open: (m) => !!m.groups.open,
    branch: BRACES,
  },
  ruby: {
    rules: [[/^\s*def\s+(?:self\.)?(?<name>\w+[?!]?)\s*(?:\((?<args>[^)]*)\))?/, 'function'], [/^\s*(?:class|module)\s+(?<name>[A-Z][\w:]*)/, 'class']],
    open: (m) => !m.groups.name.startsWith('_'),
    branch: /\b(if|elsif|unless|for|while|until|when|rescue|and|or)\b|&&|\|\|/g,
  },
  php: {
    rules: [[/^\s*(?<mods>(?:(?:public|protected|private|static|final|abstract)\s+)*)function\s+&?(?<name>\w+)\s*\((?<args>[^)]*)\)?/, 'function'], [CLASS, 'class']],
    open: notPrivate,
    branch: BRACES,
  },
  kotlin: {
    rules: [[/^\s*(?<mods>(?:\w+\s+)*?)fun\s+(?:<[^>]*>\s*)?(?:[\w.<>?]+\.)?(?<name>\w+)\s*\((?<args>[^)]*)\)?/, 'function'], [CLASS, 'class']],
    open: notPrivate,
    branch: BRACES,
  },
  swift: {
    rules: [[/^\s*(?<mods>(?:@?\w+\s+)*?)func\s+(?<name>\w+)\s*(?:<[^>]*>)?\((?<args>[^)]*)\)?/, 'function'], [CLASS, 'class']],
    open: notPrivate,
    branch: BRACES,
  },
  scala: {
    rules: [[/^\s*(?<mods>(?:\w+\s+)*?)def\s+(?<name>\w+)\s*(?:\[[^\]]*\])?(?:\((?<args>[^)]*)\)?)?/, 'function'], [CLASS, 'class']],
    open: notPrivate,
    branch: BRACES,
  },
  elixir: {
    rules: [[/^\s*(?<verbless>defp?)\s+(?<name>\w+[?!]?)\s*(?:\((?<args>[^)]*)\)?)?/, 'function'], [/^\s*defmodule\s+(?<name>[\w.]+)/, 'class']],
    open: (m) => m.groups.verbless !== 'defp',
    branch: /\b(if|unless|cond|case|with|rescue|and|or)\b|&&|\|\||->/g,
  },
  ...Object.fromEntries(['java', 'csharp', 'groovy', 'dart', 'c', 'cpp', 'objc'].map((key) => [key, { rules: [[CLASS, 'class'], [METHOD, 'function']], open: notPrivate, branch: BRACES }])),
};

export const hasUnits = (language) => Object.hasOwn(LANGUAGE, language);

/** Words that look like a function where they are not one. */
const NOT_A_NAME = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'constructor', 'super', 'function', 'sizeof', 'defined']);

/**
 * @param {string} src
 * @param {string} language a key of `languages.js`
 * @returns {Array<{name, kind, startLine, exported, signature, complexity}>}
 */
export function unitsOf(src, language) {
  const spec = LANGUAGE[language];
  if (!spec) return [];
  const units = [];
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    if (line.length > 2000) return; // generated or minified: a pattern can spend minutes on one of these
    for (const [pattern, kind] of spec.rules) {
      const m = pattern.exec(line);
      if (!m) continue;
      const { name, args, verb, route } = m.groups;
      // A name of two letters is a loop variable or a shorthand, not work worth planning a run around.
      if (kind !== 'route' && (name.length < 3 || NOT_A_NAME.has(name))) continue;
      units.push({
        name: kind === 'route' ? `${verb.toUpperCase()} ${route}` : name,
        kind: kind === 'function' && spec.component && isType(name) ? 'component' : kind,
        startLine: i + 1,
        exported: kind !== 'route' && spec.open(m),
        signature: (kind === 'function' ? `${name}(${args ?? ''})` : line.trim()).slice(0, 160),
        // Forty lines from where it starts, or up to the next piece: enough to tell a heavy one from a light one.
        complexity: 1 + (lines.slice(i, i + 41).join('\n').match(spec.branch)?.length ?? 0),
      });
      return;
    }
  });
  return units;
}

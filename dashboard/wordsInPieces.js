import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * THE ITALIAN, CUT WHERE THE PAGES ARE CUT.
 *
 * The words are written by area, for who translates them, and were one file for who reads: whoever only wanted to sign in
 * downloaded the sentences of sixty pages first. Here the build looks at which sentences are written in the files of each piece
 * of the interface, and puts them in a file that arrives together with it. Nobody has to say which page needs what, so nobody
 * can forget it. A sentence that is in no file, because it is put together or comes from the server, goes with the ones
 * that are always there.
 *
 * Only for what is served: while one works on it, and in the tests, the words are all in one piece (`src/wordFiles.js`).
 */
const LITERAL = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/y;
const ESCAPE = /\\(?:u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2})|(\r?\n)|(.))/gis;
const written = (s) => s.slice(1, -1).replace(ESCAPE, (_, a, b, c, line, one) => (a || b || c ? String.fromCodePoint(parseInt(a || b || c, 16)) : line ? '' : one === 'n' ? '\n' : one));

const STATIC = /^\s*(?:import|export)\b[^;'"]*?['"](\.[^'"]+)['"]/gm;
const LATER = /\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/g;
const isWords = (file) => /[\\/](?:i18n[\\/]\w+[\\/]\w+|i18n\.\w+|italian|wordFiles)\.js$/.test(file);

/**
 * Which sentences go with which piece.
 * @param {string} src the folder of the interface
 * @param {string[]} sentences the ones that have a translation
 * @returns {{common: string[], pieces: Map<string, string[]>}} the pieces by the file that is imported later, from `src`
 */
export function cut(src, sentences) {
  const known = new Set(sentences);
  const read = new Map();
  const look = (file) => {
    if (read.has(file)) return read.get(file);
    const text = fs.readFileSync(file, 'utf8');
    const said = new Set();
    // From every quote there is, and not one after the other: an apostrophe in a comment would turn the rest inside out.
    for (let i = 0; i < text.length; i++) {
      if (!'\'"`'.includes(text[i])) continue;
      LITERAL.lastIndex = i;
      const s = LITERAL.exec(text);
      if (s && known.has(written(s[0]))) said.add(written(s[0]));
    }
    const near = (how) => [...text.matchAll(how)].map((m) => path.resolve(path.dirname(file), m[1])).filter((f) => /\.jsx?$/.test(f) && !isWords(f) && fs.existsSync(f));
    read.set(file, { said, now: near(STATIC), later: near(LATER) });
    return read.get(file);
  };
  const together = (entry, but = new Set()) => {
    const files = new Set();
    const add = (f) => { if (!files.has(f) && !but.has(f)) { files.add(f); look(f).now.forEach(add); } };
    add(entry);
    return files;
  };
  const wordsOf = (files) => new Set([...files].flatMap((f) => [...look(f).said]));

  const first = together(path.join(src, 'main.jsx'));
  const common = wordsOf(first);
  const pieces = new Map();
  const seen = new Set(common);
  const waiting = [...first];
  while (waiting.length) {
    for (const entry of look(waiting.pop()).later) {
      const name = path.relative(src, entry).split(path.sep).join('/');
      if (pieces.has(name)) continue;
      const files = together(entry, first);
      const own = [...wordsOf(files)].filter((s) => !common.has(s));
      own.forEach((s) => seen.add(s));
      pieces.set(name, own);
      waiting.push(...files);
    }
  }
  return { common: [...common, ...sentences.filter((s) => !seen.has(s))], pieces };
}

const PART = 'virtual:words/';

/** The same, for Vite: it takes the place of `src/wordFiles.js`, and to each piece that arrives later it joins its words. */
export function wordsInPieces({ src, languages }) {
  const at = (id) => id.split('?')[0].split('/').join(path.sep);
  const all = {};
  return {
    name: 'words-in-pieces',
    apply: (_config, { command, mode }) => command === 'build' && mode !== 'catalog',
    enforce: 'pre',
    async buildStart() {
      for (const [language, file] of Object.entries(languages)) {
        const { pages, server } = (await import(pathToFileURL(file))).default;
        const { common, pieces } = cut(src, Object.keys(pages));
        const some = (list) => ({ pages: Object.fromEntries(list.map((s) => [s, pages[s]])) });
        all[language] = { common: some(common), server: { server }, ...Object.fromEntries([...pieces].filter(([, own]) => own.length).map(([name, own]) => [name, some(own)])) };
      }
    },
    resolveId: (id) => (id.startsWith(PART) ? `\0${id}` : null),
    load(id) {
      if (at(id) === path.join(src, 'wordFiles.js')) {
        const parts = Object.entries(all).map(([l, of]) => `${l}: {${Object.keys(of).map((name) => `${JSON.stringify(name)}: () => import(${JSON.stringify(`${PART}${l}/${name}`)})`).join(',')}}`);
        return `export const WORDS = {${parts.join(',')}};`;
      }
      if (!id.startsWith(`\0${PART}`)) return null;
      const [language, ...name] = id.slice(PART.length + 1).split('/');
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(all[language][name.join('/')]))});`;
    },
    transform(code, id) {
      const file = at(id);
      if (!file.startsWith(src) || !/\.jsx?$/.test(file) || isWords(file)) return null;
      let joined = 0;
      const out = code.replace(LATER, (asked, where) => {
        const name = path.relative(src, path.resolve(path.dirname(file), where)).split(path.sep).join('/');
        if (!Object.values(all).some((of) => of[name])) return asked;
        joined++;
        return `Promise.all([${asked}, __wordsOf(${JSON.stringify(name)})]).then(([m]) => m)`;
      });
      return joined ? { code: `import { wordsOf as __wordsOf } from ${JSON.stringify(path.join(src, 'i18n.js').split(path.sep).join('/'))};\n${out}`, map: null } : null;
    },
  };
}

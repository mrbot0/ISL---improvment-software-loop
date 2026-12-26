import { getLocale, serverWords } from './i18n.js';

/*
 * The server writes English sentences with names and numbers in them. This finds which sentence a text is
 * and says it in the language of the page. A text it does not know is shown as it came: an operator can
 * read an English sentence, not a missing one.
 */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(dict) {
  const exact = new Map(Object.entries(dict).filter(([k]) => !/\{\d\}/.test(k)));
  const patterns = Object.entries(dict)
    .filter(([k]) => /\{\d\}/.test(k))
    // The one with most words of its own first: "{0}. The cause…" also matches a longer sentence.
    .sort(([a], [b]) => b.replace(/\{\d\}/g, '').length - a.replace(/\{\d\}/g, '').length)
    .map(([k, v]) => ({ re: new RegExp(`^${k.split(/\{\d\}/).map(escape).join('([\\s\\S]*?)')}$`), out: v }));
  return { exact, patterns };
}
const COMPILED = new Map(); // the words of a language → ready to be looked up
function wordsNow() {
  const words = serverWords();
  if (words && !COMPILED.has(words)) COMPILED.set(words, compile(words));
  return COMPILED.get(words);
}

function translate({ exact, patterns }, text, depth) {
  const known = exact.get(text);
  if (known !== undefined) return known;
  for (const { re, out } of patterns) {
    const found = re.exec(text);
    if (found) return out.replace(/\{(\d)\}/g, (_, i) => (depth > 0 ? translate({ exact, patterns }, found[Number(i) + 1], depth - 1) : found[Number(i) + 1]));
  }
  // "Quality: the sentence": the name of who says it, then what is said.
  const by = /^([A-Z]\w+): ([\s\S]+)$/.exec(text);
  return by && depth > 0 ? `${by[1]}: ${translate({ exact, patterns }, by[2], depth - 1)}` : text;
}

/** The same few texts are drawn again at every event: looking each one up once is enough. */
const said = new Map();
const MANY = 500, LONG = 2000;

export function say(text) {
  const locale = getLocale(), dict = wordsNow();
  if (!dict || typeof text !== 'string' || !text || text.length > LONG) return text;
  const key = `${locale}:${text}`;
  if (!said.has(key)) {
    if (said.size >= MANY) said.clear();
    said.set(key, translate(dict, text, 3));
  }
  return said.get(key);
}

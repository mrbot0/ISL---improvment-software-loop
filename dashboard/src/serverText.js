import { getLocale, serverWords } from './i18n.js';
import { compile, translate } from './sentences.js';

/*
 * The server writes English sentences with names and numbers in them. This finds which sentence a text is
 * and says it in the language of the page. A text it does not know is shown as it came: an operator can
 * read an English sentence, not a missing one.
 */
const COMPILED = new Map(); // the words of a language → ready to be looked up
function wordsNow() {
  const words = serverWords();
  if (words && !COMPILED.has(words)) COMPILED.set(words, compile(words));
  return COMPILED.get(words);
}

/** The same few texts are drawn again at every event: looking each one up once is enough. */
const said = new Map();
let from = null; // the words they were looked up in: more may have arrived
const MANY = 500, LONG = 2000;

export function say(text) {
  const locale = getLocale(), dict = wordsNow();
  if (!dict || typeof text !== 'string' || !text || text.length > LONG) return text;
  if (dict !== from) { said.clear(); from = dict; }
  const key = `${locale}:${text}`;
  if (!said.has(key)) {
    if (said.size >= MANY) said.clear();
    said.set(key, translate(dict, text, 3));
  }
  return said.get(key);
}

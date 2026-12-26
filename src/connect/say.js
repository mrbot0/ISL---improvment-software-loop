import { compile, translate } from '../../dashboard/src/sentences.js';
import { languageWords } from '../platform/languages.js';

/**
 * ISL thinks in English and people do not have to. A page translates what it receives; a message sent out has no page,
 * so it is translated here, with the same words.
 */
const ready = new Map();

/** @returns {Promise<(text: string) => string>} */
export async function sayIn(locale = 'en') {
  if (!locale || locale === 'en') return (text) => text;
  let words = null;
  try { words = locale === 'it' ? (await import('../../dashboard/src/italian.js')).default.server : languageWords(locale)?.server; } catch { /* a language that is no longer there */ }
  if (!words) return (text) => text;
  if (!ready.has(words)) ready.set(words, compile(words));
  return (text) => (typeof text === 'string' && text && text.length < 2000 ? translate(ready.get(words), text, 3) : text);
}

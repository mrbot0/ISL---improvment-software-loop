import { getSetting, setSetting } from '../db.js';
import { pdb } from '../platform/platformDb.js';

/**
 * THE LANGUAGE THE AGENTS WRITE IN, for what a person reads: titles, summaries, reasons.
 *
 * The dashboard is translated, but what a model writes is stored as it was written and cannot be translated later.
 * So the language is asked of the model. When nobody chose one for the project, it is the language in which the
 * administrator who signed in last uses the dashboard.
 *
 * Code, comments and documents are not touched by this: they follow the language of the file they are in.
 */
const NAMES = { en: 'English', it: 'Italian', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', nl: 'Dutch', pl: 'Polish' };
const KEY = 'writingLanguage';
export const WRITING_LANGUAGES = Object.keys(NAMES);

/** What was chosen for this project, or null when it follows the people who read. */
export const chosenLanguage = () => { const v = getSetting(KEY, null); return NAMES[v] ? v : null; };

export function setWritingLanguage(language) {
  if (language !== null && !NAMES[language]) throw Object.assign(new Error('Choose one of the languages in the list'), { status: 400 });
  setSetting(KEY, language);
  return language;
}

/** The language of whoever reads: what is followed when none is chosen. */
export function readersLanguage() {
  try {
    const rows = pdb.prepare(
      `SELECT p.prefs FROM user_prefs p JOIN users u ON u.id = p.user_id
        WHERE u.status = 'active' ORDER BY u.role = 'admin' DESC, u.last_login DESC LIMIT 20`,
    ).all();
    for (const r of rows) {
      const locale = String(JSON.parse(r.prefs || '{}').locale || '').slice(0, 2);
      if (NAMES[locale]) return locale;
    }
  } catch { /* nobody has signed in yet */ }
  return 'en';
}

export const writingLanguage = () => { try { return chosenLanguage() ?? readersLanguage(); } catch { return 'en'; } };

/** The lines to add to a system prompt. Nothing for English, which is what a model writes when it is not told. */
export function languageRule(language = writingLanguage()) {
  if (language === 'en' || !NAMES[language]) return '';
  return `LANGUAGE: the people of this project read ${NAMES[language]}. Write in ${NAMES[language]} what is meant for them: titles, descriptions, summaries, `
    + 'reasons, plans, notes. Leave as they are: code, names, paths, commands, search queries, the keys of a JSON answer and the values to choose from. '
    + 'What goes into a file follows the language that file already uses.';
}

import { t as tr } from '../../i18n.js';
import { phaseLabel } from './phases.js';
import { say } from '../../serverText.js';

/*
 * The server writes why a run failed in English, whole sentences from src/core/failure.js, and keeps them
 * with the run. Each one is a key of the Italian dictionary; these two have something filled in.
 */
export const FILLED = [
  'The iteration failed during the {phase} phase with an error we do not have a signature for: "{message}". Treated as an implementation problem, so a restart will re-run the change through the graders rather than blindly trusting it.',
  'Restart: the edits are replayed into a fresh sandbox and the run continues from the "{phase}" phase.',
];
const PATTERNS = FILLED.map((sentence) => ({
  sentence,
  re: new RegExp(`^${sentence.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*)')}$`),
  names: [...sentence.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
}));

/** A title, an explanation or a remedy in the language of the page. One it does not know is shown as it is. */
export function failureText(text) {
  for (const { sentence, re, names } of PATTERNS) {
    const found = re.exec(text || '');
    if (!found) continue;
    const values = Object.fromEntries(names.map((name, i) => [name, found[i + 1]]));
    return tr(sentence, { ...values, phase: phaseLabel(values.phase) });
  }
  const known = text ? tr(text) : text;
  return known === text ? say(text) : known; // a refusal that names files is among the sentences of the server
}

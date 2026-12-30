/**
 * Italian, one file per area of the dashboard. The English text is the key, so a sentence that two areas share
 * is translated once: in `shell`, or in whichever area came first.
 */
import shell from './i18n/it/shell.js';
import rules from './i18n/it/rules.js';
import runs from './i18n/it/runs.js';
import fleet from './i18n/it/fleet.js';
import project from './i18n/it/project.js';
import metrics from './i18n/it/metrics.js';
import ship from './i18n/it/ship.js';
import people from './i18n/it/people.js';
import company from './i18n/it/company.js';
import help from './i18n/it/help.js';

export const AREAS = { rules, runs, fleet, project, metrics, ship, people, company, help, shell };
export default Object.assign({}, ...Object.values(AREAS));

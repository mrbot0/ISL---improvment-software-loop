import { t as tr } from '../../i18n.js';

/**
 * Words the server sends as codes, as a person reads them. English here, translated when shown: `words.test.js`
 * checks that each one has its Italian.
 */

/** How the watch over a release ended. */
export const RELEASE = {
  watching: { label: 'being watched', tone: 'info' },
  clean: { label: 'no problems', tone: 'good' },
  breached: { label: 'went wrong', tone: 'bad' },
  unobserved: { label: 'not checked', tone: 'warn' },
};

/** What ISL recorded about a commit before it is released. */
export const RISK = {
  'low-score': 'low score', 'broke-tests': 'tests were failing', 'app-broken': 'the app did not start', 'security-finding': 'security problem',
  'untested-change': 'hardly tested', conflict: 'clashes with your edits', 'review-rejected': 'rejected by a person', 'review-pending': 'waits for a decision', 'unknown-origin': 'not made by ISL',
};

/** What the boot check looks at. A project may have only some of them. */
export const CHECKS = {
  backend: { label: 'The server starts and answers', weight: 55 },
  services: { label: 'Every service loads', weight: 25 },
  frontend: { label: 'The interface builds', weight: 20 },
  build: { label: 'The code compiles', weight: 25 },
  screen: { label: 'The pages show something', weight: 20 },
  attacks: { label: 'No new attack goes through', weight: 25 },
};
export const CHECK_STATE = {
  ok: { label: 'works', tone: 'good' },
  fail: { label: 'does not work', tone: 'bad' },
  skipped: { label: 'nothing to check', tone: 'bg-ink-700 text-slate-400' },
  unknown: { label: 'not checked yet', tone: 'bg-ink-700 text-slate-400' },
};

export const RUNTIME_STATE = {
  stopped: { label: 'app stopped', accent: 'slate' },
  starting: { label: 'app starting', accent: 'info' },
  up: { label: 'app running', accent: 'good' },
  healing: { label: 'being repaired', accent: 'warn' },
  error: { label: 'app in error', accent: 'bad' },
};

export const CONTAINER_STATE = { running: 'up and running', exited: 'exited', restarting: 'restarting', paused: 'paused', created: 'created', dead: 'dead' };
export const CONTAINER_HEALTH = { healthy: 'healthy', unhealthy: 'not healthy', starting: 'starting up' };

export const SEVERITY = { critical: 'critical', high: 'high', medium: 'medium', low: 'low', error: 'error', warn: 'warning', info: 'info' };

export const FINDING_KIND = { drift: 'out of step', missing: 'missing', security: 'security', cost: 'cost' };

/** Where a suggestion of the reliability manager acts when it is applied. */
export const APPLY_TO = { agent: 'changes an agent', control: 'changes the run limits', manager: 'changes a manager', none: 'advice only' };

export const ROLE = { admin: 'Administrator', user: 'User', viewer: 'View only' };
export const WHAT_KIND = { admin: 'Does everything, in every project.', user: 'Runs the fleet in the projects that are not closed.', viewer: 'Looks at the projects that are not closed, and changes nothing.' };
/** Why a backup was made. */
export const BACKUP_KIND = { auto: 'automatic', manual: 'made by hand', restore: 'made before going back to another' };
export const USER_STATUS = {
  active: { label: 'Active', tone: 'good' },
  pending: { label: 'Invited', tone: 'warn' },
  disabled: { label: 'Suspended', tone: 'bad' },
};

/** The word for a code, or the code itself when the server sends one this page does not know. */
export const word = (table, code) => {
  const w = table[code];
  return w ? tr(typeof w === 'string' ? w : w.label) : String(code ?? '');
};

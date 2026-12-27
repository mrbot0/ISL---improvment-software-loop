import { t as tr } from '../../i18n.js';

/** How a run stands, in words. */
export const RUN_STATUS = {
  running: 'in progress', committed: 'committed', promoted: 'promoted', rolled_back: 'rolled back', rejected: 'rejected',
  error: 'error', interrupted: 'interrupted', empty: 'empty', scored: 'graded',
};
export const runStatus = (status) => (RUN_STATUS[status] ? tr(RUN_STATUS[status]) : String(status).replaceAll('_', ' '));

export const TRIGGER = { loop: 'started by the loop', manual: 'started by hand', restart: 'a restart', chat: 'started from the chat' };
/** Who started it. A trigger nobody listed is shown by its own name. */
export const startedBy = (trigger) => (TRIGGER[trigger] ? tr(TRIGGER[trigger]) : trigger || '');

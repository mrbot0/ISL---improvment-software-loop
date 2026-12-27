import { log } from '../logger.js';
import { notifyOnce } from '../db_iteration.js';
import { backupIsDue, createBackup } from './backups.js';
import { cleaningIsDue, cleanUp } from './retention.js';

/** The two things ISL does for itself while nobody looks: a copy first, then the cleaning. */

const lg = log.for('housekeeping');

export async function keepHouse({ busy = () => false } = {}) {
  let saved = true;
  if (backupIsDue()) {
    try {
      const b = await createBackup({ kind: 'auto' });
      lg.info(`backup made: ${b.name}`);
    } catch (err) {
      saved = false;
      lg.error(`the automatic backup failed: ${err.message}`);
      try { notifyOnce({ windowMs: 24 * 3600_000, kind: 'system', severity: 'error', title: 'The automatic backup failed', body: err.message, link: '#/admin' }); } catch { /* no project is open */ }
    }
  }
  // Nothing is thrown away on a day when it could not be saved.
  if (saved && cleaningIsDue()) {
    const r = cleanUp({ busy: busy() });
    if (r.rows) lg.info(`cleaned: ${r.rows} old rows, ${Math.round(r.freed / 1024)} KB given back`);
    for (const p of r.problems || []) lg.warn(`not cleaned: ${p}`);
  }
}

const FIRST_MS = 60_000;
const EVERY_MS = 30 * 60_000;
export function startHousekeeping(options) {
  const go = () => keepHouse(options).catch((err) => lg.error(`housekeeping stopped: ${err.message}`));
  setTimeout(go, FIRST_MS).unref();
  setInterval(go, EVERY_MS).unref();
}

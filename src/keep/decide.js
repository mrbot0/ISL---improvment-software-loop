/**
 * WHOSE DATA ARE THE GOOD ONES, decided once and in one place.
 *
 * Nothing here is overwritten because of a doubt: when it is not certain, ISL does not start, says what it found, and
 * whoever knows writes the answer in ISL_COPY_FROM.
 */
export const REASONS = {
  other: 'This folder has data of its own, and PostgreSQL has those of another ISL. Start this machine with an empty data folder, or give it another PostgreSQL database.',
  empty: 'PostgreSQL has no data, and those of this folder are a copy that another machine made. Start first the machine that was at work last.',
  older: 'PostgreSQL has older data than those of this folder: perhaps it was brought back from a backup. Say which are the good ones with ISL_COPY_FROM: here, or postgres.',
  key: 'The copy in PostgreSQL is closed with another key: ISL_SECRET_KEY has to be the same on every machine.',
  databases: 'The databases are encrypted with a key that this machine does not have: ISL_DATABASE_KEY has to be the same on every machine.',
  newer: 'The data were written by a newer version of ISL: update ISL on this machine.',
};

/**
 * @param {object} o
 * @param {string} o.isl  which ISL is in PostgreSQL
 * @param {{version: number, folder: string, schema: {platform: number, project: number}} | null | false} o.copy  the last copy; false: the key does not open it
 * @param {{isl: string, folder: string, version: number, wrote: boolean} | null} o.note  what this folder knows of the copies
 * @param {boolean} o.hasData  whether there are databases in this folder
 * @param {{platform: number, project: number}} o.schema  the newest databases this version can read
 * @param {string[]} [o.keys]  which keys of the databases this machine has
 * @param {string} [o.from]  the answer of whoever knows: here | postgres
 * @returns {{use: 'here' | 'copy'} | {no: keyof REASONS}}
 */
export function whichData({ isl, copy, note, hasData, schema, keys = [], from = '' }) {
  if (copy === false) return { no: 'key' };
  if (copy && (copy.schema.platform > schema.platform || copy.schema.project > schema.project)) return { no: 'newer' };
  if (copy?.databases && !keys.includes(copy.databases)) return { no: 'databases' };
  const found = compare({ isl, copy, note, hasData });
  if (!found.no) return found; // an answer that was left written in .env counts only when there is a doubt
  if (from === 'here' && hasData) return { use: 'here' };
  return from === 'postgres' && copy ? { use: 'copy' } : found;
}

function compare({ isl, copy, note, hasData }) {
  const ofAnother = !!note?.version && !note.wrote;
  if (!copy) return ofAnother ? { no: 'empty' } : { use: 'here' };
  if (!hasData) return { use: 'copy' };
  if (note?.isl !== isl) return { no: 'other' };
  if (copy.version < note.version) return { no: 'older' };
  return { use: copy.folder === note.folder ? 'here' : 'copy' };
}

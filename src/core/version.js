import fs from 'node:fs';

/** The version of this ISL, as its package says it. */
export const VERSION = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

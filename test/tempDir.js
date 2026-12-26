import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeProjectDb } from '../src/db.js';

/**
 * A folder for one test file, gone when the file ends. The project's database is closed first: Windows does not
 * delete a file somebody holds open, so each run of the suite used to leave some fifteen folders behind.
 */
const made = [];
process.on('exit', () => {
  closeProjectDb();
  for (const dir of made) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* somebody still holds it */ } }
});

export function tempDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `isl-${name}-`));
  made.push(dir);
  return dir;
}

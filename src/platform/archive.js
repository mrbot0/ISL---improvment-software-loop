import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { databaseKey } from '../closedDatabase.js';
import { DATA_DIR } from '../config.js';
import { writeRecords } from './closeDatabases.js';
import { pdb } from './platformDb.js';

const BLOCK = 1000;

/**
 * Seal a ledger, and keep what sealing deletes: the rows go to a file of the data directory first, one JSON
 * object per line with its hashes, so the old history can still be read and checked. If the file cannot be
 * written nothing is sealed. Where the databases are encrypted the file is one too: `npm run archive` reads it.
 * @param {boolean} [o.packed]  write it compressed (`.jsonl.gz`)
 */
export function sealToFile(table, seal, { upToId, actor, note, packed = false }) {
  const range = pdb.prepare(`SELECT MIN(id) AS first, MAX(CASE WHEN row_hash IS NOT NULL THEN id END) AS last FROM ${table} WHERE id <= ?`)
    .get(upToId || Number.MAX_SAFE_INTEGER);
  if (range.last == null) return seal({ upToId, actor, note });

  const dir = path.join(DATA_DIR, 'archive');
  fs.mkdirSync(dir, { recursive: true });
  const name = `${table}-${range.first}-${range.last}`;
  const closed = !!databaseKey();
  const end = closed ? '.jsonl.db' : packed ? '.jsonl.gz' : '.jsonl';
  let file = path.join(dir, `${name}${end}`);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${name}-${n}${end}`);
  const rows = function* () { for (const row of pdb.prepare(`SELECT * FROM ${table} WHERE id <= ? ORDER BY id`).iterate(range.last)) yield JSON.stringify(row); };
  try {
    if (closed) writeRecords(file, rows()); else inLines(file, rows(), packed);
    const r = seal({ upToId: range.last, actor, note: [note, `rows kept in ${path.basename(file)}`].filter(Boolean).join(' · ') });
    if (r.sealed) return { ...r, file };
    fs.rmSync(file, { force: true });
    return r;
  } catch (err) {
    // Only remove the copy while the rows are certainly still in the table.
    if (pdb.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(range.last)) fs.rmSync(file, { force: true });
    throw err;
  }
}

function inLines(file, rows, packed) {
  const out = fs.openSync(file, 'wx', 0o600);
  // Compressed pieces one after the other are a compressed file.
  const write = (lines) => { if (lines.length) fs.writeFileSync(out, packed ? zlib.gzipSync(lines.join('')) : lines.join('')); }; // writeSync may write a part of it
  try {
    let lines = [];
    for (const row of rows) {
      lines.push(`${row}\n`);
      if (lines.length === BLOCK) { write(lines); lines = []; }
    }
    write(lines);
    fs.fsyncSync(out);
  } finally { fs.closeSync(out); }
}

#!/usr/bin/env node
/**
 * The old records that ISL took out of an encrypted database, one line of JSON each, as they were.
 *
 *   node tools/archive.mjs .data/archive/audit-1-5000.jsonl.db > audit.jsonl
 *
 * What it writes is in clear text. The files that end with .jsonl or .jsonl.gz are already.
 */
const [file] = process.argv.slice(2);
if (!file?.endsWith('.db')) { console.error('Usage: node tools/archive.mjs <file>.jsonl.db'); process.exit(2); }

await import('../src/config.js'); // the key can be in .env, or in the vault
const { openDatabase } = await import('../src/sqlite.js');
try {
  const db = openDatabase(file, { readOnly: true });
  for (const { record } of db.prepare('SELECT record FROM records ORDER BY n').iterate()) process.stdout.write(`${record}\n`);
  db.close();
} catch (err) { console.error(err.message); process.exitCode = 1; }

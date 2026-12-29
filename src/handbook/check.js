import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHELVES, problemsOf } from './pages.js';

/**
 * `node src/handbook/check.js [shelf/page …]`: what is wrong with the pages, all of them or those named.
 * It opens no database and changes nothing.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const asked = process.argv.slice(2).map((a) => a.replace(/\\/g, '/').replace(/^.*handbook\//, '').replace(/\.md$/, ''));
const all = Object.keys(SHELVES).flatMap((s) => (fs.existsSync(path.join(HERE, s)) ? fs.readdirSync(path.join(HERE, s)).filter((f) => f.endsWith('.md')).map((f) => `${s}/${f.slice(0, -3)}`) : []));
let wrong = 0;
for (const name of asked.length ? asked : all) {
  const [shelf, id] = name.split('/');
  const file = path.join(HERE, shelf, `${id}.md`);
  const found = !SHELVES[shelf] || !fs.existsSync(file) ? ['there is no such page'] : problemsOf(fs.readFileSync(file, 'utf8'), { shelf, id });
  wrong += found.length;
  if (found.length) console.log(`${name}\n${found.map((p) => `  - ${p}`).join('\n')}`);
  else if (asked.length) console.log(`${name}: good, ${fs.statSync(file).size} bytes`);
}
console.log(wrong ? `${wrong} things to put right.` : `${asked.length || all.length} pages, nothing to put right.`);
process.exitCode = wrong ? 1 : 0;

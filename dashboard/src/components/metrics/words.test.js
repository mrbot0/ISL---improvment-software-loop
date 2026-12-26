import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import italian from '../../i18n.it.js';

/**
 * The words kept in a table are translated when they are drawn, `tr(TABLE[x])`, and the check of the
 * sentences cannot see through that. A label without Italian would show in English and nobody would know.
 */
const { parse } = createRequire(import.meta.url)('@babel/parser');
const SRC = path.join(__dirname, '../..');
const FILES = [
  ...['Overview', 'Insight', 'Digest', 'Health', 'Analytics', 'Telemetry', 'KPI', 'Settings', 'Logs'].map((v) => `views/${v}.jsx`),
  ...['ModelsPanel', 'ScheduleGrid', 'ActivityFeed'].map((c) => `components/${c}.jsx`),
  ...fs.readdirSync(__dirname).filter((f) => f.endsWith('.jsx') && !f.includes('.test.')).map((f) => `components/metrics/${f}`),
];
const AS_THEY_ARE = ['Italiano', 'English', 'Español', 'Français', 'Deutsch', 'Português', 'Nederlands', 'Polski']; // each language is named in itself
const prose = (s) => /^\p{L}/u.test(s) && (/^\p{Lu}/u.test(s) || /\s/.test(s)) && !/\b(?:bg|text|border)-/.test(s);

function strings(n, out = []) {
  if (Array.isArray(n)) n.forEach((x) => strings(x, out));
  else if (n && typeof n === 'object') {
    if (n.type === 'StringLiteral') out.push(n.value);
    else if (!/Function/.test(n.type || '')) for (const k of Object.keys(n)) if (!['key', 'loc', 'leadingComments', 'trailingComments'].includes(k)) strings(n[k], out);
  }
  return out;
}

it.each(FILES)('%s: every label of its tables has Italian', (file) => {
  const { program } = parse(fs.readFileSync(path.join(SRC, file), 'utf8'), { sourceType: 'module', plugins: ['jsx'] });
  const tables = program.body.map((n) => n.declaration || n).filter((n) => n?.type === 'VariableDeclaration');
  expect(strings(tables).filter(prose).filter((s) => !italian[s] && !AS_THEY_ARE.includes(s))).toEqual([]);
});

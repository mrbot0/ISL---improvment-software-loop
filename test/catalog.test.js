import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findBrowser, openBrowser } from '../src/core/browser.js';
import { buildCatalogue, look } from '../tools/catalog.mjs';
import { changes, report } from '../tools/pictures.mjs';
import { tempDir } from './tempDir.js';

/** The catalogue of the components, in a real browser: every state can be read, and a change of look is seen. */
const dashboard = path.resolve(import.meta.dirname, '../dashboard');
const skip = !findBrowser() ? 'no browser on this machine' : !fs.existsSync(path.join(dashboard, 'node_modules/vite')) ? 'the packages of the dashboard are not installed' : false;
let browser; let built; let dir;
before(async () => { if (skip) return; dir = tempDir('catalogue'); built = buildCatalogue(dashboard, path.join(dir, 'now')); browser = await openBrowser(); });
after(async () => { await browser?.close(); });

test('every state of every piece can be read and used, in both themes and under a finger', { skip }, async () => {
  const wrong = [];
  await Promise.all(['dark', 'light'].flatMap((theme) => [900, 390].map(async (width) => {
    for (const [name, { problems }] of await look(browser, built, { theme, width, phone: width < 700, pictures: false })) wrong.push(...problems.map((p) => `${name}, ${theme}, ${width}: ${p}`));
  })));
  assert.deepEqual(wrong.sort(), []);
});

/** The names of what differs. With `ISL_SHOTS=<folder>`, the pictures that should have been the same stay there. */
function named(found, expected, file) {
  const wrong = found.filter((c) => !expected.includes(c.name));
  if (wrong.length && process.env.ISL_SHOTS) {
    fs.mkdirSync(process.env.ISL_SHOTS, { recursive: true });
    fs.writeFileSync(path.join(process.env.ISL_SHOTS, file), report(wrong, 'These should have been the same'));
  }
  return found.map((c) => c.name);
}

test('two pictures of the same thing are the same, and a button that grew is found', { skip }, async () => {
  const other = path.join(dir, 'other');
  fs.cpSync(built, other, { recursive: true });
  const css = fs.readdirSync(path.join(other, 'assets')).find((f) => f.endsWith('.css'));
  fs.appendFileSync(path.join(other, 'assets', css), '\n.btn-secondary{padding:14px}');
  const [one, two, grown] = await Promise.all([built, built, other].map((f) => look(browser, f)));
  assert.deepEqual(named(await changes(browser, one, two), [], 'catalogue-twice.html'), []);
  const found = await changes(browser, one, grown);
  assert.deepEqual(named(found, ['buttons/ready'], 'catalogue-grown.html'), ['buttons/ready']);
  assert.match(report(found, 'a try'), /1 states look different[^]*buttons\/ready[^]*data:image\/png/);
});

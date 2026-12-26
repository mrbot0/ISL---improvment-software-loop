import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startFakeModel } from './helpers/fakeModel.js';
import { tempDir } from './tempDir.js';

/** Only the first forty lines of a file used to be known: a function at line 900 could not be found by what it does. */
const filler = (n) => Array.from({ length: n }, (_, i) => `// line ${i}`).join('\n');
let model;
let m;
let dir;

before(async () => {
  model = await startFakeModel();
  dir = tempDir('pieces');
  await import('../src/db_iteration.js');
  m = {
    ...(await import('../src/db.js')),
    ...(await import('../src/context/knowledgeIndex.js')),
    config: await import('../src/config.js'),
  };
  m.config.ollama.host = process.env.OLLAMA_HOST;
  m.config.ollama.embedModel = '';
  const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
  put('src/orders.js', [
    'import x from "y";', filler(900),
    '/** Gives the money back when the parcel never arrives. */', 'export function settle(order) {', '  return x(order);', '}', '',
    'export function parcelOne() { return "parcel"; }', 'export function parcelTwo() { return "parcel"; }', 'export function parcelThree() { return "parcel"; }',
  ].join('\n'));
  put('src/other.js', 'export const parcel = 1;\n');
  put('src/città.py', 'def saluta():\n    """La città più bella"""\n');
  m.openProjectDb(path.join(dir, 'p.sqlite'));
  m.config.setActiveProjectConfig({ ...m.config.resolveProjectConfig({ id: 'pieces', codePath: dir }), productDirs: ['src'] });
});
after(async () => { m.closeProjectDb(); await model.close(); });

test('a file is cut where its functions start, and nothing of it is left out', () => {
  const src = ['a', '', '// about b', 'export function bbb() {', '}', filler(150), 'function ccc() {', '}'].join('\n');
  const { pieces, lines } = m.piecesOf(src, 'javascript');
  assert.deepEqual(pieces.filter((p) => !p.part).map((p) => [p.name, p.start]), [[null, 1], ['bbb', 2], ['ccc', 126]]);
  const covered = pieces.flatMap((p) => Array.from({ length: p.end - p.start + 1 }, (_, i) => p.start + i));
  assert.deepEqual(covered, lines.map((_, i) => i + 1));
});

test('a function far down a file is found by what is written above it, with its line', async () => {
  const [first] = (await m.queryIndex('money back')).results;
  assert.deepEqual([first.title, first.symbol, first.id], ['src/orders.js', 'settle', 'code:src/orders.js#settle']);
  assert.match(first.snippet, /money back/);
  assert.ok(first.line > 870 && first.line <= 903, `line ${first.line}`);
  assert.equal((await m.queryIndex('città bella')).results[0].symbol, 'saluta', 'a word with an accent is one word');
});

test('a question answered after another project was opened never shows the files of that one', async () => {
  const elsewhere = tempDir('pieces-other');
  fs.mkdirSync(path.join(elsewhere, 'src'));
  fs.writeFileSync(path.join(elsewhere, 'src/other.js'), 'export const parcel = "private";\n');
  const here = { ...m.config.resolveProjectConfig({ id: 'pieces', codePath: dir }), productDirs: ['src'] };
  await m.queryIndex('parcel');
  const asked = m.queryIndex('parcel');
  m.config.setActiveProjectConfig({ ...m.config.resolveProjectConfig({ id: 'pieces-other', codePath: elsewhere }), productDirs: ['src'] });
  const { results } = await asked;
  m.config.setActiveProjectConfig(here);
  assert.match(results.find((r) => r.title === 'src/other.js').snippet, /parcel = 1/);
});

test('one big file does not fill the answer', async () => {
  const { results } = await m.queryIndex('parcel');
  assert.equal(results.filter((r) => r.title === 'src/orders.js').length, 2);
  assert.ok(results.some((r) => r.title === 'src/other.js'));
});

test('the vectors are made for what changed only, and are kept as numbers', async () => {
  m.config.ollama.embedModel = 'fake-embed';
  model.embedding = (text) => (/money/.test(text) ? [3, 4] : [-4, 3]);
  const all = await m.buildEmbeddings();
  assert.equal(all.embedded, all.total);
  const row = m.db.prepare("SELECT vector FROM knowledge_embeddings WHERE id LIKE '%#settle'").get();
  assert.equal(row.vector.length, 8);

  // One vector from before, written as text.
  m.db.prepare("UPDATE knowledge_embeddings SET vector = '[3,4]' WHERE id LIKE '%#settle'").run();
  fs.appendFileSync(path.join(dir, 'src/other.js'), 'export const more = 2;\n');
  assert.equal((await m.buildEmbeddings()).embedded, 1);

  model.embedding = () => [6, 8];
  const { results, mode } = await m.queryIndex('refund', { k: 1 });
  assert.equal(mode, 'hybrid');
  assert.deepEqual([results[0].symbol, results[0].cosine], ['settle', 1], 'found by its meaning: none of its words was asked');
});

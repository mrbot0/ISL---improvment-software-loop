import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeModel } from './helpers/fakeModel.js';

/**
 * Building the vectors of a project takes minutes, and the operator can open another project meanwhile.
 * Whatever the build does after that lands in the other project's database.
 */

let model;
let dir;
let m;

before(async () => {
  model = await startFakeModel();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-vectors-'));
  await import('../src/db_iteration.js');
  m = {
    ...(await import('../src/db.js')),
    ...(await import('../src/context/knowledgeIndex.js')),
    config: await import('../src/config.js'),
  };
  m.config.ollama.embedModel ||= 'fake-embed';
});

after(async () => {
  m?.closeProjectDb();
  await model.close();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* held */ }
});

function open(name) {
  const root = path.join(dir, name);
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  for (const f of ['one', 'two']) fs.writeFileSync(path.join(root, 'src', `${name}_${f}.js`), `export const ${f} = '${name}';\n`);
  m.openProjectDb(path.join(dir, `${name}.sqlite`));
  m.initCoreSchema();
  m.config.setActiveProjectConfig(m.config.resolveProjectConfig({ id: name, codePath: root }));
}
const ids = () => m.db.prepare('SELECT id FROM knowledge_embeddings ORDER BY id').all().map((r) => r.id);

test('a build that outlives its project writes nothing into the next one, and deletes nothing', async () => {
  open('library');
  await m.buildEmbeddings();
  const library = ids();
  assert.equal(library.length, 2);

  open('school');
  let answered = 0;
  // The switch happens while the last vector is being computed, and no vector comes back: nothing is left
  // to write, only the cleanup of "documents that no longer exist".
  model.embedding = () => { if (++answered === 2) { open('library'); return []; } return [1, 0]; };
  const r = await m.buildEmbeddings();

  assert.deepEqual(ids(), library, 'the vectors of the library are still there');
  assert.match(r.reason, /another project/);
});

test('a build of one project does not stop the next project from having its own', async () => {
  open('museum');
  let release;
  model.embedding = () => new Promise((r) => { release = () => r([1, 0]); });
  assert.equal(m.startEmbeddingBuild(), true);
  assert.equal(m.startEmbeddingBuild(), false, 'one build for each project');
  assert.equal((await m.knowledgeStats()).building, true);

  open('harbour');
  assert.equal((await m.knowledgeStats()).building, false, 'this project has no build running');
  while (!release) await new Promise((r) => { setTimeout(r, 5); });
  model.embedding = () => [0, 1];
  const r = await m.buildEmbeddings();
  release();
  await new Promise((res) => { setTimeout(res, 50); });
  assert.equal(r.embedded, 2);
  assert.deepEqual(ids(), ['code:src/harbour_one.js', 'code:src/harbour_two.js']);
  assert.equal((await m.knowledgeStats()).building, false);
});

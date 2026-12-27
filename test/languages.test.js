import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { startFakeModel } from './helpers/fakeModel.js';

const upper = (prompt) => JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(prompt)).map(([k, v]) => [k, v.toUpperCase().replace(/\{\w+\}/g, (h) => h.toLowerCase())])));
const model = await startFakeModel({ answer: () => '{}' });
const L = await import('../src/platform/languages.js');
const { DATA_DIR } = await import('../src/config.js');
test.after(() => model.close?.());

const lastUser = () => model.requests.at(-1).messages.findLast((m) => m.role === 'user').content;

test('a language written by a person: what lost its places is left out, and the rest is kept', () => {
  const { language, leftOut } = L.saveLanguage('es', { name: 'Español', pages: { Save: 'Guardar', '{n} files': 'archivos', Empty: ' ' }, server: { 'run {0} ended': 'la ejecución {0} terminó' } });
  assert.deepEqual([language.name, language.sentences, leftOut], ['Español', 2, 2]);
  assert.deepEqual(L.languageWords('es'), { pages: { Save: 'Guardar' }, server: { 'run {0} ended': 'la ejecución {0} terminó' } });
  assert.throws(() => L.saveLanguage('it', { name: 'x', pages: { Save: 'x' } }), /comes with ISL/);
  assert.throws(() => L.saveLanguage('../x', { name: 'x', pages: { Save: 'x' } }), /two letters/);
  assert.throws(() => L.saveLanguage('fr', { name: 'x', pages: {} }), /not a list/);
  assert.throws(() => L.languageWords('fr'), /no such language/);
});

test('the model writes what is missing, a batch at a time, and never touches what a person wrote', async () => {
  model.answer = () => upper(lastUser());
  const pages = ['Save', ...Array.from({ length: 30 }, (_, i) => `Sentence ${i} of {total}`)];
  assert.deepEqual(L.translateLanguage('es', { name: 'Español', pages, server: ['ended {0}'] }), { busy: false, total: 31 });
  assert.deepEqual(L.translateLanguage('es', { name: 'Español', pages, server: [] }), { busy: true });
  assert.throws(() => L.translateLanguage('fr', { name: 'Français', pages, server: [] }), /Another language/);
  await L.translationOver('es');
  const words = L.languageWords('es');
  assert.equal(words.pages.Save, 'Guardar');
  assert.equal(words.pages['Sentence 29 of {total}'], 'SENTENCE 29 OF {total}');
  assert.equal(words.server['ended {0}'], 'ENDED {0}');
  assert.equal(L.listLanguages()[0].working, null);
});

test('a model that does not translate is stopped, and it says so', async () => {
  model.answer = () => '{}';
  L.translateLanguage('fr', { name: 'Français', pages: Array.from({ length: 200 }, (_, i) => `Word ${i}`), server: [] });
  const asked = model.requests.length;
  await L.translationOver('fr');
  assert.ok(model.requests.length - asked <= 4);
  assert.match(L.listLanguages().find((l) => l.code === 'fr').problem, /choose another one/);
  // Whoever has not signed in sees the names, and nothing about this server.
  assert.deepEqual(L.listLanguages({ detailed: false }), [{ code: 'es', name: 'Español' }, { code: 'fr', name: 'Français' }]);
});

test('a language that is removed can be put back', () => {
  const { deleted, putBack } = L.removeLanguage('es');
  assert.equal(deleted, 1);
  assert.ok(!fs.existsSync(path.join(DATA_DIR, 'languages', 'es.json')));
  putBack();
  assert.equal(L.languageWords('es').pages.Save, 'Guardar');
  assert.equal(L.removeLanguage('de').deleted, 0);
});

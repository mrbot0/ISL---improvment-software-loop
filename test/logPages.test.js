import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { logPage } from '../src/platform/logPages.js';
import { pageAsked } from '../src/platform/limits.js';

const db = new DatabaseSync(':memory:');
db.exec('CREATE TABLE done (id INTEGER PRIMARY KEY, ts INTEGER, actor TEXT, action TEXT, target TEXT)');
const add = db.prepare('INSERT INTO done (ts, actor, action, target) VALUES (?, ?, ?, ?)');
for (let i = 1; i <= 25; i++) add.run(i * 1000, i % 2 ? 'marta@example.test' : null, i % 5 ? 'review.approved' : 'user.created', i === 7 ? '100%_done' : `change ${i}`);
const filters = { when: ['ts', 'time'], who: ['actor', 'text'], what: ['action', 'choice'], target: ['target', 'text'] };
const page = (query = {}, more = {}) => logPage({ db, table: 'done', filters, query, limit: 10, ...more });
const ids = (p) => p.rows.map((r) => r.id);

test('goes back page after page to the first row, and says how many there are', () => {
  const seen = [];
  let before; let pages = 0;
  do { const p = page({}, { before }); seen.push(...ids(p)); assert.equal(p.total, 25); before = p.next; pages += 1; } while (before);
  assert.deepEqual(seen, Array.from({ length: 25 }, (_, i) => 25 - i));
  assert.equal(pages, 3);
});

test('a row that arrives while one reads does not show a row twice', () => {
  const first = page();
  add.run(26_000, 'luca@example.test', 'user.created', 'new');
  assert.equal(ids(page({}, { before: first.next }))[0], 15);
  db.exec('DELETE FROM done WHERE id = 26');
});

test('a last page that is exactly full says that nothing comes after', () => {
  assert.equal(page({}, { limit: 25 }).next, null);
});

test('filters hold together, count what they leave, and read a word as it is written', () => {
  assert.deepEqual([page({ what: 'user.created' }).total, page({ what: 'user.created', who: 'MARTA' }).total], [5, 3]);
  assert.deepEqual(ids(page({ target: '0%_d' })), [7], '% and _ are letters, not "anything"');
  assert.deepEqual(ids(page({ target: '2 change' })), [25, 24, 23, 22, 21, 20, 12, 2], 'the words in any order');
  assert.deepEqual(ids(page({ when: '3000..5000' })), [4, 3], 'the second moment is left out');
  assert.equal(page({ what: 'user.created|review.approved' }).total, 25);
});

test('what cannot be understood hides nothing, and a name that is not a filter is not read', () => {
  for (const query of [{ when: 'yesterday' }, { who: '   ' }, { what: '|' }, { who: ['a', 'b'] }, { 'id = 1 OR 1': 'x' }, { __proto__: 'x' }]) assert.equal(page(query).total, 25, JSON.stringify(query));
  assert.equal(page({ who: "' OR 1=1 --" }).total, 0, 'words, never SQL');
});

test('a request cannot ask for all the rows, or start from nowhere', () => {
  assert.deepEqual([pageAsked({ limit: '-1' }).limit, pageAsked({ limit: '99999' }).limit, pageAsked({ before: 'x' }).before, pageAsked({ before: '12' }).before], [100, 1000, undefined, 12]);
});

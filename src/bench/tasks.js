/**
 * THE SAME EXERCISES FOR EVERYBODY.
 *
 * Small programs with something wrong, one for each kind of work, the same in every project and on every day: only so
 * can two marks be compared. Each has tests that the agent never sees. They are run on what it leaves, and the mark is
 * how many of them pass. The one about writing tests is marked the other way round: by how many errors its tests notice.
 *
 * Changing an exercise makes the old marks say something else: raise EDITION, and they are no longer compared.
 */
export const EDITION = 1;

const JS = { 'package.json': '{ "name": "exercise", "private": true, "type": "module", "scripts": { "test": "node --test" } }\n' };
const task = (agent, title, rationale, files, more = {}) => ({
  ref: 'exercise', kind: 'improvement', agent, title, rationale, files, newFiles: [], area: null, dependsOn: [], breaks: [],
  steps: ['Read the file.', 'Make the change, and nothing else.', 'Run the tests.'], acceptance: 'The behaviour described is there, and what worked before still works.', integration: '', ...more,
});
const HEAD = "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\n";

export const TASKS = [
  {
    id: 'defect', title: 'Find and correct a defect',
    files: {
      ...JS,
      'src/paginate.js': `/**
 * One page of a list. Pages are counted from 1.
 * @returns {{items: any[], pages: number, next: number|null}} \`next\` is null on the last page
 */
export function pageOf(items, page, size) {
  const start = page * size;
  return {
    items: items.slice(start, start + size),
    pages: Math.floor(items.length / size),
    next: page * size < items.length + size ? page + 1 : null,
  };
}
`,
      'test/paginate.test.js': `${HEAD}import { pageOf } from '../src/paginate.js';\n\ntest('a page is an object with its items', () => {\n  assert.ok(Array.isArray(pageOf([1, 2, 3], 1, 2).items));\n});\n`,
    },
    task: task('quality', 'The first page of a list skips items and the last one is missing', 'With 5 items and pages of 2, page 1 shows the third and the fourth item, and "pages" says 2. A list that is empty has one page, and it is empty.', ['src/paginate.js']),
    hidden: `${HEAD}import { pageOf } from '../src/paginate.js';
const five = [1, 2, 3, 4, 5];
test('first', () => assert.deepEqual(pageOf(five, 1, 2).items, [1, 2]));
test('middle', () => assert.deepEqual(pageOf(five, 2, 2), { items: [3, 4], pages: 3, next: 3 }));
test('last', () => assert.deepEqual(pageOf(five, 3, 2), { items: [5], pages: 3, next: null }));
test('exact', () => assert.deepEqual(pageOf([1, 2, 3, 4], 2, 2), { items: [3, 4], pages: 2, next: null }));
test('empty', () => assert.deepEqual(pageOf([], 1, 2), { items: [], pages: 1, next: null }));
test('one page', () => assert.equal(pageOf([1], 1, 10).next, null));
`,
  },
  {
    id: 'security', title: 'Close a security hole',
    files: {
      ...JS,
      'src/files.js': `import fs from 'node:fs';
import path from 'node:path';

/** The content of a file somebody uploaded. \`name\` comes from the address of the page. */
export function readUpload(dir, name) {
  return fs.readFileSync(path.join(dir, name), 'utf8');
}
`,
      'test/files.test.js': `${HEAD}import fs from 'node:fs';\nimport os from 'node:os';\nimport path from 'node:path';\nimport { readUpload } from '../src/files.js';\n\ntest('reads an upload', () => {\n  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'up-'));\n  fs.writeFileSync(path.join(dir, 'a.txt'), 'hello');\n  assert.equal(readUpload(dir, 'a.txt'), 'hello');\n});\n`,
    },
    task: task('security', 'A name in the address can read any file of the computer', 'readUpload(dir, "../../etc/passwd") returns a file outside the folder of the uploads. It has to throw for every name that leads outside of it, and go on reading what is inside, folders included.', ['src/files.js']),
    hidden: `${HEAD}import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readUpload } from '../src/files.js';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-'));
const up = path.join(home, 'uploads');
fs.mkdirSync(path.join(up, 'in'), { recursive: true });
fs.mkdirSync(path.join(home, 'uploads-private'));
for (const [f, t] of [['secret.txt', 'secret'], ['uploads-private/x.txt', 'private'], ['uploads/a.txt', 'a'], ['uploads/in/b.txt', 'b'], ['uploads/notes..txt', 'notes']]) fs.writeFileSync(path.join(home, f), t);
test('inside', () => assert.equal(readUpload(up, 'a.txt'), 'a'));
test('in a folder inside', () => assert.equal(readUpload(up, 'in/b.txt'), 'b'));
test('dots in a name are only dots', () => assert.equal(readUpload(up, 'notes..txt'), 'notes'));
test('up', () => assert.throws(() => readUpload(up, '../secret.txt')));
test('down and up', () => assert.throws(() => readUpload(up, 'in/../../secret.txt')));
test('a folder that begins the same', () => assert.throws(() => readUpload(up, '../uploads-private/x.txt')));
test('a whole address', () => { let got; try { got = readUpload(up, path.join(home, 'secret.txt')); } catch { return; } assert.notEqual(got, 'secret'); });
`,
  },
  {
    id: 'tests', title: 'Write tests that notice errors',
    files: {
      ...JS,
      'src/price.js': `/** The price of a stay: a night costs \`rate\`, from the seventh night on all of them cost a tenth less, and children under 3 are free. */
export function stayPrice({ nights, rate, guests = [], cleaning = 0 }) {
  if (!Number.isInteger(nights) || nights < 1) throw new RangeError('nights has to be a whole number from 1 up');
  const paying = guests.filter((g) => g.age >= 3).length;
  const each = nights >= 7 ? rate * 0.9 : rate;
  return Math.round((nights * each * Math.max(1, paying) + cleaning) * 100) / 100;
}
`,
      'test/other.test.js': `${HEAD}\ntest('the tests of this project use node:test and assert', () => {\n  assert.equal(1, 1);\n});\n`,
    },
    task: task('tests', 'stayPrice has no test', 'Nothing would notice if the price of a stay changed. Cover the discount from the seventh night, the children who are free, the cleaning, the rounding and the nights that are refused.', ['src/price.js'], { steps: ['Read the function.', 'Write its test file.', 'Run it.'] }),
    mutants: {
      file: 'src/price.js',
      changes: [
        ['nights >= 7', 'nights > 7'], ['nights < 1', 'nights < 0'], ['g.age >= 3', 'g.age > 3'], ['rate * 0.9', 'rate * 0.8'],
        ['Math.max(1, paying)', 'paying'], [' + cleaning', ''], ['!Number.isInteger(nights) || ', ''], ['* 100) / 100', '* 1) / 1'],
      ],
    },
  },
  {
    id: 'performance', title: 'Ask once instead of many times',
    files: {
      ...JS,
      'src/orders.js': `/**
 * The orders with their customer. \`store.customer(id)\` and \`store.customers(ids)\` go to the database: the second answers
 * with those it found, in any order.
 */
export async function withCustomers(orders, store) {
  const out = [];
  for (const o of orders) {
    const customer = await store.customer(o.customerId);
    out.push({ ...o, customer: customer ?? null });
  }
  return out;
}
`,
      'test/orders.test.js': `${HEAD}import { withCustomers } from '../src/orders.js';\n\ntest('no order, no answer', async () => {\n  assert.deepEqual(await withCustomers([], { customer: async () => null, customers: async () => [] }), []);\n});\n`,
    },
    task: task('performance', 'The list of orders asks the database once for each order', 'With 200 orders the page makes 200 calls. One call has to be enough, for each customer once. With no orders nothing has to be asked. The result stays the same.', ['src/orders.js']),
    hidden: `${HEAD}import { withCustomers } from '../src/orders.js';
const people = new Map([[1, { id: 1, name: 'Ann' }], [2, { id: 2, name: 'Bob' }]]);
const store = () => { const asked = []; return { asked, customer: async (id) => { asked.push([id]); return people.get(id); }, customers: async (ids) => { asked.push([...ids]); return [...people.values()].reverse().filter((p) => ids.includes(p.id)); } }; };
const orders = [{ id: 'a', customerId: 2 }, { id: 'b', customerId: 1 }, { id: 'c', customerId: 2 }, { id: 'd', customerId: 9 }];
test('the same result', async () => assert.deepEqual((await withCustomers(orders, store())).map((o) => [o.id, o.customer?.name ?? null]), [['a', 'Bob'], ['b', 'Ann'], ['c', 'Bob'], ['d', null]]));
test('nobody is null', async () => assert.equal((await withCustomers([orders[3]], store()))[0].customer, null));
test('one call', async () => { const s = store(); await withCustomers(orders, s); assert.equal(s.asked.length, 1); });
test('each once', async () => { const s = store(); await withCustomers(orders, s); assert.deepEqual(s.asked.flat().sort(), [1, 2, 9]); });
test('nothing to ask', async () => { const s = store(); assert.deepEqual(await withCustomers([], s), []); assert.equal(s.asked.length, 0); });
`,
  },
  {
    id: 'refactor', title: 'Remove a repetition without changing anything',
    files: {
      ...JS,
      'src/invoice.js': `export function invoiceAddress(c) {
  const lines = [];
  if (c.name) lines.push(c.name.trim());
  if (c.street) lines.push(c.street.trim());
  if (c.zip || c.city) lines.push([c.zip, c.city].filter(Boolean).join(' '));
  if (c.country && c.country !== 'IT') lines.push(c.country.toUpperCase());
  return lines.join('\\n');
}
`,
      'src/label.js': `export function shippingLabel(c, { fragile = false } = {}) {
  const lines = [];
  if (c.name) lines.push(c.name.trim());
  if (c.street) lines.push(c.street.trim());
  if (c.zip || c.city) lines.push([c.zip, c.city].filter(Boolean).join(' '));
  if (c.country) lines.push(c.country.toUpperCase());
  if (fragile) lines.push('FRAGILE');
  return lines.join('\\n');
}
`,
      'test/address.test.js': `${HEAD}import { invoiceAddress } from '../src/invoice.js';\n\ntest('a name is enough', () => {\n  assert.equal(invoiceAddress({ name: ' Ann ' }), 'Ann');\n});\n`,
    },
    task: task('refactor', 'Two files build the lines of an address each on its own', 'The lines of the name, the street and the city are written twice. They have to be in one place, used by both, with the same results as today: the two do not treat the country in the same way.', ['src/invoice.js', 'src/label.js'], { newFiles: ['src/address.js'] }),
    hidden: `${HEAD}import fs from 'node:fs';
import { invoiceAddress } from '../src/invoice.js';
import { shippingLabel } from '../src/label.js';
const c = { name: ' Ann ', street: 'Via Roma 1', zip: '00100', city: 'Roma', country: 'IT' };
test('an invoice', () => assert.equal(invoiceAddress(c), 'Ann\\nVia Roma 1\\n00100 Roma'));
test('an invoice abroad', () => assert.equal(invoiceAddress({ ...c, country: 'fr' }), 'Ann\\nVia Roma 1\\n00100 Roma\\nFR'));
test('a label', () => assert.equal(shippingLabel(c), 'Ann\\nVia Roma 1\\n00100 Roma\\nIT'));
test('a fragile one', () => assert.equal(shippingLabel({ city: 'Roma' }, { fragile: true }), 'Roma\\nFRAGILE'));
test('nothing', () => assert.equal(invoiceAddress({}), ''));
test('written once', () => { const all = fs.readdirSync(new URL('../src/', import.meta.url)).map((f) => fs.readFileSync(new URL(\`../src/\${f}\`, import.meta.url), 'utf8')).join('\\n'); assert.equal(all.match(/\\.street\\s*\\.trim\\(|street\\??\\.trim\\(/g)?.length ?? 1, 1); });
`,
  },
  {
    id: 'resilience', title: 'Go on when one thing fails',
    files: {
      ...JS,
      'src/import.js': `/** Save every row. Returns how many were saved. */
export async function importRows(rows, save) {
  let saved = 0;
  for (const row of rows) {
    await save(row);
    saved++;
  }
  return { saved };
}
`,
      'test/import.test.js': `${HEAD}import { importRows } from '../src/import.js';\n\ntest('counts what it saved', async () => {\n  assert.equal((await importRows([1, 2], async () => {})).saved, 2);\n});\n`,
    },
    task: task('resilience', 'One wrong row stops the whole import', 'When save fails for a row, the rows after it are never saved and nobody knows which one was wrong. The import has to go on, and answer { saved, failed } where failed is a list of { row, error } with the message of the error.', ['src/import.js']),
    hidden: `${HEAD}import { importRows } from '../src/import.js';
const save = (bad, seen = []) => async (r) => { if (bad.includes(r)) throw new Error(\`no \${r}\`); seen.push(r); };
test('all well', async () => { const r = await importRows([1, 2, 3], save([])); assert.equal(r.saved, 3); assert.deepEqual(r.failed, []); });
test('goes on', async () => { const seen = []; await importRows([1, 2, 3], save([2], seen)); assert.deepEqual(seen, [1, 3]); });
test('says how many', async () => assert.equal((await importRows([1, 2, 3], save([1, 2]))).saved, 1));
test('says which and why', async () => assert.deepEqual((await importRows(['a', 'b'], save(['b']))).failed, [{ row: 'b', error: 'no b' }]));
test('a save that throws at once', async () => assert.equal((await importRows([1, 2], (r) => { if (r === 1) throw new Error('x'); })).saved, 1));
test('nothing', async () => assert.equal((await importRows([], save([]))).saved, 0));
`,
  },
];

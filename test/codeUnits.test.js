import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeProjectDb, db, initCoreSchema, openProjectDb } from '../src/db.js';
import { pickFunctionsToImprove } from '../src/db_iteration.js';
import { setActiveProjectConfig } from '../src/config.js';
import { catalog } from '../src/iteration/cataloger.js';
import { unitsOf } from '../src/iteration/codeUnits.js';

/** The planner improves what is catalogued. A language nobody reads is a project with nothing to improve. */
let dir;
const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'isl-units-'));
  openProjectDb(path.join(dir, 'p.sqlite'));
  initCoreSchema();
  setActiveProjectConfig({ repoRoot: dir, codeDirs: ['src', 'builders'] });
});
after(() => { closeProjectDb(); fs.rmSync(dir, { recursive: true, force: true }); });

const short = (src, language) => unitsOf(src, language).map((u) => `${u.exported ? '+' : ''}${u.kind} ${u.name}`);

test('the pieces of a file are found in the language it is written in', () => {
  assert.deepEqual(short('export async function loadAll(a) {\nconst Card = ({ x }) => {\nrouter.get("/x", h);\nexport class Shop {', 'javascript'), ['+function loadAll', 'component Card', 'route GET /x', '+class Shop']);
  assert.deepEqual(short('export function pick<T>(list: T[], n: number): T {\nexport const sum = (a: number, b: number): number => a + b;\nconst run2 = async <T,>(a: T): Promise<T> => a;', 'typescript'), ['+function pick', '+function sum', 'function run2']);
  assert.deepEqual(short('class Cart(Base):\n    def total(self, tax):\ndef _hidden():\nasync def fetch(url):\n@app.get("/items")\ndef items():', 'python'), ['+class Cart', 'function total', 'function _hidden', '+function fetch', 'route GET /items', '+function items']);
  assert.deepEqual(short('func (s *Store) Load(id int) error {\nfunc parse[T any](x T) {\ntype Store struct {', 'go'), ['+function Load', 'function parse', '+class Store']);
  assert.deepEqual(short('pub async fn serve(port: u16) -> Result<()> {\nfn inner() {\npub struct Config {', 'rust'), ['+function serve', 'function inner', '+class Config']);
  assert.deepEqual(short('public final class Orders {\n  private static List<String> names(int a) {\n  public Order find(String id) throws IOException {\n    return build(id);\n    if (x) {\n    String label = name(id);', 'java'), ['+class Orders', 'function names', '+function find']);
  assert.deepEqual(short('public record Money(int Amount);\n    public async Task<Order> LoadAsync(int id)\n    {\n        await Save(order);', 'csharp'), ['+class Money', '+function LoadAsync']);
  assert.deepEqual(short('data class User(val id: Int)\nprivate fun String.clean(): String {\nsuspend fun load(id: Int) = 1', 'kotlin'), ['+class User', 'function clean', '+function load']);
  assert.deepEqual(short('class Shop\n  def total(tax)\n  def ready?', 'ruby'), ['+class Shop', '+function total', '+function ready?']);
  assert.deepEqual(short('  public static function find($id) {\n  private function clean() {', 'php'), ['+function find', 'function clean']);
  assert.deepEqual(short('static int parse_row(const char *row) {\n  return next(row);', 'c'), ['+function parse_row']);
  assert.deepEqual(unitsOf('x', 'cobol'), []);
});

test('a line written by a machine does not hold everything up', () => {
  const started = Date.now();
  for (const language of ['typescript', 'java', 'kotlin']) unitsOf(`${'a<b> '.repeat(390)}\n${'public '.repeat(280)}\n${'x'.repeat(500_000)}`, language);
  assert.ok(Date.now() - started < 1000);
});

test('a project in Python, Go or TypeScript has something to improve, and what is deleted leaves the list', async () => {
  put('src/cart.py', 'def total(rows):\n    for r in rows:\n        if r:\n            pass\n');
  put('src/use.py', 'from cart import total\nprint(total([]))\n');
  put('src/store.go', 'package store\nfunc Load(id int) int {\n\tif id > 0 {\n\t}\n\treturn 1\n}\n');
  put('src/view.tsx', 'export function View() { return null; }\n');
  put('src/tests/test_cart.py', 'def test_total():\n    pass\n');
  put('src/vendor/lib.go', 'package lib\nfunc Theirs() {}\n');
  put('builders/make.ts', 'export function makeOne() {}\n');
  const r = await catalog({ logger: {} });
  const names = () => pickFunctionsToImprove(50).map((f) => `${f.path}#${f.name}`).sort();
  assert.deepEqual(names(), ['builders/make.ts#makeOne', 'src/cart.py#total', 'src/store.go#Load', 'src/view.tsx#View']);
  assert.equal(r.functions, 4);
  assert.equal(db.prepare("SELECT fan_in FROM functions WHERE name = 'total'").get().fan_in, 1);

  const again = await catalog({ logger: {} });
  assert.deepEqual([again.read, again.changed], [0, 0], 'nothing changed: nothing is read and nothing is written');

  fs.rmSync(path.join(dir, 'src/store.go'));
  put('src/cart.py', 'def grand_total(rows):\n    pass\n');
  const later = await catalog({ logger: {} });
  assert.deepEqual([later.read, later.changed], [1, 1]);
  assert.deepEqual(names(), ['builders/make.ts#makeOne', 'src/cart.py#grand_total', 'src/view.tsx#View']);
});

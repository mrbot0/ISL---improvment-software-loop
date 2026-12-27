import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildImportGraph } from '../src/iteration/importGraph.js';
import { surfaceNotes } from '../src/iteration/implementer.js';

/** Who depends on a file, and what a change took away, in the languages people write programs in. */

const uses = (files, target) => buildImportGraph(Object.keys(files).map((file) => ({ file })), (rel) => {
  if (!(rel in files)) throw new Error('not there');
  return files[rel];
}).dependentsOf(target).sort();

const CASES = {
  'JavaScript: a relative path, an index and the usual alias': ['src/a/index.ts', ['src/b.js', 'src/deep/c.tsx', 'test/a.test.js'], {
    'src/a/index.ts': 'export const one = 1;', 'src/b.js': "import { one } from './a';", 'src/deep/c.tsx': "import { one } from '@/a';",
    'test/a.test.js': "const { one } = require('../src/a/index.js');", 'src/no.js': "import a from 'a';",
  }],
  'Python: absolute from the project, relative, and a module brought in by name': ['shop/money.py', ['shop/cart.py', 'shop/deep/x.py', 'tests/test_money.py'], {
    'shop/__init__.py': '', 'shop/money.py': 'def total():\n    pass\n', 'shop/cart.py': 'from .money import total\n', 'shop/deep/x.py': 'from .. import money\n',
    'tests/test_money.py': 'from shop.money import total\n', 'shop/no.py': 'import money_stuff\n',
  }],
  'Go: who imports the package and uses the name, not who only imports it': ['internal/money/total.go', ['cmd/main.go', 'internal/money/other.go'], {
    'go.mod': 'module example.com/shop\n', 'internal/money/total.go': 'package money\nfunc Total(n int) int { return n }\n', 'internal/money/other.go': 'package money\nvar x = Total(2)\n',
    'cmd/main.go': 'package main\nimport "example.com/shop/internal/money"\nfunc main() { money.Total(1) }\n', 'cmd/no.go': 'package main\nimport "example.com/shop/internal/money"\nvar y = money.Round(1)\n',
    'internal/else/z.go': 'package else\nfunc a() { Total(1) }\n',
  }],
  'Rust: a name of another module of the crate': ['src/money.rs', ['src/cart.rs', 'src/lib.rs'], {
    'Cargo.toml': '[package]\nname = "shop-app"\n', 'src/money.rs': 'pub fn total(n: u32) -> u32 { n }\npub struct Ledger;\n', 'src/cart.rs': 'use crate::money::{total};\nfn a() { total(1); }\n',
    'src/lib.rs': 'mod money;\npub use money::Ledger;\n', 'src/no.rs': 'fn total_of() {}\n',
  }],
  'Java: the same package, an import, and not a namesake elsewhere': ['src/main/java/shop/money/Total.java', ['src/main/java/shop/Cart.java', 'src/main/java/shop/money/Sum.java', 'src/test/java/shop/money/TotalTest.java'], {
    'src/main/java/shop/money/Total.java': 'package shop.money;\npublic class Total { public int sum() { return 1; } }\n', 'src/main/java/shop/money/Sum.java': 'package shop.money;\nclass Sum { Total t; }\n',
    'src/main/java/shop/Cart.java': 'package shop;\nimport shop.money.Total;\nclass Cart { Total t; }\n', 'src/main/java/other/No.java': 'package other;\nclass No { Total t; }\n',
    'src/test/java/shop/money/TotalTest.java': 'package shop.money;\nclass TotalTest { Total t; }\n',
  }],
  'C#: a using, and a namespace inside': ['Money/Total.cs', ['Cart.cs', 'Money/Deep/X.cs'], {
    'Money/Total.cs': 'namespace Shop.Money;\npublic class Total { }\n', 'Cart.cs': 'using Shop.Money;\nnamespace Shop;\npublic class Cart { Total t; }\n',
    'Money/Deep/X.cs': 'namespace Shop.Money.Deep;\npublic class X { Total t; }\n', 'No.cs': 'namespace Shop;\npublic class No { Total t; }\n',
  }],
  'PHP: a use, a grouped use and a require': ['src/Money/Total.php', ['src/Cart.php', 'src/Many.php', 'src/old.php'], {
    'src/Money/Total.php': '<?php\nnamespace Shop\\Money;\nclass Total { }\n', 'src/Cart.php': '<?php\nnamespace Shop;\nuse Shop\\Money\\Total;\nnew Total();\n',
    'src/Many.php': '<?php\nnamespace Shop;\nuse Shop\\Money\\{Ledger, Total};\nnew Total();\n', 'src/old.php': "<?php\nrequire_once __DIR__ . '/Money/Total.php';\n", 'src/No.php': '<?php\nnamespace Shop;\nnew Total();\n',
  }],
  'Ruby, by its path': ['lib/shop/money.rb', ['lib/shop.rb', 'lib/shop/cart.rb'], {
    'lib/shop/money.rb': 'class Money; end\n', 'lib/shop.rb': "require 'shop/money'\n", 'lib/shop/cart.rb': "require_relative 'money'\n", 'lib/no.rb': "require 'money'\n",
  }],
  'Dart, by its path or its package': ['lib/src/money.dart', ['lib/shop.dart', 'test/money_test.dart'], {
    'lib/src/money.dart': 'class Money {}\n', 'lib/shop.dart': "import 'src/money.dart';\n", 'test/money_test.dart': "import 'package:shop/src/money.dart';\n", 'lib/no.dart': "import 'dart:io';\n",
  }],
};
for (const [name, [target, expected, files]] of Object.entries(CASES)) test(name, () => assert.deepEqual(uses(files, target), expected.sort()));

test('what a change took away or changed is said in every language, not only in JavaScript', () => {
  assert.deepEqual(surfaceNotes('def total(items):\n    pass\ndef _own():\n    pass\n', 'def total(items, vat):\n    pass\n', 'shop/money.py'), ['new signature: `total(items, vat)`']);
  assert.deepEqual(surfaceNotes('package m\nfunc Total(n int) int {\n}\nfunc Round(n int) int {\n}\n', 'package m\nfunc Total(n int) int {\n}\n', 'm/t.go'), ['removed export `Round`']);
  assert.deepEqual(surfaceNotes('public class A {\n  public int sum(int a) {\n  }\n}\n', 'public class A {\n  public int sum(int a) {\n  }\n  public int more() {\n  }\n}\n', 'A.java'), ['added export `more`']);
  assert.deepEqual(surfaceNotes(null, 'pub fn total(n: u32) -> u32 { n }\n', 'src/money.rs'), ['new file, exports `total`']);
});

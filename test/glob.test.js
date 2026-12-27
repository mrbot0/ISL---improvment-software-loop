import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matches, matchesAny } from '../src/glob.js';

const yes = (glob, ...paths) => paths.forEach((p) => assert.ok(matches(p, glob), `${glob} is ${p}`));
const no = (glob, ...paths) => paths.forEach((p) => assert.ok(!matches(p, glob), `${glob} is not ${p}`));

test('a pattern says which files it is about', () => {
  yes('src/**/*.{js,ts}', 'src/a.js', 'src/x/y/a.ts');
  no('src/**/*.{js,ts}', 'src/a.css', 'lib/src/a.js', 'src/a.jsx');
  yes('**/.env*', '.env', 'app/.env.local');
  yes('src/**', 'src/a/b', 'src/');
  no('*.js', 'src/a.js');
  yes('a?c', 'abc');
  no('a?c', 'a/c', 'ac');
  yes('a+(b).[js]', 'a+(b).[js]');
  yes('a{b', 'a{b');
  assert.equal(matchesAny('a', []), false);
});

test('one with many wildcards gives the same answers, read a piece at a time', () => {
  yes('**/src/**/*.{js,ts}', 'src/a.js', 'packages/one/src/deep/a.ts');
  no('**/src/**/*.{js,ts}', 'packages/one/lib/a.ts', 'src/a.css', 'mysrc/a.js');
  yes('**/{db,sql}/**/*_{up,down}.*', 'db/1_up.sql', 'app/sql/x/2_down.js');
  no('**/{db,sql}/**/*_{up,down}.*', 'db/1_up', 'app/x/2_down.js');
  yes('*a*b*c*', 'abc', 'xaybzc.');
  no('*a*b*c*', 'a/bc', 'cba');
  yes('**/**/**/**/a', 'a', 'x/y/a');
  no('**/**/**/**/a', 'xa', 'x/ya');
});

test('no pattern can stop ISL, whoever wrote it', () => {
  const path = `${'a/'.repeat(30)}${'a'.repeat(60)}!`;
  const began = performance.now();
  for (const piece of ['**', '**/', '*a', '**a', '{a,a}', '{**,*}']) assert.equal(matches(path, `${piece.repeat(20)}z`), false);
  assert.ok(performance.now() - began < 1000, 'as a regular expression one of these takes half a minute, and the others more');
});

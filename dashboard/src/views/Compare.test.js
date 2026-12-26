import { describe, expect, it } from 'vitest';
import { filesOf, splitFiles } from './Compare.jsx';
import { duration } from './System.jsx';

const diff = (...files) => files.map((f) => `diff --git a/${f} b/${f}\n--- a/${f}\n+++ b/${f}\n@@ -1 +1 @@\n-a\n+b`).join('\n');

describe('the files of two runs', () => {
  it('reads them from the diff, with spaces and renames', () => {
    expect(filesOf({ diff: diff('src/b.js', 'docs/my file.md') })).toEqual(['docs/my file.md', 'src/b.js']);
    expect(filesOf({ diff: 'diff --git a/old.js b/new.js\nsimilarity index 100%' })).toEqual(['new.js']);
  });

  it('uses the tasks when a run stored no diff, and nothing when there is neither', () => {
    expect(filesOf({ tasks: [{ filesChanged: ['b.js', 'a.js'] }, { filesChanged: ['a.js'] }, {}] })).toEqual(['a.js', 'b.js']);
    expect(filesOf(null)).toEqual([]);
  });

  it('puts each file on one side, or in both', () => {
    expect(splitFiles({ diff: diff('a', 'b') }, { diff: diff('b', 'c') })).toEqual({ onlyA: ['a'], both: ['b'], onlyB: ['c'] });
  });
});

it('says how long ISL has been up in the two largest units', () => {
  expect(duration(273_600)).toBe('3d 4h');
  expect(duration(3_900)).toBe('1h 5 min');
  expect(duration(12)).toBe('12s');
  expect(duration(null)).toBe('—');
});

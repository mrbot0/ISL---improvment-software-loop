import { describe, expect, it } from 'vitest';
import { marksOf, runsOf, said, shiftedOnto } from './moments.js';

const names = { ux: 'Interface', tests: 'Test engineer' };
const nameOf = (id) => names[id] ?? id;

describe('what changed meanwhile, in words', () => {
  it.each([
    [{ kind: 'release', n: 1 }, 'Release with 1 change'],
    [{ kind: 'release', n: 4 }, 'Release with 4 changes'],
    [{ kind: 'undone', n: 1 }, 'A release was undone'],
    [{ kind: 'model', model: 'big', who: ['ux'], n: 1 }, 'Interface now works with big'],
    [{ kind: 'model', model: 'big', who: ['ux', 'tests', 'docs'], n: 5 }, 'Interface, Test engineer, docs and 2 more now work with big'],
    [{ kind: 'model', model: null, who: ['ux', 'tests'], n: 2 }, 'Interface, Test engineer are back on the model set in Settings'],
    [{ kind: 'instructions', who: ['ux'], n: 1 }, 'New instructions for Interface'],
    [{ kind: 'rules', what: 'prices' }, 'Changed: The prices of the models'],
  ])('%o', (change, words) => {
    expect(said(change, nameOf)).toBe(words);
  });

  it('gives each its day, and nothing when nothing came', () => {
    expect(marksOf(undefined)).toEqual([]);
    expect(marksOf([{ t: new Date(2026, 11, 3, 9).getTime(), kind: 'undone' }])[0]).toMatchObject({ kind: 'undone', text: 'A release was undone', day: expect.stringContaining('3') });
  });
});

describe('from a chart', () => {
  it('goes to the runs of the day of who looks', () => {
    expect(runsOf(new Date(2026, 0, 5, 23, 59).getTime())).toBe('#/iterations?on=2026-01-05');
  });

  it('puts the period before behind this one, point over point, unless there is too little of it', () => {
    const period = { from: 1000, before: { from: 400, name: 'November' } };
    expect(shiftedOnto(period, [{ ts: 400, score: 5 }, { ts: 500, score: 6 }])).toEqual({ label: 'November', rows: [{ ts: 400, score: 5, t: 1000 }, { ts: 500, score: 6, t: 1100 }] });
    expect(shiftedOnto(period, [{ ts: 400 }])).toBeNull();
    expect(shiftedOnto(period)).toBeNull();
  });
});

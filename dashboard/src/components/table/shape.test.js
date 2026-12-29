import { describe, expect, it } from 'vitest';
import { arranged, choicesOf, filtered, grouped, kindOf, numberTest, readFilters, sorted, totalOf, writeFilters } from './shape.js';

const col = (key, more = {}) => ({ key, label: key, ...more });
const RUNS = [
  { title: 'Città più veloce', cost: 12, state: 'done', at: new Date(2026, 11, 3, 23, 50) },
  { title: 'Login: 3 errors', cost: 4.5, state: 'failed', at: new Date(2026, 11, 4, 0, 10) },
  { title: 'Run 10', cost: null, state: 'done', at: null },
  { title: 'Run 9', cost: 0, state: '', at: new Date(2026, 11, 9) },
];
const titles = (rows) => rows.map((r) => r.title);

describe('filters', () => {
  const by = (key, kind, value) => titles(filtered(RUNS, [col(key)], { [key]: value }, { [key]: kind }));

  it('find words in any order, without minding accents and capitals', () => {
    expect(by('title', 'text', 'errors LOGIN')).toEqual(['Login: 3 errors']);
    expect(by('title', 'text', 'citta')).toEqual(['Città più veloce']);
  });

  it('take a number, a limit or a range, and an empty cell is never zero', () => {
    expect(by('cost', 'number', '<5')).toEqual(['Login: 3 errors', 'Run 9']);
    expect(by('cost', 'number', '4-12')).toEqual(['Città più veloce', 'Login: 3 errors']);
    expect(by('cost', 'number', '4,5')).toEqual(['Login: 3 errors']);
    expect(numberTest('-5--2')(-3)).toBe(true);
  });

  it('hide nothing while the number is half written', () => expect(by('cost', 'number', '>')).toHaveLength(4));

  it('take the last day whole, in the time of who looks', () => {
    expect(by('at', 'date', '2026-12-03..2026-12-03')).toEqual(['Città più veloce']);
    expect(by('at', 'date', '2026-12-04..')).toEqual(['Login: 3 errors', 'Run 9']);
  });

  it('hold together', () => {
    const rows = filtered(RUNS, [col('state'), col('cost')], { state: 'done', cost: '>1' }, { state: 'choice', cost: 'number' });
    expect(titles(rows)).toEqual(['Città più veloce']);
  });

  it('are kept in the address by what does not change with the language', () => {
    const state = col('state', { value: (r) => ({ done: 'Fatta', failed: 'Fallita' })[r.state], raw: (r) => r.state });
    expect(choicesOf(state, RUNS)).toEqual([{ id: 'failed', label: 'Fallita', n: 1 }, { id: 'done', label: 'Fatta', n: 2 }]);
    expect(filtered(RUNS, [state], { state: 'done|failed' }, { state: 'choice' })).toHaveLength(3);
  });

  it('come back from an address as they were written', () => {
    const wanted = { title: 'a:b~c%20', cost: '>10', none: '' };
    expect(readFilters(writeFilters(wanted))).toEqual({ title: 'a:b~c%20', cost: '>10' });
    expect(readFilters('rubbish~~:x~y:')).toEqual({});
  });

  it('are of the kind the rows suggest', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ n: i, s: ['a', 'b'][i % 2], t: `row ${i}`, d: new Date(i), o: {}, same: 'x' }));
    expect(['n', 's', 't', 'd', 'o', 'nothing', 'same'].map((k) => kindOf(col(k), many))).toEqual(['number', 'choice', 'text', 'date', false, false, 'text']);
    expect(kindOf(col('n', { filter: false }), many)).toBe(false);
  });
});

it('puts numbers inside words in their order, and what is missing last both ways', () => {
  const order = (key, dir) => titles(sorted(RUNS, [col(key)], { key, dir }));
  expect(order('title', 'asc').slice(2)).toEqual(['Run 9', 'Run 10']);
  expect(order('cost', 'asc').at(-1)).toBe('Run 10');
  expect(order('cost', 'desc').at(-1)).toBe('Run 10');
  expect(sorted(RUNS, [col('title')], { key: 'gone', dir: 'asc' })).toBe(RUNS);
});

it('adds up only what is a number', () => {
  expect(totalOf(col('cost', { total: 'sum' }), RUNS)).toBe(16.5);
  expect(totalOf(col('cost', { total: 'mean' }), RUNS)).toBe(5.5);
  expect(totalOf(col('cost', { total: (rows) => rows.length }), RUNS)).toBe(4);
  expect(totalOf(col('cost', { total: 'sum' }), [{ cost: null }])).toBeNull();
});

it('makes groups, with the rows without a value together at the end', () => {
  expect(grouped(RUNS, col('state')).map((g) => [g.label, g.rows.length])).toEqual([['done', 2], ['failed', 1], ['', 1]]);
});

it('follows how a person arranged the columns, and does not lose one that arrives later', () => {
  const all = [col('a'), col('b'), col('c'), col('new'), col('main', { fixed: true })];
  const keys = (mine) => arranged(all, mine).map((c) => c.key);
  expect(keys({})).toEqual(['a', 'b', 'c', 'new', 'main']);
  expect(keys({ order: ['c', 'a', 'b'], hidden: ['b', 'main'], pinned: ['a'] })).toEqual(['a', 'c', 'new', 'main']);
});

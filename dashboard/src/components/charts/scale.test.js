import { describe, expect, it } from 'vitest';
import { movedBy, namedPoints, nearest, placeOfMoment, placesOf, stretchesOf, ticksOf } from './scale.js';

describe('the scale of a chart', () => {
  it.each([
    [100, 4, true, [0, 25, 50, 75, 100]],
    [87, 4, false, [0, 25, 50, 75, 100]],
    [3, 4, true, [0, 1, 2, 3]],
    [1, 4, true, [0, 1]],
    [0.3, 4, false, [0, 0.1, 0.2, 0.3]],
    [48_000, 4, true, [0, 20_000, 40_000, 60_000]],
    [0, 4, true, [0, 1]],
  ])('covers %s with round numbers', (most, parts, whole, ticks) => {
    expect(ticksOf(most, parts, whole)).toEqual(ticks);
  });

  it('puts two measurements a month apart a month apart, and points without a moment one after the other', () => {
    expect(placesOf([{ t: 10 }, { t: 20 }, { ts: 90 }], { from: 0, to: 100 })).toEqual([0.1, 0.2, 0.9]);
    expect(placesOf([{ t: -5 }, { t: 400 }], { from: 0, to: 100 })).toEqual([0, 1]);
    expect(placesOf([{ id: 1 }, { id: 2 }, { id: 3 }], { from: 0, to: 100 })).toEqual([0, 0.5, 1]);
    expect(placesOf([{ id: 1 }])).toEqual([0.5]);
  });

  it('finds the point under the pointer', () => {
    expect([0, 0.2, 0.31, 0.95].map((x) => nearest([0, 0.3, 1], x))).toEqual([0, 1, 1, 2]);
  });

  it('says where a release stands, and nowhere when it is outside what is shown', () => {
    const rows = [{ t: 10 }, { t: 20 }, { t: 30 }];
    expect(placeOfMoment(50, rows, [], { from: 0, to: 100 })).toBe(0.5);
    expect(placeOfMoment(150, rows, [], { from: 0, to: 100 })).toBeNull();
    expect(placeOfMoment(25, rows, [0, 0.5, 1])).toBe(0.75);
    expect(placeOfMoment(35, rows, [0, 0.5, 1])).toBeNull();
  });

  it('cuts a line where a day was not measured', () => {
    expect(stretchesOf([1, 2, null, 0, null, null, 5, 6])).toEqual([[0, 1], [3], [6, 7]]);
    expect(stretchesOf([null])).toEqual([]);
  });

  it('names the ends and a few points between, never two on top of each other', () => {
    expect(namedPoints(Array.from({ length: 41 }, (_, i) => i / 40))).toEqual([0, 10, 20, 30, 40]);
    expect(namedPoints([0, 0.02, 0.05, 1])).toEqual([0, 3]);
    expect(namedPoints([0.5])).toEqual([0]);
    expect(namedPoints([])).toEqual([]);
  });

  it('compares with before: points for what is out of a hundred, a share for the rest, and nothing with nothing', () => {
    expect(movedBy(50, 40, true)).toEqual({ by: 10, way: 'up' });
    expect(movedBy(30, 40)).toEqual({ by: -25, way: 'down' });
    expect(movedBy(5, 0)).toEqual({ by: null, way: 'up' });
    expect(movedBy(0, 0)).toEqual({ by: 0, way: 'same' });
    expect(movedBy(5, null)).toBeNull();
  });
});

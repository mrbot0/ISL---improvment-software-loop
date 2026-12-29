/** The arithmetic of the charts, apart from the drawing: where a figure goes, and which round numbers stand beside it. */

/** A figure, or null when there is none: a day nobody measured is a hole in the line, not a zero. */
export const known = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Round numbers from zero that cover `most`: 0, 20, 40, 60. Things that are counted get no halves. */
export function ticksOf(most, parts = 4, whole = false) {
  if (!(most > 0)) return [0, 1];
  const raw = most / parts;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * power).find((s) => s >= raw * (1 - 1e-9) && (!whole || Number.isInteger(s))) ?? Math.ceil(raw);
  const n = Math.ceil(most / step - 1e-9);
  return Array.from({ length: n + 1 }, (_, i) => Number((i * step).toPrecision(12)));
}

/** The moment of a point: the server calls it `t` or `ts`. */
export const momentOf = (d) => d?.t ?? d?.ts ?? null;

/**
 * Where each point stands from left to right, from 0 to 1. `span` is a stretch of time, and then two measurements taken
 * a month apart are a month apart; without it the points are one after the other.
 */
export function placesOf(rows, span = null) {
  if (span && span.to > span.from && rows.every((d) => momentOf(d) != null)) return rows.map((d) => Math.min(1, Math.max(0, (momentOf(d) - span.from) / (span.to - span.from))));
  return rows.map((_, i) => (rows.length < 2 ? 0.5 : i / (rows.length - 1)));
}

/** The point nearest to a place. */
export function nearest(places, at) {
  let best = 0;
  for (let i = 1; i < places.length; i++) if (Math.abs(places[i] - at) < Math.abs(places[best] - at)) best = i;
  return best;
}

/** Where something that happened stands among the points: on the scale of time, or halfway between the one before and the one after. */
export function placeOfMoment(t, rows, places, span = null) {
  if (span && span.to > span.from) return t < span.from || t > span.to ? null : (t - span.from) / (span.to - span.from);
  const next = rows.findIndex((d) => momentOf(d) != null && momentOf(d) >= t);
  if (next < 0) return null; // after the last point: nothing measured yet can show it
  return next === 0 ? places[0] : (places[next - 1] + places[next]) / 2;
}

/** The figures of a line, cut where one is missing. */
export function stretchesOf(values) {
  const out = [];
  let now = null;
  values.forEach((v, i) => {
    if (v == null) { now = null; return; }
    if (!now) out.push(now = []);
    now.push(i);
  });
  return out;
}

/** Which points get their name written below: the first, the last and a few between, far enough from each other. */
export function namedPoints(places, most = 5, apart = 0.16) {
  const n = places.length;
  if (n < 2) return n ? [0] : [];
  const out = [0];
  for (let k = 1; k < most - 1; k++) {
    const i = nearest(places, k / (most - 1));
    if (places[i] - places[out.at(-1)] >= apart && places[n - 1] - places[i] >= apart) out.push(i);
  }
  return places[n - 1] - places[out.at(-1)] > 0 ? [...out, n - 1] : out;
}

/** How a figure moved, against the one before. `points` for what is already out of a hundred: 40 to 50 is ten points, not 25%. */
export function movedBy(now, before, points = false) {
  const [a, b] = [known(now), known(before)];
  if (a === null || b === null) return null;
  const by = points ? Math.round((a - b) * 10) / 10 : b === 0 ? (a === 0 ? 0 : null) : Math.round(((a - b) / Math.abs(b)) * 100);
  return { by, way: a > b ? 'up' : a < b ? 'down' : 'same' };
}

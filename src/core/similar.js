/**
 * Do two sentences speak of the same thing? Compared by the words that carry meaning, reduced to their root, so
 * "retries failed uploads" and "retry an upload that failed" are the same. No model is asked: this runs each time
 * something is written down.
 */
const EMPTY = new Set(('the and for with that this from into when where which than then have has had was were are been being not but its it is an of to in on at by as or if so no ' +
  'can could should would must may might will does did done do one two any all each more most only also just very there their them they you your our out over under about after before ' +
  'add added adding use used using make made making new code file files function functions').split(' '));

const root = (w) => {
  const s = w.length > 5 ? w.replace(/(?:ations?|ings?|ies|ied|es|ed|s|e|y)$/, '') : w.replace(/s$/, '');
  return s.length > 2 ? s.replace(/([^aeiou])\1$/, '$1') : w;
};

export function wordsOf(text) {
  const out = new Set();
  for (const raw of String(text || '').replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (raw.length > 2 && !EMPTY.has(raw)) out.add(root(raw));
  }
  return out;
}

const shared = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };

/** 0-1: how much two sets of words have in common, out of all they say. */
export const likeness = (a, b) => (a.size && b.size ? shared(a, b) / (a.size + b.size - shared(a, b)) : 0);

/** 0-1: how much of the shorter one the other says too. */
export const covered = (a, b) => (a.size && b.size ? shared(a, b) / Math.min(a.size, b.size) : 0);

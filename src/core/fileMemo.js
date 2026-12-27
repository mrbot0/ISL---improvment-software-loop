import fs from 'node:fs';

/**
 * WHAT WAS WORKED OUT FROM A FILE, KEPT UNTIL THE FILE CHANGES.
 *
 * The catalogue, the health of the code and the search each read the whole project again to find that two
 * files had changed. Asking the disk for the size and the date of a file is much cheaper than reading it.
 *
 * `compute(text, rel, abs)` must depend on nothing else than the file.
 */
export function fileMemo(compute, { max = 30_000 } = {}) {
  const kept = new Map(); // absolute path → { stamp, value }
  let misses = 0;

  /** The value for a file. Throws when the file cannot be read. */
  function of(abs, rel = abs, stat = fs.statSync(abs)) {
    const stamp = `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
    const known = kept.get(abs);
    if (known?.stamp === stamp) return known.value;
    misses++;
    const value = compute(fs.readFileSync(abs, 'utf8'), rel, abs);
    if (kept.size >= max) kept.clear();
    kept.set(abs, { stamp, value });
    return value;
  }

  return {
    of,
    /** How many files had to be read so far: what a caller looks at to let the server breathe. */
    reads: () => misses,
    size: () => kept.size,
  };
}

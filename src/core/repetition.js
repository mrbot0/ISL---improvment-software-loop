/**
 * A MODEL THAT REPEATS ITSELF.
 *
 * It never stops on its own, and it looks busy: words keep coming, so nothing that watches for silence notices. The end
 * of what it wrote is the same piece over and over, and that can be seen without understanding any of it.
 */
const LONGEST_PIECE = 400;
const ENOUGH = 3000; //  characters that say nothing new
const TIMES = 12; //     and the piece came back at least this often

/** @returns {string|null} the piece that keeps coming back at the end of `text` */
export function repeated(text) {
  const end = text.length;
  if (end < ENOUGH + LONGEST_PIECE) return null;
  for (let p = 1; p <= LONGEST_PIECE; p++) {
    const long = Math.max(ENOUGH, p * TIMES);
    if (end < long + p) break;
    let i = end - 1;
    while (i >= end - long && text.charCodeAt(i) === text.charCodeAt(i - p)) i--;
    if (i < end - long) return text.slice(end - p);
  }
  return null;
}

/** Says, every so often, whether what is being written has started to go round in circles. */
export function watchRepetition(every = 800) {
  let next = ENOUGH;
  return (text) => {
    if (text.length < next) return null;
    next = text.length + every;
    return repeated(text);
  };
}

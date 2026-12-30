/** Words as they are compared: `Perche` finds `Perché`, whatever the letters are written with. */
export const plain = (s) => String(s ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** The name of a copy: `Payments`, then `Payments 2`, then `Payments 3`. `taken` are the names already in use, and `most` how long one can be. */
export function nameOfACopy(name, taken, most = 60) {
  const has = new Set([...taken].map(plain));
  const root = name.replace(/ \d+$/, '');
  for (let n = 2; ; n++) {
    const next = `${root.slice(0, most - String(n).length - 1).trimEnd()} ${n}`;
    if (!has.has(plain(next))) return next;
  }
}

/*
 * Which sentence of the server a text is, with the names and the numbers in it, and how it is said in another language.
 * Nothing of a page is needed here: the server uses it too, for what it sends out.
 */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function compile(dict) {
  const exact = new Map(Object.entries(dict).filter(([k]) => !/\{\d\}/.test(k)));
  const patterns = Object.entries(dict)
    .filter(([k]) => /\{\d\}/.test(k))
    // The one with most words of its own first: "{0}. The cause…" also matches a longer sentence.
    .sort(([a], [b]) => b.replace(/\{\d\}/g, '').length - a.replace(/\{\d\}/g, '').length)
    .map(([k, v]) => ({ re: new RegExp(`^${k.split(/\{\d\}/).map(escape).join('([\\s\\S]*?)')}$`), out: v }));
  return { exact, patterns };
}

export function translate({ exact, patterns }, text, depth) {
  const known = exact.get(text);
  if (known !== undefined) return known;
  for (const { re, out } of patterns) {
    const found = re.exec(text);
    if (found) return out.replace(/\{(\d)\}/g, (_, i) => (depth > 0 ? translate({ exact, patterns }, found[Number(i) + 1], depth - 1) : found[Number(i) + 1]));
  }
  // "Quality: the sentence": the name of who says it, then what is said.
  const by = /^([A-Z]\w+): ([\s\S]+)$/.exec(text);
  return by && depth > 0 ? `${by[1]}: ${translate({ exact, patterns }, by[2], depth - 1)}` : text;
}

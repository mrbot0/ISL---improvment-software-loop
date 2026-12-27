/** What is directly inside a folder: files, and folders with all they contain. A folder that holds only another one is skipped. */
export function entriesAt(files, dir = '') {
  const at = dir ? `${dir}/` : '';
  const found = new Map();
  for (const f of files) {
    if (!f.file.startsWith(at)) continue;
    const [first, ...rest] = f.file.slice(at.length).split('/');
    const path = at + first;
    if (!found.has(path)) found.set(path, { path, folder: rest.length > 0, lines: 0, files: [] });
    const e = found.get(path);
    e.lines += f.lines;
    e.files.push(f);
  }
  return [...found.values()].map((e) => {
    let { path } = e;
    while (e.folder) {
      const next = new Set(e.files.map((f) => f.file.slice(path.length + 1).split('/')[0]));
      if (next.size !== 1 || e.files.some((f) => f.file === `${path}/${[...next][0]}`)) break;
      path = `${path}/${[...next][0]}`;
    }
    return { ...e, path, name: path.slice(at.length) };
  }).sort((a, b) => b.lines - a.lines);
}

/** Only the largest have a box; the rest is one box together. */
export function largest(entries, most = 40) {
  if (entries.length <= most) return { shown: entries, rest: null };
  const rest = entries.slice(most - 1);
  return { shown: entries.slice(0, most - 1), rest: { path: null, lines: rest.reduce((n, e) => n + e.lines, 0), files: rest.flatMap((e) => e.files), entries: rest.length } };
}

/**
 * Boxes as large as their weight, and as square as they can be, inside `width` × `height`.
 * (Bruls, Huizing and van Wijk, "Squarified treemaps".) `items` come from the heaviest to the lightest.
 */
export function squarify(items, width, height) {
  const heavy = items.filter((i) => i.weight > 0);
  const total = heavy.reduce((n, i) => n + i.weight, 0);
  const out = [];
  let x = 0, y = 0, w = width, h = height, left = total, i = 0;
  while (i < heavy.length) {
    const side = Math.min(w, h);
    const scale = (w * h) / left; // area for each unit of weight
    const worst = (sum, big, small) => Math.max((side * side * big) / (sum * sum), (sum * sum) / (side * side * small));
    let sum = 0, n = 0;
    const first = heavy[i].weight * scale;
    let ratio = Infinity;
    while (i + n < heavy.length) {
      const area = heavy[i + n].weight * scale;
      const next = worst(sum + area, first, area);
      if (next > ratio) break;
      ratio = next; sum += area; n++;
    }
    const thick = sum / side;
    let along = 0;
    for (const item of heavy.slice(i, i + n)) {
      const long = (item.weight * scale) / thick;
      out.push(w >= h ? { ...item, x, y: y + along, w: thick, h: long } : { ...item, x: x + along, y, w: long, h: thick });
      along += long;
      left -= item.weight;
    }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    i += n;
  }
  return out;
}

const mean = (files, value) => {
  const known = files.map((f) => [value(f), f.lines]).filter(([v]) => v != null);
  const lines = known.reduce((n, [, l]) => n + l, 0);
  return lines ? known.reduce((n, [v, l]) => n + v * l, 0) / lines : null;
};

/** What the colour says: a number for a group of files, or null when nobody knows. */
export const LENSES = {
  risk: { value: (files) => mean(files, (f) => f.risk), full: 100 },
  covered: { value: (files) => mean(files, (f) => f.covered), full: 100 },
  tested: { value: (files) => mean(files, (f) => (f.tested ? 100 : 0)), full: 100 },
  changes: { value: (files) => files.reduce((n, f) => n + f.changes, 0), full: null },
};

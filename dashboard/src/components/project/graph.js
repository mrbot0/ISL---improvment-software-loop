/** Everything reached from `start` by following the arrows (`next`: id → ids), itself left out. */
export function reach(start, next) {
  const seen = new Set([start]);
  const queue = [start];
  for (const id of queue) for (const n of next(id)) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  seen.delete(start);
  return seen;
}

/**
 * Rows for a drawing in which the arrows go down: who calls is above who is called. Parts that call each other in
 * a circle share a row, since no order between them is the right one.
 */
export function rowsOf(nodes, edges) {
  const calls = new Map(nodes.map((n) => [n.id, []]));
  const calledBy = new Map(nodes.map((n) => [n.id, []]));
  for (const e of edges) if (calls.has(e.from) && calls.has(e.to)) { calls.get(e.from).push(e.to); calledBy.get(e.to).push(e.from); }

  const below = new Map(nodes.map((n) => [n.id, reach(n.id, (id) => calls.get(id))]));
  const circle = (a, b) => a === b || (below.get(a).has(b) && below.get(b).has(a));
  const depth = new Map();
  const depthOf = (id) => {
    if (depth.has(id)) return depth.get(id);
    const group = nodes.map((n) => n.id).filter((x) => circle(id, x));
    group.forEach((x) => depth.set(x, 0));
    const above = group.flatMap((x) => calledBy.get(x)).filter((x) => !group.includes(x));
    const d = above.length ? 1 + Math.max(...above.map(depthOf)) : 0;
    group.forEach((x) => depth.set(x, d));
    return d;
  };
  const rows = [];
  for (const n of nodes) (rows[depthOf(n.id)] ??= []).push(n.id);

  // Each one near those that call it, so that fewer lines cross.
  const place = new Map();
  return rows.map((row) => {
    const middle = (id) => { const at = calledBy.get(id).map((x) => place.get(x)).filter((x) => x !== undefined); return at.length ? at.reduce((a, b) => a + b, 0) / at.length : 0.5; };
    const sorted = [...row].sort((a, b) => middle(a) - middle(b) || a.localeCompare(b));
    sorted.forEach((id, i) => place.set(id, (i + 0.5) / sorted.length));
    return sorted;
  });
}

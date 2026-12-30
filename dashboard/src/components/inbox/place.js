/**
 * Where one thing that waits is, as precisely as there is an address for it. The server says the tab, and its id has the
 * rest: `review:4` is change 4 of the review queue.
 */
const PLACES = { review: (id) => `review?change=${id}`, run: (id) => `iterations/${id}`, manager: (name) => `managers?manager=${encodeURIComponent(name)}` };
export function placeOf(item) {
  const at = item.id.indexOf(':');
  return (at > 0 && PLACES[item.id.slice(0, at)]?.(item.id.slice(at + 1))) || item.to;
}

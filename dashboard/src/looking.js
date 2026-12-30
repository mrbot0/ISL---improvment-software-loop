import { useEffect, useId, useSyncExternalStore } from 'react';

/**
 * WHO ELSE HAS THE SAME THING OPEN.
 *
 * Whatever is open says so with `useLooking('run:206')`, and gets the names of the others. A panel over a page counts for
 * as long as it is there: then it is the page again.
 */
const NOBODY = Object.freeze([]);
const open = []; // [{ token, about }], the last one is on top
let others = { about: null, people: NOBODY };
const readers = new Set();
let line = null; // the live connection
let told = null; // what was last said on it
function say() {
  const about = open.at(-1)?.about ?? null;
  if (line?.readyState !== 1 || about === told) return;
  line.send(JSON.stringify({ looking: about }));
  told = about;
}
/** Called each time the live connection opens: after a break the server has forgotten what is open here. */
export function talkOver(socket) { line = socket; told = null; say(); }

/** What the server said: `{ about, people }`, or nothing when the connection is not there. */
export function othersAre(said) {
  others = { about: said?.about ?? null, people: said?.people?.length ? said.people : NOBODY };
  readers.forEach((f) => f());
}
const follow = (f) => { readers.add(f); return () => readers.delete(f); };

export function useLooking(about) {
  const token = useId();
  useEffect(() => {
    if (!about) return undefined;
    open.push({ token, about });
    say();
    return () => { open.splice(open.findIndex((o) => o.token === token), 1); say(); };
  }, [about, token]);
  return useSyncExternalStore(follow, () => (about && others.about === about ? others.people : NOBODY));
}

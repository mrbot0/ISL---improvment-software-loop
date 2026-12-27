/**
 * Some requests weigh enough to want the password again when it was typed a while ago. Whoever calls the server does not
 * need to know which: `api.js` waits here for the answer and repeats the request.
 */
let ask = null;
let waiting = null;

/** @param {() => Promise<boolean>} fn  shows the box; true once the server accepted the password */
export function onPasswordAgain(fn) {
  ask = fn;
  return () => { if (ask === fn) ask = null; };
}

/** Two requests at once ask once. */
export function passwordAgain() {
  if (!ask) return Promise.resolve(false);
  waiting ??= Promise.resolve(ask()).finally(() => { waiting = null; });
  return waiting;
}

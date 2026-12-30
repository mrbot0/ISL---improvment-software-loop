import { addressOf, shownTeam } from './team.js';
import { leaving } from './unsaved.js';

/**
 * Looking at ISL as a role sees it (`src/platform/lookAs.js` on the server). It is of this tab only, and the server is told
 * with every request: what the page shows is what that role would get, and not this person's page with things hidden.
 */
const KEY = 'isl.as';
const BACK = 'isl.as.from';
let as = null;
try { as = sessionStorage.getItem(KEY); } catch { /* then it is not possible, and nothing else changes */ }

export const lookingAs = () => as;
export const saysAsWho = () => (as ? { 'x-isl-as': as } : {});

/** What is on the page belongs to who one was before: it starts over. */
function startOver(id) {
  as = id;
  let to = '#/';
  try {
    if (id) { sessionStorage.setItem(KEY, id); sessionStorage.setItem(BACK, location.hash); } else { to = sessionStorage.getItem(BACK) || to; sessionStorage.removeItem(KEY); sessionStorage.removeItem(BACK); }
  } catch { return; }
  history.replaceState(null, '', addressOf(shownTeam(), to));
  location.reload();
}
export const lookAs = (role) => leaving(() => startOver(role));
export const stopLooking = () => { if (as) startOver(null); };

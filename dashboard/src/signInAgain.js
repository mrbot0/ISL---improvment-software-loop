import { question } from './question.js';
import { letGo } from './unsaved.js';

/**
 * The session ended while the page was open. The page used to give way to the one to sign in, with all that was being
 * written in it. Now it stays where it is, covered, until the same person is back; then `api.js` asks again what was refused.
 */
const box = question();
/** @param {(how: {soon?: boolean}) => Promise<boolean>} fn  shows the box; true once they are in again */
export const onSignInAgain = box.on;
/** `soon`: it has not ended yet, and they want to go on without being stopped. */
export const signInAgain = (how = {}) => box.ask(how);

/**
 * Is it still the person whose page this is? Whoever signs in from another tab is in here too, and nothing of what is on this
 * page is theirs: it starts over, as theirs.
 */
export function stillThem(was, now) {
  if (was == null || was === now) return true;
  letGo();
  location.reload();
  return false;
}

import { t as tr } from './i18n.js';

/**
 * WHAT CAN BE DONE ABOUT A FAILURE, AND THE NUMBER TO SAY IT WITH.
 *
 * The server says why. What is missing in most of its reasons is what to do now, and it depends less on the request than on the kind
 * of failure. When it was not the fault of who asked, the answer has a number: it is in the log of ISL, beside what happened.
 */

/** @param {{status?: number, unreachable?: boolean, code?: string}} e */
export function remedyOf(e) {
  if (e.unreachable) return tr('Check that ISL is running and that this computer is on the network, then try again.');
  switch (e.status) {
    case 403: return tr('Ask whoever manages this project, or an administrator.');
    case 404: return tr('It may have been removed in the meantime: go back to the list and look again.');
    case 413: return tr('Send something smaller, or a piece at a time.');
    case 429: return tr('Wait a moment before you try again.');
    case 500: return tr('It is not something you did. If it happens again, give this code to whoever looks after ISL.');
    case 502: case 504: return tr('Something ISL depends on did not answer: a model, a repository, another service.');
    default: return null; // the reason says it already
  }
}

/** What a page usually passes on is the sentence, and not the error it was in: here it is found again. */
const last = new Map();
const MOST = 30;
export function keep(error) {
  last.delete(error.message);
  last.set(error.message, error);
  if (last.size > MOST) last.delete(last.keys().next().value);
  return error;
}
export const failureOf = (x) => (x && typeof x === 'object' ? x : last.get(x)) ?? null;
/** The code is of use only where the log has something beside it. */
export const codeOf = (e) => (e?.status >= 500 && e.code) || null;
/** One that is written already under the field it is about has nothing to add in a corner. */
export const saidThere = (message) => { const e = last.get(message); return !!e?.there && Date.now() - e.there < 1500; };

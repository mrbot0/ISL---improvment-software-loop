import { question } from './question.js';

/**
 * Somebody else has changed the same thing while this person was writing, and the server did not let the second one undo the
 * first without a word. `api.js` waits here: true when they want theirs saved all the same.
 */
const box = question();
export const onMeanwhile = box.on;
export const saveAllTheSame = box.ask;

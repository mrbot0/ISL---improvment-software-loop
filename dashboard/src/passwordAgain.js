import { question } from './question.js';

/**
 * Some requests weigh enough to want the password again when it was typed a while ago. Whoever calls the server does not
 * need to know which: `api.js` waits here for the answer and repeats the request.
 */
const box = question();
/** @param {() => Promise<boolean>} fn  shows the box; true once the server accepted the password */
export const onPasswordAgain = box.on;
export const passwordAgain = box.ask;

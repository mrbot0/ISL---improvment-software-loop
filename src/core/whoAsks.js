import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * WHO IS BEHIND WHAT IS BEING DONE NOW.
 *
 * A request comes from a person, and all that it sets off is on their account: the answer of the assistant, a run they
 * started. What ISL does by itself, the loop above all, is on nobody's. Without this a limit for one person would have
 * nothing to count.
 */
const asks = new AsyncLocalStorage();

export const asPerson = (userId, work) => asks.run(userId || null, work);
/** For what goes on by itself after the request that switched it on. */
export const asNobody = (work) => asks.run(null, work);
/** The id of the person, or null. */
export const whoAsks = () => asks.getStore() ?? null;

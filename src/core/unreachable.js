/**
 * WHEN SOMEBODY ELSE DOES NOT ANSWER. Node says it as a `TypeError: fetch failed`, with why in what caused it: that is neither a
 * mistake in the code of ISL, nor words for who reads them on a page.
 */
export const nobodyThere = (e) => !e?.status && e instanceof TypeError && !!e.cause;
/** Why, for the log. */
export const causeOf = (e) => e.cause?.code || e.cause?.message || e.message;
/** For a page, beside the name of who was asked. */
export const whyNoAnswer = (e) => (nobodyThere(e) || e?.name === 'TimeoutError' ? 'it does not answer' : e.message);

/**
 * A refusal that is about one thing of what was sent. `field` is what the request calls it: the page writes the reason
 * under the field that holds it, and not in a corner where one has to guess which it was.
 */
export const ofField = (field, error) => Object.assign(error, { field });

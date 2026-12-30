/**
 * Where the words of the languages that come with ISL are. As it is written here, each language is one file; what is served has
 * another of these in its place, with a piece for each part of the interface (`wordsInPieces.js`).
 * `common` is what is needed from the start; `server`, if it is apart, what the server says.
 */
export const WORDS = { it: { common: () => import('./italian.js') } };

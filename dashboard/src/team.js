/**
 * Which project this page is showing, when it is one with a team of its own (`src/platform/teams.js` on the server).
 *
 * It is written in the address, before the `#`: a link opened in another tab, a page loaded again and an address sent
 * to somebody all stay on the same project. Without it the page shows the project the main server has open.
 */
export const shownTeam = () => new URLSearchParams(location.search).get('project');

/** @param {string|null} id a project with a team of its own, or null for the one that is open */
export const addressOf = (id, hash = location.hash) => `/${id ? `?project=${encodeURIComponent(id)}` : ''}${hash}`;

/** Another project is another set of runs, notices and drafts: the page starts over. */
export const showTeam = (id, hash) => location.assign(addressOf(id, hash));

/** All the Italian, in a file of its own: who reads the dashboard in English never downloads it. */
import pages from './i18n.it.js';
import errors from './i18n/it/serverErrors.js';
import reasons from './i18n/it/serverReasons.js';
import server from './i18n/it/server.js';

export default {
  pages: { ...pages, 'resource.failed': 'Impossibile caricare', 'resource.retry': 'riprova', 'lang.name': 'Italiano' },
  server: { ...server, ...reasons, ...errors },
};

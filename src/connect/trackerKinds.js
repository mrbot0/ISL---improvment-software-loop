import azure from './trackerAzure.js';
import { bitbucket, bitbucketServer } from './trackerBitbucket.js';
import { datadog, sentry } from './trackerErrors.js';
import { confluence, notion, sharepoint } from './pageServices.js';
import { serviceNow } from './serviceNow.js';
import github from './trackerGithub.js';
import gitlab from './trackerGitlab.js';
import { basic, clean, enc, list, speaker } from './trackerTalk.js';

/**
 * How each service where work is born is spoken to. Nothing here decides what to do with what they say (`trackers.js`
 * does). A kind has what its service has:
 *
 *   open, finish     the entries that are open, and how one is answered and closed
 *   requests, git    the pull request of the agents, what is said about it, and where their branch is sent:
 *                    `state` how it is, `others` the ones that go to the same branch, `files` what one touches, `merge` it
 *   make             a repository that is not there yet, private
 *   count, fresh     how many errors there were between two moments, and those nobody had seen before (`errors: true`)
 *   ask, send, move  the change request of a release (`changes: true`): `deploy/changeRequests.js` decides
 *   pages            what the company writes there about its software: `companyPages.js` keeps a copy
 *   check            how to tell that a connection works, where there are no entries to ask for
 *   waits            whoever writes an entry decides what it says and that it is taken: a person reads it first
 */
export { MARK } from './trackerTalk.js';

// In the cloud a token belongs to an address; on a server of one's own it stands alone.
const jira = speaker({ api: (site) => site, headers: (t) => ({ authorization: t.user ? basic(t.user, t.token) : `Bearer ${t.token}` }) });

/* --------------------------------- the kinds --------------------------------- */

export const KINDS = Object.freeze({
  github, gitlab,
  jira: {
    name: 'Jira',
    site: '',
    place: (s) => /^[A-Z][A-Z0-9_]{1,30}$/i.test(s),
    wrongPlace: 'Write the key of the project, as in SHOP.',
    waits: true,
    open: async (t) => {
      const asked = `jql=${enc(`project = "${t.place}" AND labels = "${t.label}" AND statusCategory != Done ORDER BY created DESC`)}&fields=summary,description,reporter&maxResults=50`;
      const got = await jira(t, 'GET', `/rest/api/2/search/jql?${asked}`).catch((err) => { if (err.http !== 404) throw err; return jira(t, 'GET', `/rest/api/2/search?${asked}`); });
      return list(got?.issues).map((i) => ({ key: i.key, ref: i.key, url: `${t.site}/browse/${i.key}`, title: i.fields?.summary, text: typeof i.fields?.description === 'string' ? i.fields.description : '', by: i.fields?.reporter?.displayName }));
    },
    finish: async (t, key, text) => {
      const ways = list((await jira(t, 'GET', `/rest/api/2/issue/${enc(key)}/transitions`))?.transitions);
      const way = ways.find((w) => w.to?.statusCategory?.key === 'done');
      if (!way) throw new Error('from where it is now this entry cannot be closed: move it by hand');
      // Closed first: one that cannot be closed would get the same comment again at every look.
      await jira(t, 'POST', `/rest/api/2/issue/${enc(key)}/transitions`, { transition: { id: way.id } });
      await jira(t, 'POST', `/rest/api/2/issue/${enc(key)}/comment`, { body: clean(text) });
    },
  },
  azure, bitbucket, bitbucketServer, sentry, datadog, serviceNow, confluence, notion, sharepoint,
});

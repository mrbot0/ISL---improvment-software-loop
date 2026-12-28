import azure from './trackerAzure.js';
import { bitbucket, bitbucketServer } from './trackerBitbucket.js';
import { datadog, sentry } from './trackerErrors.js';
import { confluence, notion, sharepoint } from './pageServices.js';
import { serviceNow } from './serviceNow.js';
import { basic, byIsl, clean, enc, list, said, segments, speaker, toIsl } from './trackerTalk.js';

/**
 * How each service where work is born is spoken to. Nothing here decides what to do with what they say (`trackers.js`
 * does). A kind has what its service has:
 *
 *   open, finish     the entries that are open, and how one is answered and closed
 *   requests, git    the pull request of the agents, what is said about it, and where their branch is sent
 *   make             a repository that is not there yet, private
 *   count, fresh     how many errors there were between two moments, and those nobody had seen before (`errors: true`)
 *   ask, send, move  the change request of a release (`changes: true`): `deploy/changeRequests.js` decides
 *   pages            what the company writes there about its software: `companyPages.js` keeps a copy
 *   check            how to tell that a connection works, where there are no entries to ask for
 *   waits            whoever writes an entry decides what it says and that it is taken: a person reads it first
 */
export { MARK } from './trackerTalk.js';

const github = speaker({ api: (site) => (site === 'https://github.com' ? 'https://api.github.com' : `${site}/api/v3`), headers: (t) => ({ authorization: `Bearer ${t.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }) });
const gitlab = speaker({ api: (site) => `${site}/api/v4`, headers: (t) => ({ 'private-token': t.token }) });
// In the cloud a token belongs to an address; on a server of one's own it stands alone.
const jira = speaker({ api: (site) => site, headers: (t) => ({ authorization: t.user ? basic(t.user, t.token) : `Bearer ${t.token}` }) });

const OWNER_NAME = 'Write the project as owner/name.';

/* ------------------------- the pull request, on GitHub ------------------------- */

const OF_THE_PROJECT = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

const githubRequests = {
  /** The request that is open from the branch of the agents, if there is one. */
  find: async (t, { head, base }) => {
    const found = list(await github(t, 'GET', `/repos/${t.place}/pulls?state=open&head=${enc(`${t.place.split('/')[0]}:${head}`)}&base=${enc(base)}`))[0];
    return found ? { number: found.number, url: found.html_url } : null;
  },
  open: async (t, { title, body, head, base }) => {
    const made = await github(t, 'POST', `/repos/${t.place}/pulls`, { title: clean(title), body: said(body), head, base });
    return { number: made.number, url: made.html_url };
  },
  say: (t, number, text) => github(t, 'POST', `/repos/${t.place}/issues/${number}/comments`, { body: said(text) }),
  answer: (t, number, comment, text) => github(t, 'POST', `/repos/${t.place}/pulls/${number}/comments/${enc(comment)}/replies`, { body: said(text) }),

  /**
   * What the reviewers ask for. Only from who belongs to the project: on a public one anybody can write, and what is
   * taken becomes work. A comment on a line is a request; in the general discussion one says so, starting with /isl, or
   * asking for changes with the review.
   */
  asks: async (t, number) => {
    const [lines, general, reviews] = await Promise.all([
      github(t, 'GET', `/repos/${t.place}/pulls/${number}/comments?per_page=100&sort=created&direction=desc`),
      github(t, 'GET', `/repos/${t.place}/issues/${number}/comments?per_page=100`),
      github(t, 'GET', `/repos/${t.place}/pulls/${number}/reviews?per_page=100`),
    ]);
    const theirs = (c) => OF_THE_PROJECT.has(c.author_association) && c.body?.trim() && !byIsl(c.body);
    const one = (kind, c, text, more = {}) => ({ key: `${kind}${c.id}`, url: c.html_url, by: c.user?.login, text: text.trim(), ...more });
    return [
      ...list(lines).filter(theirs).reverse().map((c) => one('line-', c, c.body, { path: c.path, line: c.line ?? c.original_line ?? null, code: c.diff_hunk || '', under: c.in_reply_to_id ? `line-${c.in_reply_to_id}` : null })),
      ...list(general).filter((c) => theirs(c) && toIsl(c.body) !== null).map((c) => one('talk-', c, toIsl(c.body))),
      ...list(reviews).filter((c) => theirs(c) && (c.state === 'CHANGES_REQUESTED' || toIsl(c.body) !== null)).map((c) => one('review-', c, toIsl(c.body) ?? c.body)),
    ].filter((a) => a.text);
  },
};

/* -------------------------- the merge request, on GitLab ------------------------ */

const at = (t) => `/projects/${enc(t.place)}`;
const merge = (r) => ({ number: r.iid, url: r.web_url });
const REPORTER = 20; // the least of who belongs to the project; a guest of a public one can be anybody

const gitlabRequests = {
  find: async (t, { head, base }) => {
    const found = list(await gitlab(t, 'GET', `${at(t)}/merge_requests?state=opened&source_branch=${enc(head)}&target_branch=${enc(base)}`)).find((r) => r.source_project_id === r.target_project_id);
    return found ? merge(found) : null;
  },
  open: async (t, { title, body, head, base }) => merge(await gitlab(t, 'POST', `${at(t)}/merge_requests`, { source_branch: head, target_branch: base, title: clean(title), description: said(body) })),
  say: (t, number, text) => gitlab(t, 'POST', `${at(t)}/merge_requests/${number}/notes`, { body: said(text) }),
  answer: (t, number, comment, text) => gitlab(t, 'POST', `${at(t)}/merge_requests/${number}/discussions/${enc(comment.split('.')[0])}/notes`, { body: said(text) }),

  asks: async (t, number) => {
    const talks = list(await gitlab(t, 'GET', `${at(t)}/merge_requests/${number}/discussions?per_page=100`));
    const theirs = (n) => !n.system && n.body?.trim() && !byIsl(n.body);
    if (!talks.some((d) => list(d.notes).some(theirs))) return [];
    const [project, request] = await Promise.all([gitlab(t, 'GET', at(t)), gitlab(t, 'GET', `${at(t)}/merge_requests/${number}`)]);
    const known = project?.visibility === 'private' ? null : new Set(list(await gitlab(t, 'GET', `${at(t)}/members/all?per_page=100`)).filter((m) => m.access_level >= REPORTER).map((m) => m.id));
    return talks.flatMap((d) => {
      const place = d.notes?.[0]?.position;
      const path = place?.new_path ?? place?.old_path;
      return list(d.notes).flatMap((n, i) => {
        const text = theirs(n) ? (path ? n.body : toIsl(n.body)) : null;
        if (!text?.trim()) return [];
        return [{
          key: path ? `line-${d.id}${i ? `.${n.id}` : ''}` : `talk-${n.id}`, url: `${request.web_url}#note_${n.id}`, by: n.author?.username, text: text.trim(), stranger: !!known && !known.has(n.author?.id),
          ...(path ? { path, line: place.new_line ?? null, under: i ? `line-${d.id}` : null } : {}),
        }];
      });
    });
  },
};

/* --------------------------------- the kinds --------------------------------- */

export const KINDS = Object.freeze({
  github: {
    name: 'GitHub',
    site: 'https://github.com',
    place: (s) => segments(s, 2) && s.split('/').length === 2,
    wrongPlace: OWNER_NAME,
    open: async (t) => list(await github(t, 'GET', `/repos/${t.place}/issues?state=open&per_page=50&labels=${enc(t.label)}`))
      .filter((i) => !i.pull_request).map((i) => ({ key: String(i.number), ref: `#${i.number}`, url: i.html_url, title: i.title, text: i.body, by: i.user?.login })),
    finish: async (t, key, text) => {
      await github(t, 'POST', `/repos/${t.place}/issues/${enc(key)}/comments`, { body: said(text) });
      await github(t, 'PATCH', `/repos/${t.place}/issues/${enc(key)}`, { state: 'closed', state_reason: 'completed' });
    },
    requests: githubRequests,
    make: async (t) => {
      const [owner, name] = t.place.split('/');
      const mine = (await github(t, 'GET', '/user'))?.login?.toLowerCase() === owner.toLowerCase();
      await github(t, 'POST', mine ? '/user/repos' : `/orgs/${enc(owner)}/repos`, { name, private: true });
    },
    git: (t) => ({ url: `${t.site}/${t.place}.git`, authorization: basic('x-access-token', t.token) }),
  },
  gitlab: {
    name: 'GitLab',
    site: 'https://gitlab.com',
    place: (s) => segments(s, 2),
    wrongPlace: OWNER_NAME,
    open: async (t) => list(await gitlab(t, 'GET', `/projects/${enc(t.place)}/issues?state=opened&per_page=50&labels=${enc(t.label)}`))
      .map((i) => ({ key: String(i.iid), ref: `#${i.iid}`, url: i.web_url, title: i.title, text: i.description, by: i.author?.username })),
    finish: async (t, key, text) => {
      await gitlab(t, 'POST', `/projects/${enc(t.place)}/issues/${enc(key)}/notes`, { body: said(text) });
      await gitlab(t, 'PUT', `/projects/${enc(t.place)}/issues/${enc(key)}`, { state_event: 'close' });
    },
    requests: gitlabRequests,
    git: (t) => ({ url: `${t.site}/${t.place}.git`, authorization: basic('oauth2', t.token) }),
    make: async (t) => {
      const cut = t.place.lastIndexOf('/');
      const group = await gitlab(t, 'GET', `/namespaces/${enc(t.place.slice(0, cut))}`);
      const name = t.place.slice(cut + 1);
      await gitlab(t, 'POST', '/projects', { name, path: name, namespace_id: group?.id, visibility: 'private' });
    },
  },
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

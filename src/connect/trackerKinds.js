import crypto from 'node:crypto';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { redactText } from '../core/egress.js';
import { request } from '../core/outbound.js';
import { appendEgress } from '../platform/platformDb.js';

/**
 * How GitHub, GitLab and Jira are spoken to: which entries are open, how one is answered and closed, and for GitHub the
 * pull request and what is said about it. Nothing here decides what to do with them (`trackers.js` does).
 *
 * What is written there is seen by whoever sees the project, so it goes through the redactor and into the record of
 * what left. Every text ISL writes carries a mark nobody sees: the token is a person's, so its own words come back
 * signed by them.
 */
export const MARK = '<!-- written by ISL -->';
const enc = encodeURIComponent;
const segments = (s, least) => { const parts = s.split('/'); return parts.length >= least && parts.every((p) => /^[\w.-]+$/.test(p) && !/^\.+$/.test(p)); };

/** One request to the tracker. Its answer as an object, or an error that says what to correct. */
async function talk(t, method, path, body = null) {
  const kind = KINDS[t.kind];
  const text = body && JSON.stringify(body);
  const url = `${kind.api(t.site)}${path}`;
  const record = (err = null) => method !== 'GET' && appendEgress({
    purpose: 'tracker', provider: t.kind, host: new URL(url).host, destination: 'remote', decision: err?.refused ? 'deny' : 'allow', reason: err ? String(err.message).slice(0, 200) : null,
    bytes: err?.refused || !text ? 0 : Buffer.byteLength(text), parts: 1, projectId: ACTIVE_PROJECT_ID, payloadSha: crypto.createHash('sha256').update(text || '').digest('hex'),
  });
  let res;
  try {
    res = await request(method, url, { headers: { accept: 'application/json', 'user-agent': 'isl', ...kind.headers(t), ...(text ? { 'content-type': 'application/json' } : {}) }, body: text });
    if (res.status === 401) throw new Error('the token was refused: make a new one');
    if (res.status === 403 || res.status === 429) throw new Error('the token may not do this, or too much was asked in a short time');
    if (res.status === 404) throw new Error('it is not there: check the name, and what the token may see');
    if (res.status >= 300 && res.status < 400) throw new Error('it has moved: write its new address');
    if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
  } catch (err) { record(err); throw Object.assign(err, { http: res?.status ?? null }); }
  record();
  if (!res.text) return null;
  try { return JSON.parse(res.text); } catch { throw new Error('the answer is not the one of this kind of tracker: check the address'); }
}
const said = (text) => `${redactText(text).text}\n\n${MARK}`;
const list = (x) => (Array.isArray(x) ? x : []);

export const KINDS = Object.freeze({
  github: {
    site: 'https://github.com',
    place: (s) => segments(s, 2) && s.split('/').length === 2,
    api: (site) => (site === 'https://github.com' ? 'https://api.github.com' : `${site}/api/v3`),
    headers: (t) => ({ authorization: `Bearer ${t.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }),
    open: async (t) => list(await talk(t, 'GET', `/repos/${t.place}/issues?state=open&per_page=50&labels=${enc(t.label)}`))
      .filter((i) => !i.pull_request).map((i) => ({ key: String(i.number), ref: `#${i.number}`, url: i.html_url, title: i.title, text: i.body, by: i.user?.login })),
    finish: async (t, key, text) => {
      await talk(t, 'POST', `/repos/${t.place}/issues/${enc(key)}/comments`, { body: said(text) });
      await talk(t, 'PATCH', `/repos/${t.place}/issues/${enc(key)}`, { state: 'closed', state_reason: 'completed' });
    },
  },
  gitlab: {
    site: 'https://gitlab.com',
    place: (s) => segments(s, 2),
    api: (site) => `${site}/api/v4`,
    headers: (t) => ({ 'private-token': t.token }),
    open: async (t) => list(await talk(t, 'GET', `/projects/${enc(t.place)}/issues?state=opened&per_page=50&labels=${enc(t.label)}`))
      .map((i) => ({ key: String(i.iid), ref: `#${i.iid}`, url: i.web_url, title: i.title, text: i.description, by: i.author?.username })),
    finish: async (t, key, text) => {
      await talk(t, 'POST', `/projects/${enc(t.place)}/issues/${enc(key)}/notes`, { body: said(text) });
      await talk(t, 'PUT', `/projects/${enc(t.place)}/issues/${enc(key)}`, { state_event: 'close' });
    },
  },
  jira: {
    site: '',
    place: (s) => /^[A-Z][A-Z0-9_]{1,30}$/i.test(s),
    api: (site) => site,
    // In the cloud a token belongs to an address; on a server of one's own it stands alone.
    headers: (t) => ({ authorization: t.user ? `Basic ${Buffer.from(`${t.user}:${t.token}`).toString('base64')}` : `Bearer ${t.token}` }),
    open: async (t) => {
      const asked = `jql=${enc(`project = "${t.place}" AND labels = "${t.label}" AND statusCategory != Done ORDER BY created DESC`)}&fields=summary,description,reporter&maxResults=50`;
      const got = await talk(t, 'GET', `/rest/api/2/search/jql?${asked}`).catch((err) => { if (err.http !== 404) throw err; return talk(t, 'GET', `/rest/api/2/search?${asked}`); });
      return list(got?.issues).map((i) => ({ key: i.key, ref: i.key, url: `${t.site}/browse/${i.key}`, title: i.fields?.summary, text: typeof i.fields?.description === 'string' ? i.fields.description : '', by: i.fields?.reporter?.displayName }));
    },
    finish: async (t, key, text) => {
      const ways = list((await talk(t, 'GET', `/rest/api/2/issue/${enc(key)}/transitions`))?.transitions);
      const way = ways.find((w) => w.to?.statusCategory?.key === 'done');
      if (!way) throw new Error('from where it is now this entry cannot be closed: move it by hand');
      await talk(t, 'POST', `/rest/api/2/issue/${enc(key)}/comment`, { body: redactText(text).text });
      await talk(t, 'POST', `/rest/api/2/issue/${enc(key)}/transitions`, { transition: { id: way.id } });
    },
  },
});

/* ------------------------- the pull request, on GitHub ------------------------- */

const OF_THE_PROJECT = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const forIsl = (text) => /^\s*\/isl\b[\s:,]*/i.exec(text || '');

export const pullRequests = {
  /** The request that is open from the branch of the agents, if there is one. */
  find: async (t, { head, base }) => {
    const found = list(await talk(t, 'GET', `/repos/${t.place}/pulls?state=open&head=${enc(`${t.place.split('/')[0]}:${head}`)}&base=${enc(base)}`))[0];
    return found ? { number: found.number, url: found.html_url } : null;
  },
  open: async (t, { title, body, head, base }) => {
    const made = await talk(t, 'POST', `/repos/${t.place}/pulls`, { title: redactText(title).text, body: said(body), head, base });
    return { number: made.number, url: made.html_url };
  },
  say: (t, number, text) => talk(t, 'POST', `/repos/${t.place}/issues/${number}/comments`, { body: said(text) }),
  answer: (t, number, comment, text) => talk(t, 'POST', `/repos/${t.place}/pulls/${number}/comments/${enc(comment)}/replies`, { body: said(text) }),

  /**
   * What the reviewers ask for. Only from who belongs to the project: on a public one anybody can write, and what is
   * taken becomes work. A comment on a line is a request; in the general discussion one says so, starting with /isl, or
   * asking for changes with the review.
   */
  asks: async (t, number) => {
    const [lines, general, reviews] = await Promise.all([
      talk(t, 'GET', `/repos/${t.place}/pulls/${number}/comments?per_page=100&sort=created&direction=desc`),
      talk(t, 'GET', `/repos/${t.place}/issues/${number}/comments?per_page=100`),
      talk(t, 'GET', `/repos/${t.place}/pulls/${number}/reviews?per_page=100`),
    ]);
    const theirs = (c) => OF_THE_PROJECT.has(c.author_association) && c.body?.trim() && !c.body.includes(MARK);
    const one = (kind, c, text, more = {}) => ({ key: `${kind}${c.id}`, url: c.html_url, by: c.user?.login, text: text.trim(), ...more });
    return [
      ...list(lines).filter(theirs).reverse().map((c) => one('line-', c, c.body, { path: c.path, line: c.line ?? c.original_line ?? null, code: c.diff_hunk || '', under: c.in_reply_to_id ? `line-${c.in_reply_to_id}` : null })),
      ...list(general).filter((c) => theirs(c) && forIsl(c.body)).map((c) => one('talk-', c, c.body.slice(forIsl(c.body)[0].length))),
      ...list(reviews).filter((c) => theirs(c) && (c.state === 'CHANGES_REQUESTED' || forIsl(c.body))).map((c) => one('review-', c, c.body.slice(forIsl(c.body)?.[0].length ?? 0))),
    ].filter((a) => a.text);
  },
};

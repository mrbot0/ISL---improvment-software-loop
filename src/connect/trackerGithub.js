import { basic, BLOCKED, byIsl, CHANGES_ASKED, check, clean, enc, list, said, segments, speaker, toIsl } from './trackerTalk.js';

/** GitHub, in the cloud or on a server of the company: its issues and its pull requests. What each part is for: `trackerKinds.js`. */
const github = speaker({ api: (site) => (site === 'https://github.com' ? 'https://api.github.com' : `${site}/api/v3`), headers: (t) => ({ authorization: `Bearer ${t.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }) });

const OF_THE_PROJECT = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

/** What the programs that look at a commit say about it. */
async function checksOf(t, sha) {
  const runs = [];
  for (let page = 1; page <= 5; page++) { // of the ones GitHub starts itself
    const got = await github(t, 'GET', `/repos/${t.place}/commits/${sha}/check-runs?per_page=100&page=${page}`);
    runs.push(...list(got?.check_runs));
    if (runs.length >= (got?.total_count ?? 0)) break;
  }
  const others = await github(t, 'GET', `/repos/${t.place}/commits/${sha}/status?per_page=100`);
  return [
    ...runs.map((c) => check(c.name, c.status !== 'completed' ? 'running' : ['success', 'neutral', 'skipped'].includes(c.conclusion) ? 'green' : 'red', c.html_url)),
    ...list(others?.statuses).map((s) => check(s.context, s.state === 'success' ? 'green' : s.state === 'pending' ? 'running' : 'red', s.target_url)),
  ];
}

/** Somebody whose last word was to change something. */
function wantsChanges(reviews) {
  const last = new Map();
  for (const r of list(reviews)) if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(r.state)) last.set(r.user?.login, r.state);
  return [...last.values()].includes('CHANGES_REQUESTED');
}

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

  state: async (t, number) => {
    const r = await github(t, 'GET', `/repos/${t.place}/pulls/${number}`);
    const open = r.state === 'open';
    const [checks, reviews] = open ? await Promise.all([checksOf(t, r.head.sha), github(t, 'GET', `/repos/${t.place}/pulls/${number}/reviews?per_page=100`)]) : [[], []];
    return {
      number: r.number, url: r.html_url, title: r.title, text: r.body ?? '', is: r.merged ? 'merged' : open ? 'open' : 'closed', draft: !!r.draft, head: r.head.sha,
      conflicts: r.mergeable === null ? null : r.mergeable === false, checks,
      mergedAs: r.merged ? r.merge_commit_sha : null, missing: wantsChanges(reviews) ? CHANGES_ASKED : r.mergeable_state === 'blocked' ? BLOCKED : null,
    };
  },
  others: async (t, { base }) => list(await github(t, 'GET', `/repos/${t.place}/pulls?state=open&base=${enc(base)}&per_page=50&sort=created&direction=asc`)).map((r) => ({
    number: r.number, url: r.html_url, title: r.title, by: r.user?.login, branch: r.head?.ref, head: r.head?.sha, draft: !!r.draft, text: r.body ?? '',
    here: r.head?.repo?.full_name?.toLowerCase() === t.place.toLowerCase(),
  })),
  files: async (t, number) => list(await github(t, 'GET', `/repos/${t.place}/pulls/${number}/files?per_page=100`)).flatMap((f) => [f.filename, f.previous_filename].filter(Boolean)),
  merge: (t, number, { sha }) => github(t, 'PUT', `/repos/${t.place}/pulls/${number}/merge`, { sha, merge_method: 'merge' }),
};

export default {
  name: 'GitHub',
  site: 'https://github.com',
  place: (s) => segments(s, 2) && s.split('/').length === 2,
  wrongPlace: 'Write the project as owner/name.',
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
};

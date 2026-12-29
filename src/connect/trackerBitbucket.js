import { basic, BLOCKED, byIsl, CHANGES_ASKED, check, clean, enc, list, said, segments, SIGNED, speaker, toIsl } from './trackerTalk.js';

/**
 * The pull requests of Bitbucket, in the cloud and on a server of the company (Data Center): two programs with the same
 * name and nothing else in common. Reports are not here: who works on Bitbucket keeps them in Jira.
 *
 * Bitbucket shows a comment of the page as it is written, so what ISL says is signed with a line people can read.
 */
const sign = (text) => said(text, SIGNED);
const colour = (state) => ({ SUCCESSFUL: 'green', INPROGRESS: 'running' }[state] ?? 'red');
const IS = { MERGED: 'merged', OPEN: 'open' };
const one = (kind, id, url, by, text, more = {}) => ({ key: `${kind}-${id}`, url, by, text: text.trim(), ...more });

/* ------------------------------- in the cloud ------------------------------- */

const CLOUD = 'https://bitbucket.org';
// A token of the repository stands alone; one of a person goes with their address.
const cloudHeaders = (t) => ({ authorization: t.user ? basic(t.user, t.token) : `Bearer ${t.token}` });
const cloud = speaker({ api: (site) => (site === CLOUD ? 'https://api.bitbucket.org/2.0' : `${site}/2.0`), headers: cloudHeaders });
const there = (t) => `/repositories/${t.place}`;
const cloudShown = (r) => ({ number: r.id, url: r.links?.html?.href });

const cloudRequests = {
  state: async (t, number) => {
    const r = await cloud(t, 'GET', `${there(t)}/pullrequests/${number}`);
    const seen = r.state === 'OPEN' ? await cloud(t, 'GET', `${there(t)}/pullrequests/${number}/statuses?pagelen=100`) : null;
    return {
      ...cloudShown(r), title: r.title, text: r.description ?? '', is: IS[r.state] ?? 'closed', draft: !!r.draft, head: r.source?.commit?.hash, conflicts: null, // it does not say it
      checks: list(seen?.values).map((s) => check(s.name || s.key, colour(s.state), s.url)),
      mergedAs: r.merge_commit?.hash ?? null, missing: list(r.participants).some((p) => p.state === 'changes_requested') ? CHANGES_ASKED : null,
    };
  },
  others: async (t, { base }) => list((await cloud(t, 'GET', `${there(t)}/pullrequests?state=OPEN&pagelen=50&sort=created_on&q=${enc(`destination.branch.name = "${base}" AND state = "OPEN"`)}`))?.values).filter((r) => r.destination?.branch?.name === base).map((r) => ({
    ...cloudShown(r), title: r.title, by: r.author?.display_name, branch: r.source?.branch?.name, head: r.source?.commit?.hash, draft: !!r.draft, text: r.description ?? '', here: r.source?.repository?.full_name?.toLowerCase() === t.place.toLowerCase(),
  })),
  files: async (t, number) => list((await cloud(t, 'GET', `${there(t)}/pullrequests/${number}/diffstat?pagelen=100`))?.values).flatMap((f) => [...new Set([f.new?.path, f.old?.path])].filter(Boolean)),
  // It merges what is there, whatever that is: who asks looks right before (`deploy/requestKeeper.js`).
  merge: (t, number) => cloud(t, 'POST', `${there(t)}/pullrequests/${number}/merge`, { type: 'pullrequest', merge_strategy: 'merge_commit', close_source_branch: false }),
  find: async (t, { head, base }) => {
    const asked = enc(`source.branch.name = "${head}" AND destination.branch.name = "${base}" AND state = "OPEN"`);
    const found = list((await cloud(t, 'GET', `${there(t)}/pullrequests?state=OPEN&pagelen=50&q=${asked}`))?.values)
      .find((r) => r.source?.branch?.name === head && r.destination?.branch?.name === base && r.source?.repository?.full_name?.toLowerCase() === t.place.toLowerCase());
    return found ? cloudShown(found) : null;
  },
  open: async (t, { title, body, head, base }) => cloudShown(await cloud(t, 'POST', `${there(t)}/pullrequests`, { title: clean(title), description: sign(body), source: { branch: { name: head } }, destination: { branch: { name: base } } })),
  say: (t, number, text) => cloud(t, 'POST', `${there(t)}/pullrequests/${number}/comments`, { content: { raw: sign(text) } }),
  answer: (t, number, comment, text) => cloud(t, 'POST', `${there(t)}/pullrequests/${number}/comments`, { content: { raw: sign(text) }, parent: { id: Number(comment) } }),
  asks: async (t, number) => {
    const theirs = list((await cloud(t, 'GET', `${there(t)}/pullrequests/${number}/comments?pagelen=100&sort=-created_on`))?.values)
      .filter((c) => !c.deleted && !c.pending && c.content?.raw?.trim() && !byIsl(c.content.raw)).reverse();
    if (!theirs.length) return [];
    // On a project everybody can see anybody can write: only who was asked to review is known to belong to it.
    const closed = (await cloud(t, 'GET', there(t)))?.is_private === true;
    const known = closed ? null : new Set(list((await cloud(t, 'GET', `${there(t)}/pullrequests/${number}`))?.reviewers).map((p) => p.uuid));
    return theirs.flatMap((c) => {
      const line = !!c.inline?.path;
      const text = line ? c.content.raw : toIsl(c.content.raw);
      if (!text?.trim()) return [];
      return [one(line ? 'line' : 'talk', c.id, c.links?.html?.href, c.user?.display_name, text, { stranger: !closed && !known.has(c.user?.uuid), ...(line ? { path: c.inline.path, line: c.inline.to ?? null, under: c.parent?.id ? `line-${c.parent.id}` : null } : {}) })];
    });
  },
};

export const bitbucket = {
  name: 'Bitbucket',
  site: CLOUD,
  place: (s) => segments(s, 2) && s.split('/').length === 2,
  wrongPlace: 'Write the project as workspace/repository.',
  check: (t) => cloud(t, 'GET', there(t)),
  requests: cloudRequests,
  make: (t) => cloud(t, 'POST', there(t), { scm: 'git', is_private: true }),
  git: (t) => ({ url: `${t.site}/${t.place}.git`, authorization: basic(t.user ? 'x-bitbucket-api-token-auth' : 'x-token-auth', t.token) }),
};

/* ------------------------- on a server of the company ------------------------ */

const headers = (t) => ({ authorization: `Bearer ${t.token}` });
const server = speaker({ api: (site) => `${site}/rest/api/1.0`, headers });
const builds = speaker({ api: (site) => `${site}/rest/build-status/1.0`, headers });
const split = (t) => { const [key, slug] = t.place.split('/'); return { key, slug }; };
const inside = (t) => `/projects/${enc(split(t).key)}/repos/${enc(split(t).slug)}`;
const ref = (t, branch) => ({ id: `refs/heads/${branch}`, repository: { slug: split(t).slug, project: { key: split(t).key } } });
const shown = (r) => ({ number: r.id, url: list(r.links?.self)[0]?.href });
const fileOf = (p) => (typeof p === 'string' ? p : list(p?.components).join('/'));

const serverRequests = {
  state: async (t, number) => {
    const r = await server(t, 'GET', `${inside(t)}/pull-requests/${number}`);
    const open = r.state === 'OPEN';
    const [may, seen] = open ? await Promise.all([server(t, 'GET', `${inside(t)}/pull-requests/${number}/merge`), builds(t, 'GET', `/commits/${enc(r.fromRef.latestCommit)}?limit=100`)]) : [null, null];
    return {
      ...shown(r), title: r.title, text: r.description ?? '', is: IS[r.state] ?? 'closed', draft: !!r.draft, head: r.fromRef?.latestCommit, conflicts: may ? !!may.conflicted : null, version: r.version,
      checks: list(seen?.values).map((s) => check(s.name || s.key, colour(s.state), s.url)),
      mergedAs: r.properties?.mergeCommit?.id ?? null, missing: list(r.reviewers).some((p) => p.status === 'NEEDS_WORK') ? CHANGES_ASKED : list(may?.vetoes).length ? BLOCKED : null,
    };
  },
  others: async (t, { base }) => list((await server(t, 'GET', `${inside(t)}/pull-requests?state=OPEN&direction=INCOMING&order=OLDEST&at=${enc(`refs/heads/${base}`)}&limit=50`))?.values).filter((r) => r.toRef?.id === `refs/heads/${base}`).map((r) => ({
    ...shown(r), title: r.title, by: r.author?.user?.displayName, branch: r.fromRef?.displayId, head: r.fromRef?.latestCommit, draft: !!r.draft, text: r.description ?? '',
    here: r.fromRef?.repository?.slug === split(t).slug && r.fromRef.repository.project?.key?.toUpperCase() === split(t).key.toUpperCase(),
  })),
  files: async (t, number) => list((await server(t, 'GET', `${inside(t)}/pull-requests/${number}/changes?limit=500`))?.values).flatMap((c) => [c.path, c.srcPath].map(fileOf).filter(Boolean)),
  merge: (t, number, { version }) => server(t, 'POST', `${inside(t)}/pull-requests/${number}/merge?version=${enc(version)}`, {}),
  find: async (t, { head, base }) => {
    const mine = (r) => r.fromRef?.id === `refs/heads/${head}` && r.toRef?.id === `refs/heads/${base}` && r.fromRef.repository?.slug === split(t).slug && r.fromRef.repository?.project?.key?.toUpperCase() === split(t).key.toUpperCase();
    const found = list((await server(t, 'GET', `${inside(t)}/pull-requests?state=OPEN&direction=OUTGOING&at=${enc(`refs/heads/${head}`)}&limit=50`))?.values).find(mine);
    return found ? shown(found) : null;
  },
  open: async (t, { title, body, head, base }) => shown(await server(t, 'POST', `${inside(t)}/pull-requests`, { title: clean(title), description: sign(body), fromRef: ref(t, head), toRef: ref(t, base) })),
  say: (t, number, text) => server(t, 'POST', `${inside(t)}/pull-requests/${number}/comments`, { text: sign(text) }),
  answer: (t, number, comment, text) => server(t, 'POST', `${inside(t)}/pull-requests/${number}/comments`, { text: sign(text), parent: { id: Number(comment) } }),
  asks: async (t, number) => {
    const acts = list((await server(t, 'GET', `${inside(t)}/pull-requests/${number}/activities?limit=100`))?.values).filter((a) => a.action === 'COMMENTED' && a.comment);
    if (!acts.length) return [];
    // What everybody can read, everybody who signs in can comment on, and approve: that makes them a reviewer. So being
    // one says nothing here, and what is written on it waits for a person.
    const repo = await server(t, 'GET', inside(t));
    const closed = repo?.public === false && repo.project?.public === false;
    const home = `${t.site}/projects/${split(t).key}/repos/${split(t).slug}/pull-requests/${number}/overview?commentId=`;
    const seen = new Set();
    return acts.reverse().flatMap((a) => {
      const path = fileOf(a.commentAnchor?.path);
      const all = [];
      const walk = (c, top) => {
        if (seen.has(c.id)) return;
        seen.add(c.id);
        const text = path ? c.text : toIsl(c.text);
        if (text?.trim() && !byIsl(c.text)) all.push(one(path ? 'line' : 'talk', c.id, `${home}${c.id}`, c.author?.displayName, text, { stranger: !closed, ...(path ? { path, line: a.commentAnchor.line ?? null, under: top ? `line-${top}` : null } : {}) }));
        for (const r of list(c.comments)) walk(r, top ?? c.id);
      };
      walk(a.comment, null);
      return all;
    });
  },
};

export const bitbucketServer = {
  name: 'Bitbucket Data Center',
  site: '',
  place: (s) => segments(s, 2, /^~?[\w.-]+$/) && s.split('/').length === 2,
  wrongPlace: 'Write the key of the project and the repository, as in SHOP/web.',
  check: (t) => server(t, 'GET', inside(t)),
  requests: serverRequests,
  make: (t) => server(t, 'POST', `/projects/${enc(split(t).key)}/repos`, { name: split(t).slug, scmId: 'git', public: false }),
  git: (t) => ({ url: `${t.site}/scm/${split(t).key.toLowerCase()}/${split(t).slug}.git`, authorization: `Bearer ${t.token}` }),
};

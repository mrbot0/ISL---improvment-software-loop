import { pageText } from '../core/pageText.js';
import { basic, BLOCKED, byIsl, CHANGES_ASKED, check, clean, enc, list, said, segments, speaker, toIsl } from './trackerTalk.js';

/**
 * Azure DevOps, in the cloud or on a server of the company: its work items, and the pull requests of its repositories.
 * The place is organisation/project/repository; without the third, the repository has the name of the project.
 */
const V = 'api-version=7.0';
const CLOSED = new Set(['Completed', 'Resolved', 'Removed']);
const LONGEST = 4000; // of the description of a pull request there
const headers = (t) => ({ authorization: basic('', t.token) });
const talk = speaker({ api: (site) => site, headers });
const parts = (t) => { const [org, project, repo = project] = t.place.split('/').map(enc); return { home: `/${org}/${project}`, git: `/${org}/${project}/_apis/git/repositories/${repo}`, repo }; };

const TYPE = 'System.WorkItemType';
const FIELDS = ['System.Title', 'System.Description', 'Microsoft.VSTS.TCM.ReproSteps', 'System.State', 'System.Tags', 'System.CreatedBy', TYPE];
const item = (t, ids, fields = FIELDS) => talk(t, 'GET', `${parts(t).home}/_apis/wit/workitems?ids=${ids.join(',')}&fields=${fields.join(',')}&${V}`).then((r) => list(r?.value));
const statesOf = async (t, type) => list((await talk(t, 'GET', `${parts(t).home}/_apis/wit/workitemtypes/${enc(type)}/states?${V}`))?.value);

async function open(t) {
  const query = `SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.Tags] CONTAINS '${t.label}' ORDER BY [System.ChangedDate] DESC`;
  const ids = list((await talk(t, 'POST', `${parts(t).home}/_apis/wit/wiql?$top=200&${V}`, { query }, { reads: true }))?.workItems).map((w) => w.id);
  if (!ids.length) return [];
  const label = t.label.toLowerCase();
  const found = (await item(t, ids)).filter((w) => String(w.fields?.['System.Tags'] || '').split(';').some((tag) => tag.trim().toLowerCase() === label));
  // What a state is called is up to each company; what it means is not.
  const closed = new Map();
  for (const type of new Set(found.map((w) => w.fields[TYPE]))) closed.set(type, new Set((await statesOf(t, type)).filter((s) => CLOSED.has(s.category)).map((s) => s.name)));
  return found.filter((w) => !closed.get(w.fields[TYPE]).has(w.fields['System.State'])).slice(0, 50).map((w) => {
    const said = [w.fields['System.Description'], w.fields['Microsoft.VSTS.TCM.ReproSteps']].filter(Boolean);
    return {
      key: String(w.id), ref: `#${w.id}`, url: `${t.site}${parts(t).home}/_workitems/edit/${w.id}`, title: w.fields['System.Title'], by: w.fields['System.CreatedBy']?.displayName,
      text: said.map((html) => pageText(html, { lines: true })).join('\n\n'), raw: said.join('\n'),
    };
  });
}

async function finish(t, key, text) {
  const type = (await item(t, [enc(key)], [TYPE]))[0]?.fields?.[TYPE];
  const done = type && (await statesOf(t, type)).find((s) => s.category === 'Completed');
  const byHand = new Error('from where it is now this entry cannot be closed: move it by hand');
  if (!done) throw byHand;
  const html = clean(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  await talk(t, 'PATCH', `${parts(t).home}/_apis/wit/workitems/${enc(key)}?${V}`, [
    { op: 'add', path: '/fields/System.History', value: html }, { op: 'add', path: '/fields/System.State', value: done.name },
  ], { type: 'application/json-patch+json' }).catch((err) => { throw err.http === 400 ? byHand : err; });
}

const ref = (branch) => `refs/heads/${branch}`;
const TEXT = 1; // written by somebody, and not by the machine
const HANDLED = 4; // a note of ISL is not a question: an open one can stop a request from being completed
const shown = (t, r) => ({ number: r.pullRequestId, url: `${t.site}${parts(t).home}/_git/${parts(t).repo}/pullrequest/${r.pullRequestId}` });

const COLOURS = { approved: 'green', notApplicable: 'green', succeeded: 'green', queued: 'running', running: 'running', pending: 'running', notSet: 'running' };
/** What the company asks before a merge. A server of some years ago cannot say it: then only its refusal does. */
async function policiesOf(t, r) {
  const id = r.repository?.project?.id;
  const got = id && await talk(t, 'GET', `${parts(t).home}/_apis/policy/evaluations?artifactId=${enc(`vstfs:///CodeReview/CodeReviewId/${id}/${r.pullRequestId}`)}&api-version=7.1-preview.1`).catch((err) => { if (![400, 404].includes(err.http)) throw err; return null; });
  return list(got?.value).filter((p) => p.configuration?.isBlocking && p.configuration.isEnabled !== false).map((p) => ({ ...check(p.configuration.type?.displayName, COLOURS[p.status] ?? 'red'), build: /build|status/i.test(p.configuration.type?.displayName ?? '') }));
}

const requests = {
  state: async (t, number) => {
    const r = await talk(t, 'GET', `${parts(t).git}/pullrequests/${number}?${V}`);
    const open = r.status === 'active';
    const [policies, statuses] = open ? await Promise.all([policiesOf(t, r), talk(t, 'GET', `${parts(t).git}/pullRequests/${number}/statuses?${V}`)]) : [[], null];
    const last = new Map(list(statuses?.value).map((s) => [`${s.context?.genre ?? ''}/${s.context?.name}`, s])); // the same check says it again at every push
    return {
      ...shown(t, r), title: r.title, text: r.description ?? '', is: { completed: 'merged', abandoned: 'closed' }[r.status] ?? 'open', draft: !!r.isDraft, head: r.lastMergeSourceCommit?.commitId,
      conflicts: r.mergeStatus === 'conflicts' ? true : r.mergeStatus === 'succeeded' ? false : null,
      checks: [...policies.filter((p) => p.build), ...[...last.values()].map((s) => check(s.context?.name, COLOURS[s.state] ?? 'red', s.targetUrl))].map(({ name, is, url }) => ({ name, is, url })),
      // -5: waits for who wrote it. -10: no.
      mergedAs: r.status === 'completed' ? r.lastMergeCommit?.commitId ?? null : null, missing: list(r.reviewers).some((p) => p.vote < 0) ? CHANGES_ASKED : policies.some((p) => !p.build && p.is !== 'green') ? BLOCKED : null,
    };
  },
  others: async (t, { base }) => list((await talk(t, 'GET', `${parts(t).git}/pullrequests?searchCriteria.status=active&searchCriteria.targetRefName=${enc(ref(base))}&$top=50&${V}`))?.value).map((r) => ({
    ...shown(t, r), title: r.title, by: r.createdBy?.displayName, branch: String(r.sourceRefName).replace('refs/heads/', ''), head: r.lastMergeSourceCommit?.commitId, draft: !!r.isDraft, text: r.description ?? '', here: !r.forkSource,
  })).sort((a, b) => a.number - b.number),
  files: async (t, number) => {
    const last = list((await talk(t, 'GET', `${parts(t).git}/pullRequests/${number}/iterations?${V}`))?.value).at(-1)?.id;
    if (!last) return [];
    return list((await talk(t, 'GET', `${parts(t).git}/pullRequests/${number}/iterations/${last}/changes?$top=500&${V}`))?.changeEntries).filter((c) => !c.item?.isFolder).flatMap((c) => [c.item?.path, c.originalPath].filter(Boolean)).map((p) => p.replace(/^\//, ''));
  },
  merge: (t, number, { sha }) => talk(t, 'PATCH', `${parts(t).git}/pullrequests/${number}?${V}`, { status: 'completed', lastMergeSourceCommit: { commitId: sha }, completionOptions: { mergeStrategy: 'noFastForward', deleteSourceBranch: false } }),
  find: async (t, { head, base }) => {
    const there = list((await talk(t, 'GET', `${parts(t).git}/pullrequests?searchCriteria.status=active&searchCriteria.sourceRefName=${enc(ref(head))}&searchCriteria.targetRefName=${enc(ref(base))}&${V}`))?.value);
    const found = there.find((r) => !r.forkSource); // a branch with the same name in a copy of the project is somebody else's
    return found ? shown(t, found) : null;
  },
  open: async (t, { title, body, head, base }) => shown(t, await talk(t, 'POST', `${parts(t).git}/pullrequests?${V}`, {
    sourceRefName: ref(head), targetRefName: ref(base), title: clean(title), description: said(clean(body).slice(0, LONGEST - 100)),
  })),
  say: (t, number, text) => talk(t, 'POST', `${parts(t).git}/pullRequests/${number}/threads?${V}`, { comments: [{ parentCommentId: 0, content: said(text), commentType: TEXT }], status: HANDLED }),
  answer: (t, number, comment, text) => talk(t, 'POST', `${parts(t).git}/pullRequests/${number}/threads/${enc(comment.split('.')[0])}/comments?${V}`, { content: said(text), parentCommentId: 1, commentType: TEXT }),

  asks: async (t, number) => {
    const threads = list((await talk(t, 'GET', `${parts(t).git}/pullRequests/${number}/threads?${V}`))?.value).filter((th) => !th.isDeleted);
    if (!threads.some((th) => list(th.comments).some((c) => c.commentType === 'text'))) return [];
    // In a project everybody can see, only its reviewers are known to belong to it.
    const r = await talk(t, 'GET', `${parts(t).git}/pullrequests/${number}?${V}`);
    const known = new Set(list(r?.reviewers).map((p) => p.id));
    const stranger = (c) => r?.repository?.project?.visibility !== 'private' && !known.has(c.author?.id);
    return threads.flatMap((th) => {
      const at = th.threadContext;
      const url = `${shown(t, { pullRequestId: number }).url}?discussionId=${th.id}`;
      return list(th.comments).filter((c) => c.commentType === 'text' && !c.isDeleted && c.content?.trim() && !byIsl(c.content)).flatMap((c, i) => {
        const text = at?.filePath ? c.content : toIsl(c.content);
        if (!text?.trim()) return [];
        const first = at?.filePath && i === 0;
        return [{
          key: at?.filePath ? `line-${th.id}${first ? '' : `.${c.id}`}` : `talk-${th.id}.${c.id}`, url, by: c.author?.displayName, text: text.trim(), stranger: stranger(c),
          ...(at?.filePath ? { path: at.filePath.replace(/^\//, ''), line: at.rightFileStart?.line ?? null, under: first ? null : `line-${th.id}` } : {}),
        }];
      });
    });
  },
};

export default {
  name: 'Azure DevOps',
  site: 'https://dev.azure.com',
  place: (s) => segments(s, 2, /^[^\\?#%<>*:|"]+$/) && s.split('/').length <= 3,
  wrongPlace: 'Write the project as organisation/project/repository.',
  waits: true, // whoever writes a work item can also put the tag on it
  open,
  finish,
  requests,
  make: (t) => talk(t, 'POST', `${parts(t).home}/_apis/git/repositories?${V}`, { name: decodeURIComponent(parts(t).repo) }),
  git: (t) => ({ url: `${t.site}${parts(t).home}/_git/${parts(t).repo}`, authorization: basic('', t.token) }),
};

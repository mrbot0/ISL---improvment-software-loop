import { basic, BLOCKED, byIsl, CHANGES_ASKED, check, clean, enc, list, said, segments, speaker, toIsl } from './trackerTalk.js';

/** GitLab, in the cloud or on a server of the company: its issues and its merge requests. What each part is for: `trackerKinds.js`. */
const gitlab = speaker({ api: (site) => `${site}/api/v4`, headers: (t) => ({ 'private-token': t.token }) });

const at = (t) => `/projects/${enc(t.place)}`;
const merge = (r) => ({ number: r.iid, url: r.web_url });
const REPORTER = 20; // the least of who belongs to the project; a guest of a public one can be anybody

/** Why GitLab does not merge yet, when it is not a conflict nor something this page already says. */
const MISSING = new Set(['not_approved', 'approvals_syncing', 'discussions_not_resolved', 'merge_request_blocked', 'status_checks_must_pass', 'jira_association_missing', 'security_policy_violations', 'locked_paths', 'locked_lfs_files', 'title_regex']);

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

  state: async (t, number) => {
    const r = await gitlab(t, 'GET', `${at(t)}/merge_requests/${number}`);
    const why = r.detailed_merge_status;
    const line = r.head_pipeline;
    return {
      number: r.iid, url: r.web_url, title: r.title, text: r.description ?? '', is: r.state === 'merged' ? 'merged' : r.state === 'closed' ? 'closed' : 'open', draft: !!(r.draft ?? r.work_in_progress), head: r.sha,
      conflicts: ['unchecked', 'checking', 'preparing'].includes(why) ? null : !!r.has_conflicts,
      checks: line ? [check('Pipeline', ['success', 'skipped'].includes(line.status) ? 'green' : ['failed', 'canceled'].includes(line.status) ? 'red' : 'running', line.web_url)] : [],
      mergedAs: r.merge_commit_sha ?? r.squash_commit_sha ?? null, missing: why === 'requested_changes' ? CHANGES_ASKED : MISSING.has(why) ? BLOCKED : null,
    };
  },
  others: async (t, { base }) => list(await gitlab(t, 'GET', `${at(t)}/merge_requests?state=opened&target_branch=${enc(base)}&per_page=50&order_by=created_at&sort=asc`)).map((r) => ({
    number: r.iid, url: r.web_url, title: r.title, by: r.author?.username, branch: r.source_branch, head: r.sha, draft: !!(r.draft ?? r.work_in_progress), text: r.description ?? '',
    here: r.source_project_id === r.target_project_id,
  })),
  files: async (t, number) => list(await gitlab(t, 'GET', `${at(t)}/merge_requests/${number}/diffs?per_page=100`)).flatMap((f) => [...new Set([f.new_path, f.old_path])].filter(Boolean)),
  merge: (t, number, { sha }) => gitlab(t, 'PUT', `${at(t)}/merge_requests/${number}/merge`, { sha, squash: false, should_remove_source_branch: false }),
};

export default {
  name: 'GitLab',
  site: 'https://gitlab.com',
  place: (s) => segments(s, 2),
  wrongPlace: 'Write the project as owner/name.',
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
};

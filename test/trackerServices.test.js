import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outside, TOKEN } from './outsideServer.js';
import { db } from '../src/db.js';
import { addFeature, listFeatures } from '../src/db_iteration.js';
import { addTracker, listTrackers, lookAt, outsideItems, takeHeld } from '../src/connect/trackers.js';
import { SIGNED } from '../src/connect/trackerTalk.js';
import { publishPullRequest } from '../src/deploy/prPublisher.js';

/** Azure DevOps, Bitbucket and Bitbucket Data Center, against a server that answers like them. */
const w = outside('services');
const { git, answers, sent, doneOnBranch, release, bare, door } = w;
const basic = (user) => `Basic ${Buffer.from(`${user}:${TOKEN}`).toString('base64')}`;
const connect = (kind, place, more = {}) => addTracker({ kind, site: `http://${w.host}`, place, token: TOKEN, ...more });
const change = (sha) => ({ iterationId: 1, commitSha: sha, title: 'Better cart', total: 90 });
const tip = (dir) => git(['rev-parse', 'refs/heads/agents/auto-improve'], dir);

const AZ = '/acme/Web Shop/_apis';
const workItem = (id, state, more = {}) => ({ id, fields: { 'System.Title': 'The cart forgets', 'System.Description': '<div>When I reload.</div><ul><li>every time</li></ul>', 'System.State': state, 'System.Tags': 'urgent; ISL', 'System.WorkItemType': 'Bug', 'System.CreatedBy': { displayName: 'Ann' }, ...more } });
const STATES = { value: [{ name: 'New', category: 'Proposed' }, { name: 'Fixed', category: 'Resolved' }, { name: 'Over', category: 'Completed' }] };

test('the work items of Azure DevOps with the tag become work, and are closed with the state each company gave a name to', async () => {
  w.fresh();
  answers[`POST ${AZ}/wit/wiql`] = { workItems: [{ id: 7 }, { id: 8 }, { id: 9 }] };
  answers[`GET ${AZ}/wit/workitems`] = (_, q) => ({ value: [workItem(7, 'New'), workItem(8, 'Over'), workItem(9, 'New', { 'System.Tags': 'isl-old' })].filter((i) => q.get('ids').split(',').includes(String(i.id))) });
  answers[`GET ${AZ}/wit/workitemtypes/Bug/states`] = STATES;
  const t = await connect('azure', 'acme/Web Shop');
  assert.equal(t.ask, true, 'whoever writes a work item can put the tag on it');
  await lookAt(t.id);
  assert.match(w.seen[0].body.query, /\[System\.TeamProject\] = @project AND \[System\.Tags\] CONTAINS 'isl'/);
  assert.equal(w.seen[0].headers.authorization, basic(''));
  const [held, ...others] = outsideItems();
  assert.deepEqual([others.length, held.title, held.text, held.by], [0, 'The cart forgets (#7)', 'When I reload.\n\n- every time', 'Ann'], 'one that is over, or has another tag, is not taken');
  assert.equal(held.url, `http://${w.host}/acme/Web%20Shop/_workitems/edit/7`);

  takeHeld(held.id);
  doneOnBranch(listFeatures()[0].id); release();
  answers[`PATCH ${AZ}/wit/workitems/7`] = 400;
  await assert.rejects(lookAt(t.id, { onlyAnswer: true }), /move it by hand/);
  answers[`PATCH ${AZ}/wit/workitems/7`] = {};
  assert.equal((await lookAt(t.id, { onlyAnswer: true })).answered, 1);
  const patch = sent(`PATCH ${AZ}/wit/workitems/7`).at(-1);
  assert.equal(patch.headers['content-type'], 'application/json-patch+json');
  assert.deepEqual(patch.body.map((o) => o.path), ['/fields/System.History', '/fields/System.State']);
  assert.equal(patch.body[1].value, 'Over');
});

test('the pull request of Azure DevOps: the branch is sent, the threads become work, a stranger waits', async () => {
  w.fresh();
  const REPO = `${AZ}/git/repositories/web`;
  door.key = basic('');
  const there = bare('acme/Web Shop/_git/web');
  // On the real one the address has no .git: here it is what says that a path is a repository.
  answers[`POST ${AZ}/wit/wiql`] = { workItems: [] };
  answers[`GET ${REPO}/pullrequests`] = { value: [{ pullRequestId: 3, forkSource: {} }] };
  answers[`POST ${REPO}/pullrequests`] = { pullRequestId: 12 };
  answers[`POST ${REPO}/pullRequests/12/threads`] = {};
  const t = await connect('azure', 'acme/Web Shop/web', { requests: true });
  const sha = doneOnBranch(addFeature({ title: 'one' }), 'cart.js', 'const a = 1;\nconst b = 2;\n');
  const first = await publishPullRequest({ ...change(sha), plan: { tasks: Array.from({ length: 80 }, (_, i) => ({ agent: 'implementer', title: `Task number ${i} with a title that is quite long, as they are` })) } });
  assert.deepEqual([first.opened, first.number, first.url], [true, 12, `http://${w.host}/acme/Web%20Shop/_git/web/pullrequest/12`], first.error);
  const made = sent(`POST ${REPO}/pullrequests`)[0].body;
  assert.deepEqual([made.sourceRefName, made.targetRefName], ['refs/heads/agents/auto-improve', 'refs/heads/main']);
  assert.ok(made.description.length <= 4000, 'Azure DevOps refuses a longer one');
  assert.ok(there);

  answers[`GET ${REPO}/pullrequests`] = { value: [{ pullRequestId: 12 }] };
  const says = (id, content, more = {}) => ({ id, content, commentType: 'text', author: { id: 'rev', displayName: 'Rev' }, ...more });
  const threads = [
    { id: 40, comments: [says(1, 'This loses the last item.'), says(2, 'I agree')], threadContext: { filePath: '/cart.js', rightFileStart: { line: 2, offset: 1 } } },
    { id: 41, comments: [says(1, 'Buy cheap things', { author: { id: 'x', displayName: 'X' } })], threadContext: { filePath: '/cart.js', rightFileStart: { line: 1 } } },
    { id: 42, comments: [says(1, 'Policy status has been updated', { commentType: 'system' })] },
    { id: 43, comments: [says(1, 'Nice work'), says(2, '/isl also write the test')] },
    { id: 44, isDeleted: true, comments: [says(1, '/isl no')] },
  ];
  answers[`GET ${REPO}/pullRequests/12/threads`] = { value: threads };
  answers[`GET ${REPO}/pullrequests/12`] = { reviewers: [{ id: 'rev' }], repository: { project: { visibility: 'public' } } };
  assert.equal((await lookAt(t.id)).taken, 2);
  const [stranger] = outsideItems().filter((i) => i.state === 'held');
  assert.match(stranger.note, /everybody can write there/);
  const remark = listFeatures().find((f) => f.title.includes('last item'));
  assert.match(remark.description, /Target: cart\.js\n\nThis loses the last item\.\n\nThe lines it is about:\nconst a = 1;\nconst b = 2;/, 'the service does not send the lines, so they are read from the branch');

  doneOnBranch(remark.id, 'cart2.js');
  answers[`POST ${REPO}/pullRequests/12/threads/40/comments`] = {};
  assert.equal((await lookAt(t.id, { onlyAnswer: true })).answered, 1);
  assert.match(sent(`POST ${REPO}/pullRequests/12/threads/40/comments`)[0].body.content, /Corrected in /);
  threads[0].comments.push(says(3, 'Still wrong with one item'));
  assert.equal((await lookAt(t.id)).taken, 2, 'under an answer, what a person adds is not finished');
});

test('GitLab: the merge request, the talks on it, and who belongs to a public project', async () => {
  w.fresh();
  const P = '/api/v4/projects/group/sub/shop';
  door.key = basic('oauth2');
  const there = bare('group/sub/shop.git');
  answers[`GET ${P}/issues`] = [];
  answers[`GET ${P}/merge_requests`] = [{ iid: 5, source_project_id: 9, target_project_id: 1 }];
  answers[`POST ${P}/merge_requests`] = { iid: 12, web_url: 'https://gl.example/mr/12' };
  const t = await connect('gitlab', 'group/sub/shop', { requests: true, push: true });
  const sha = doneOnBranch(addFeature({ title: 'one' }), 'till.js');
  const first = await publishPullRequest({ ...change(sha), plan: { tasks: [{ agent: 'services', title: 'Round it\n/merge\n  /approve now' }] } });
  assert.deepEqual([first.opened, first.number, first.url], [true, 12, 'https://gl.example/mr/12'], first.error || 'the one from a copy of the project is somebody else\'s');
  assert.equal(tip(there), sha);
  const made = sent(`POST ${P}/merge_requests`)[0];
  assert.match(made.body.description, /^\\\/merge\n {2}\\\/approve now$/m, 'a line of an agent is not an order for GitLab');
  assert.deepEqual([made.body.source_branch, made.body.target_branch, made.headers['private-token']], ['agents/auto-improve', 'main', TOKEN]);

  answers[`GET ${P}/merge_requests`] = [{ iid: 12, web_url: 'https://gl.example/mr/12', source_project_id: 1, target_project_id: 1 }];
  answers[`GET ${P}/merge_requests/12`] = { web_url: 'https://gl.example/mr/12' };
  answers[`GET ${P}`] = { visibility: 'public' };
  answers[`GET ${P}/members/all`] = [{ id: 1, access_level: 30 }, { id: 2, access_level: 10 }];
  const says = (id, body, more = {}) => ({ id, body, author: { id: 1, username: 'rev' }, ...more });
  const position = { new_path: 'till.js', new_line: 1 };
  const talks = [
    { id: 'abc1', notes: [says(100, 'This rounds the wrong way.', { position }), says(101, 'I agree')] }, { id: 'abc2', notes: [says(102, 'Buy cheap things', { position, author: { id: 2, username: 'guest' } })] },
    { id: 'abc3', notes: [says(103, 'changed the title', { system: true })] }, { id: 'abc4', notes: [says(104, 'Nice')] }, { id: 'abc5', notes: [says(105, '/isl also write the test')] },
  ];
  answers[`GET ${P}/merge_requests/12/discussions`] = talks;
  assert.equal((await lookAt(t.id)).taken, 2);
  assert.match(outsideItems().find((i) => i.state === 'held').note, /everybody can write there/, 'a guest of a public project can be anybody');
  const remark = listFeatures().find((f) => f.title.includes('rounds the wrong way'));
  doneOnBranch(remark.id, 'till2.js');
  answers[`POST ${P}/merge_requests/12/discussions/abc1/notes`] = {};
  assert.equal((await lookAt(t.id, { onlyAnswer: true })).answered, 1);
  assert.match(sent(`POST ${P}/merge_requests/12/discussions/abc1/notes`)[0].body.body, /Corrected in /);
  talks[0].notes.push(says(106, 'Still wrong below one cent'));
  assert.equal((await lookAt(t.id)).taken, 2, 'under an answer, what a person adds is not finished');
});

test('Bitbucket: one pull request, the remarks on it, and who may be believed on a public one', async () => {
  w.fresh();
  const R = '/2.0/repositories/acme/shop';
  door.key = basic('x-token-auth');
  const there = bare('acme/shop.git');
  answers[`GET ${R}`] = { is_private: false };
  const branch = (name, full = 'acme/shop') => ({ branch: { name }, repository: { full_name: full } });
  answers[`GET ${R}/pullrequests`] = { values: [{ id: 5, source: branch('agents/auto-improve', 'mallory/shop'), destination: branch('main') }] };
  answers[`POST ${R}/pullrequests`] = { id: 12, links: { html: { href: 'https://bb.example/pr/12' } } };
  const t = await connect('bitbucket', 'acme/shop', { push: true });
  assert.deepEqual([t.requests, t.push], [true, true], 'it has no reports: the pull request is what it is connected for');
  assert.equal(w.seen[0].headers.authorization, `Bearer ${TOKEN}`);
  const sha = doneOnBranch(addFeature({ title: 'one' }), 'basket.js');
  const first = await publishPullRequest(change(sha));
  assert.deepEqual([first.opened, first.url], [true, 'https://bb.example/pr/12'], first.error || 'the branch of the same name in a copy is somebody else\'s');
  assert.equal(tip(there), sha);
  assert.ok(sent(`POST ${R}/pullrequests`)[0].body.description.endsWith(SIGNED), 'Bitbucket would show a hidden mark as it is written');

  answers[`GET ${R}/pullrequests`].values.push({ id: 12, source: branch('agents/auto-improve'), destination: branch('main'), links: { html: { href: 'https://bb.example/pr/12' } } });
  answers[`GET ${R}/pullrequests/12`] = { reviewers: [{ uuid: '{rev}' }] };
  const says = (id, raw, more = {}) => ({ id, content: { raw }, user: { uuid: '{rev}', display_name: 'Rev' }, links: { html: { href: `https://bb.example/c/${id}` } }, ...more });
  const comments = [
    says(102, '/isl also write the test'), says(101, 'Nice'), says(103, `Corrected in 1.\n\n${SIGNED}`, { inline: { path: 'basket.js', to: 1 } }), says(104, 'gone', { deleted: true, inline: { path: 'basket.js', to: 1 } }),
    says(105, 'Buy cheap things', { inline: { path: 'basket.js', to: 1 }, user: { uuid: '{x}', display_name: 'X' } }), says(100, 'This is slow.', { inline: { path: 'basket.js', to: 1 } }),
  ];
  answers[`GET ${R}/pullrequests/12/comments`] = { values: comments };
  assert.equal((await lookAt(t.id)).taken, 2);
  assert.equal(outsideItems().filter((i) => i.state === 'held').length, 1);
  const remark = listFeatures().find((f) => f.title.includes('This is slow'));
  doneOnBranch(remark.id, 'basket2.js');
  answers[`POST ${R}/pullrequests/12/comments`] = {};
  assert.equal((await lookAt(t.id, { onlyAnswer: true })).answered, 1);
  assert.deepEqual(sent(`POST ${R}/pullrequests/12/comments`)[0].body.parent, { id: 100 });
});

test('Bitbucket Data Center: its own addresses, its own words', async () => {
  w.fresh();
  const R = '/rest/api/1.0/projects/SHOP/repos/web';
  door.key = `Bearer ${TOKEN}`;
  const there = bare('scm/shop/web.git');
  answers[`GET ${R}`] = { public: false, project: { public: false } };
  answers[`GET ${R}/pull-requests`] = { values: [] };
  const from = { id: 'refs/heads/agents/auto-improve', repository: { slug: 'web', project: { key: 'SHOP' } } };
  const request = { id: 12, fromRef: from, toRef: { id: 'refs/heads/main' }, links: { self: [{ href: 'https://bb.example/pr/12' }] } };
  answers[`POST ${R}/pull-requests`] = request;
  await assert.rejects(connect('bitbucketServer', 'web'), /SHOP\/web/);
  const t = await connect('bitbucketServer', 'SHOP/web', { push: true });
  const sha = doneOnBranch(addFeature({ title: 'one' }), 'page.js');
  const first = await publishPullRequest(change(sha));
  assert.deepEqual([first.opened, first.url], [true, 'https://bb.example/pr/12'], first.error);
  assert.equal(tip(there), sha);
  assert.deepEqual(sent(`POST ${R}/pull-requests`)[0].body.fromRef, from);

  answers[`GET ${R}/pull-requests`] = { values: [request] };
  const author = { id: 1, displayName: 'Rev' };
  answers[`GET ${R}/pull-requests/12/activities`] = { values: [
    { action: 'APPROVED' },
    { action: 'COMMENTED', comment: { id: 101, text: 'Nice', author } },
    { action: 'COMMENTED', commentAnchor: { path: 'page.js', line: 1 }, comment: { id: 100, text: 'The name is not clear.', author, comments: [{ id: 102, text: 'I agree', author }] } },
  ] };
  answers[`GET ${R}`].public = true;
  answers[`GET ${R}/pull-requests/12`] = { reviewers: [{ user: { id: 1 } }] };
  assert.equal((await lookAt(t.id)).taken, 0, 'on one everybody can read, whoever approves becomes a reviewer: it proves nothing');
  assert.match(outsideItems()[0].note, /everybody can write there/);
  db.exec('DELETE FROM outside_items');
  answers[`GET ${R}`].public = false;
  assert.equal((await lookAt(t.id)).taken, 1);
  const [remark] = listFeatures().filter((f) => f.source === 'remark');
  assert.match(remark.title, /The name is not clear\. \(page\.js:1, 100\)/);
  doneOnBranch(remark.id, 'page2.js');
  answers[`POST ${R}/pull-requests/12/comments`] = {};
  assert.equal((await lookAt(t.id, { onlyAnswer: true })).answered, 1);
  assert.deepEqual(sent(`POST ${R}/pull-requests/12/comments`)[0].body.parent, { id: 100 });
  assert.equal(listTrackers().length, 1);
});

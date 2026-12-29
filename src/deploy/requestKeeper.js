import { emit, bus, pulse } from '../bus.js';
import { AGENT_IDENTITY, BASE_BRANCH, REPO_ROOT, WORK_BRANCH } from '../config.js';
import { bringThere, forgetSent, sendCommit, sentTips, THERE } from '../connect/remoteGit.js';
import { noteKeep, notePushed, requestsTo } from '../connect/trackers.js';
import { KINDS } from '../connect/trackerKinds.js';
import { noteCalled } from '../agents/plugins.js';
import { skillsInFront } from '../agents/skills.js';
import { specialist } from '../agents/specialists.js';
import { autonomyMode } from '../core/autonomy.js';
import { companyRules } from '../core/companyRules.js';
import { controller } from '../core/controller.js';
import { librariesIn, listOfLibraries } from '../core/dependencyManifests.js';
import { readerFor } from '../core/modelAssignments.js';
import { enqueueReview } from '../core/reviewQueue.js';
import { llmGate } from '../core/semaphore.js';
import { DATA_RULE, fenced } from '../core/untrusted.js';
import { getAgent, whichDb } from '../db.js';
import { notifyOnce } from '../db_iteration.js';
import { llmJson } from '../iteration/llm.js';
import { promoteToMain, whyNotRelease } from '../iteration/promote.js';
import { verifyAtCommit } from '../iteration/promoteRisk.js';
import { setAside } from '../iteration/parkWork.js';
import { log } from '../logger.js';
import { audit } from '../platform/platformDb.js';
import { signHead } from '../sandbox/signHead.js';
import { askingGitOnce, commitStaged, createSandbox, currentBranch, gitAsync, moveBranch, removeWorktree, revParse } from '../sandbox/worktree.js';
import { judge } from './autoPromote.js';
import { askBeforeRelease } from './changeRequests.js';
import { commitsBetween, recordDeployment } from './dora.js';
import { keepBrought, keepError, keepFollowed, keepSeen, keepTried, lastBrought, requestRow } from './requestDb.js';
import { solveConflicts } from './solveConflicts.js';

/**
 * WHO LOOKS AFTER THE PULL REQUEST.
 *
 * All the work of the agents is on one branch and in one pull request, and meanwhile other people merge theirs. This
 * looks at how it is there, at the other ones that are open and at what they have in common with it; brings into it what
 * is new on the main branch, settling the conflicts; merges it when nothing is against it; and brings here what was
 * merged there, also when somebody did it on the site and many commits became one.
 *
 * What a release needs here it needs there too: no rule is skipped because the button is on another site. Everything that
 * moves a branch waits for the run in progress, works on a copy, and moves nothing until the copy was checked.
 */
const lg = log.for('request');
export const KEEPER = 'pull-request-keeper';
export const MODES = Object.freeze(['look', 'bring', 'merge']);
const EVERY = 10 * 60_000;
const AGAIN = 3 * 60 * 60_000; // before trying once more what did not go, with nothing changed
const SETTLES = 45_000; //        some services answer before they have merged
const MOST_OTHERS = 20, MOST_NAMED = 5, SHOWN = 8;
const ME = ['-c', `user.name=${AGENT_IDENTITY.name}`, '-c', `user.email=${AGENT_IDENTITY.email}`];
const SIGNATURE = `Generated autonomously by ISL. Co-Authored-By: ${AGENT_IDENTITY.name} <${AGENT_IDENTITY.email}>`;

const bad = (message, status = 409) => Object.assign(new Error(message), { status });
const no = (why, more = {}) => ({ ok: false, why, ...more });
const short = (sha) => String(sha).slice(0, 8);
/** Some services say only the beginning of a commit. */
const sameCommit = (a, b) => !!a && !!b && Math.min(a.length, b.length) >= 7 && (a.startsWith(b) || b.startsWith(a));

/** The project that is open now. What is asked outside takes seconds, and another one can be opened meanwhile. */
const here = () => ({ home: whichDb(), repo: REPO_ROOT, base: BASE_BRANCH, work: WORK_BRANCH });
const still = (w) => { if (w.home !== whichDb()) throw bad('another project was opened meanwhile'); };

/* --------------------------------- what git knows --------------------------------- */

const isIn = (repo, a, b) => gitAsync(['merge-base', '--is-ancestor', a, b], repo).then(() => true, (err) => { if (err.status === 1) return false; throw err; });
const howMany = async (repo, range) => Number(await gitAsync(['rev-list', '--count', range, '--'], repo));
/** Nothing, when the two never had anything in common. */
const changedIn = (repo, base, tip) => gitAsync(['diff', '--name-only', '--no-renames', '-z', `${base}...${tip}`, '--'], repo).then((out) => out.split('\0').filter(Boolean), () => []);
/** The same for who has to decide on it: with nothing in common everything is different, and what git cannot read is an error. */
async function filesSince(repo, base, tip) {
  const from = await gitAsync(['merge-base', base, tip], repo).then((s) => s.trim(), (err) => { if (err.status === 1) return base; throw err; });
  return (await gitAsync(['diff', '--name-only', '--no-renames', '-z', from, tip, '--'], repo)).split('\0').filter(Boolean);
}
/** The files two commits change in two ways, or null when nobody can tell. Nothing is written in the project. */
const clashOf = (repo, a, b) => gitAsync(['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', a, b], repo)
  .then(() => [], (err) => (err.status === 1 ? [...new Set(err.stdout.split('\0').slice(1).filter(Boolean))] : null));

/** The libraries that two branches move to different versions. */
async function twoVersions(repo, base, ours, theirs, files) {
  const out = [];
  for (const f of files.filter((x) => listOfLibraries(x) === 'manifest' || /(?:^|\/)go\.mod$/.test(x)).slice(0, 10)) {
    const [b, o, t] = await Promise.all([base, ours, theirs].map(async (sha) => new Map(librariesIn(f, await gitAsync(['show', `${sha}:${f}`], repo).catch(() => '')).map((p) => [p.name, p.version]))));
    for (const [name, v] of o) if (t.has(name) && t.get(name) !== v && b.get(name) !== v && b.get(name) !== t.get(name)) out.push({ name, ours: String(v), theirs: String(t.get(name)) });
  }
  return out;
}

/* ------------------------------------- the look ------------------------------------- */

const NAMED = /\b(?:depends on|blocked by|requires|needs|merge after|dipende da|bloccat[ao] da|da fondere dopo)\b[^\n]{0,20}?(?:([#!])(\d+)\b|(https?:\/\/\S+?)\/(?:pull|pulls|merge_requests|pullrequest|pull-requests)\/(\d+)\b)/gi;
/** The requests this one says it needs. On GitLab and Azure DevOps `#` is a report and `!` a request. */
function namedIn(t, text) {
  const mark = ['gitlab', 'azure'].includes(t.kind) ? '!' : '#';
  return [...new Set([...String(text).matchAll(NAMED)].filter((m) => (m[1] ? m[1] === mark : decodeURIComponent(m[3]).toLowerCase().includes(t.place.toLowerCase()))).map((m) => Number(m[2] ?? m[4])))].slice(0, MOST_NAMED);
}

const FIRST = { red: 0, running: 1, green: 2 };
/** What is kept of a request. What failed comes first: the list is cut, and nothing that stops a merge may be in the part that goes. */
const kept = (r) => ({
  number: r.number, url: r.url, title: String(r.title ?? '').slice(0, 200), is: r.is, draft: r.draft, head: r.head, conflicts: r.conflicts, missing: r.missing, mergedAs: r.mergedAs ?? null, version: r.version ?? null,
  checks: [...r.checks].sort((a, b) => FIRST[a.is] - FIRST[b.is]).slice(0, 60),
});

async function look(t, w) {
  const { requests } = KINDS[t.kind];
  const known = requestRow(t.id);
  const found = await requests.find(t, { head: w.work, base: w.base });
  const number = found?.number ?? (known?.number && !known.followed ? known.number : null);
  const r = number ? await requests.state(t, number) : null;
  const listed = (await requests.others(t, { base: w.base })).filter((o) => o.number !== number && !(o.here && o.branch === w.work));
  const { all, here: copied } = await bringThere(t, [w.base, w.work, ...listed.filter((o) => o.here && o.branch).slice(0, MOST_OTHERS).map((o) => o.branch)], { repo: w.repo });
  still(w);
  const theirs = copied.get(w.base) ?? null, work = revParse(`refs/heads/${w.work}`) || null;
  const s = {
    request: r && kept(r),
    theirs, work, there: all.get(w.work) ?? null, ahead: 0, behind: 0, late: false, clash: [], others: [], waitsFor: [],
  };
  if (theirs && work) {
    s.ahead = await howMany(w.repo, `${theirs}..${work}`);
    s.behind = await howMany(w.repo, `${work}..${theirs}`);
    s.late = !(await isIn(w.repo, theirs, w.base)); // the main branch of this computer
    s.clash = s.behind ? await clashOf(w.repo, work, theirs) : [];
    const mine = new Set(await changedIn(w.repo, theirs, work));
    for (const o of listed.slice(0, MOST_OTHERS)) {
      const tip = o.here ? copied.get(o.branch) ?? null : null;
      const files = tip ? await changedIn(w.repo, theirs, tip) : await requests.files(t, o.number).catch(() => []);
      const both = files.filter((f) => mine.has(f));
      const inside = !!tip && !(await isIn(w.repo, tip, theirs)) && await isIn(w.repo, tip, work);
      if (!both.length && !inside) continue;
      // What the other one already has against the main branch is not about this one.
      const already = tip ? await clashOf(w.repo, theirs, tip) ?? [] : [];
      const clash = tip && !inside ? (await clashOf(w.repo, work, tip) ?? []).filter((f) => !already.includes(f)) : [];
      s.others.push({
        number: o.number, url: o.url, title: String(o.title ?? '').slice(0, 160), by: o.by ?? null, draft: o.draft, before: !!number && o.number < number, inside,
        shared: both.length, files: both.slice(0, SHOWN), clash: clash.slice(0, SHOWN), libraries: tip ? (await twoVersions(w.repo, theirs, work, tip, both)).slice(0, SHOWN) : [],
      });
    }
  }
  for (const n of r?.is === 'open' ? namedIn(t, `${r.title}\n${r.text}`) : []) {
    if (n === number) continue;
    // One that is not a request, or that this token does not see, stops nothing.
    const it = listed.find((o) => o.number === n) ?? await requests.state(t, n).then((x) => (x.is === 'open' ? x : null), () => null);
    if (it) s.waitsFor.push({ number: n, url: it.url, title: String(it.title ?? '').slice(0, 160) });
  }
  still(w);
  const sameOne = known?.number === number;
  keepSeen(t.id, { number: number ?? known?.number, state: r?.is ?? known?.state, followed: number ? sameOne && known.followed : known?.followed, seen: s });
  return { ...s, branches: all };
}

/** Why it cannot be merged there, each reason in a sentence. */
export function against(s) {
  const r = s?.request;
  if (r?.is !== 'open') return ['there is no open pull request'];
  const names = (is) => r.checks.filter((c) => c.is === is).map((c) => c.name);
  const [red, running] = [names('red'), names('running')];
  const listed = (l) => `${l.slice(0, 5).join(', ')}${l.length > 5 ? ', …' : ''}`;
  return [
    r.draft && 'it is still a draft',
    !sameCommit(r.head, s.work) && 'the branch there is not the one of this computer: send it first',
    s.behind > 0 && 'the main branch there has something new: bring it in first',
    !s.behind && r.conflicts === true && 'the service says that it has conflicts',
    red.length && `some checks failed: ${listed(red)}`,
    running.length && `some checks are still running: ${listed(running)}`,
    r.missing,
    ...s.waitsFor.map((o) => `it says that it needs number ${o.number}, which is still open`),
    ...s.others.filter((o) => o.inside).map((o) => `it holds the work of number ${o.number} too, which is still open`),
  ].filter(Boolean);
}

/**
 * Somebody merged it on the site, and nobody asked for it to arrive here: then every change of the agents in it has to be
 * one that may go out alone, as in a merge. @returns {string|null} why a person has to say so
 */
async function needsSomeone(w, theirs, tips, made = null) {
  if (companyRules().personReleases) return 'the company wants a person to make every release';
  const arrives = commitsBetween(revParse(w.base), theirs);
  if (!arrives.length) return UNREAD;
  // On the main branch people have commits of their own. On the branch of the agents every one has to be judged.
  const commits = arrives.filter((c) => c.byIsl && c.sha !== made);
  for (const tip of tips) {
    const own = commitsBetween(await beforeIt(w, theirs, tip, made), tip);
    if (!own.length && !(await isIn(w.repo, tip, w.base))) return UNREAD;
    commits.push(...own);
  }
  still(w);
  return askingGitOnce(() => { for (const c of commits) { const v = judge(c); if (!v.ok) return `${short(c.sha)}: ${v.reason}`; } return null; });
}
const UNREAD = 'what changed there could not be read';
/** The main branch as it was before `tip` went into it: from there to `tip` there is only the work of the agents. */
async function beforeIt(w, theirs, tip, made) {
  if (made) return revParse(`${made}^`);
  if (!(await isIn(w.repo, tip, theirs))) return theirs;
  const main = (await gitAsync(['rev-list', '--first-parent', '--reverse', `${w.base}..${theirs}`, '--'], w.repo)).split('\n').filter(Boolean);
  for (const c of main) if (await isIn(w.repo, tip, c)) return revParse(`${c}^`);
  return revParse(w.base);
}

/** What more it takes to merge it without a person. */
async function notByItself(w, s) {
  if (companyRules().personReleases) return ['the company wants a person to make every release'];
  const auto = autonomyMode();
  if (auto.mode === 'stabilize') return [auto.reason];
  const commits = (await gitAsync(['log', '--reverse', '--format=%H%x1f%s', `${s.theirs}..${s.work}`, '--'], w.repo)).split('\n').filter(Boolean).map((l) => { const [sha, title] = l.split('\x1f'); return { sha, title }; });
  still(w);
  const first = askingGitOnce(() => { for (const c of commits) { const v = judge(c); if (!v.ok) return `${short(c.sha)}: ${v.reason}`; } return null; });
  return [
    first,
    ...s.others.filter((o) => o.before && !o.draft && o.clash.length).map((o) => `number ${o.number} was opened before and changes the same lines: a person says which one goes first`),
  ].filter(Boolean);
}

/* --------------------------------- the two sides, joined --------------------------------- */

const PLACES = {
  type: 'object', required: ['places'],
  properties: { places: { type: 'array', items: { type: 'object', required: ['n', 'sure', 'why', 'lines'], properties: { n: { type: 'integer' }, sure: { type: 'boolean' }, why: { type: 'string' }, lines: { type: 'string' } } } } },
};
const ORDER = `Two branches of this project changed the same lines, and git cannot join them. For each place you get what was there before, what OUR branch made of it and what the MAIN branch made of it, with some lines around it.

For each place answer with:
- "n": its number;
- "lines": what has to be there, whole and ready to use: only the lines of that place, without the ones before and after it, with their indentation. Both intentions have to survive: what one side added and what the other side changed. If one side removed something on purpose, it stays removed;
- "why": in one sentence, how the two intentions live together;
- "sure": false when they contradict each other, or when you would have to guess. Then a person decides, and that is a good answer: a wrong line here takes away the work of somebody.

Do not improve anything, do not rename anything, do not write marks of conflict.`;

/** The agent that decides where no rule does, or null when it is switched off. */
function keeper(w, s, signal) {
  if (!getAgent(KEEPER)?.enabled) return null;
  const { model } = readerFor(KEEPER, 'review', []);
  const system = [specialist(KEEPER)?.text, skillsInFront(KEEPER), ORDER, DATA_RULE].filter(Boolean).join('\n\n');
  const said = async (from, to, file) => (await gitAsync(['log', '-6', '--format=- %s', `${from}..${to}`, '--', file], w.repo).catch(() => '')).trim() || '- (nothing)';
  return async ({ file, places, wrong }) => {
    const user = [
      `FILE: ${file}`,
      `WHAT OUR BRANCH DID IN IT\n${fenced(await said(s.theirs, s.work, file))}`,
      `WHAT THE MAIN BRANCH DID IN IT\n${fenced(await said(s.work, s.theirs, file))}`,
      ...places.map((p) => `PLACE ${p.n}\nthe lines before it:\n${fenced(p.before)}\nas it was:\n${fenced(p.base)}\nOUR branch:\n${fenced(p.ours)}\nthe MAIN branch:\n${fenced(p.theirs)}\nthe lines after it:\n${fenced(p.after)}`),
      wrong && `What you answered before does not compile:\n${fenced(wrong)}`,
    ].filter(Boolean).join('\n\n');
    try {
      const { data } = await llmGate.run(() => llmJson({ system, user, model, purpose: 'implement', temperature: 0.1, schema: PLACES, signal }), signal, model);
      return Array.isArray(data?.places) ? data.places : null;
    } catch (err) {
      if (signal?.aborted) throw err;
      return places.map((p) => ({ n: p.n, sure: false, why: `no model answered (${err.message})` }));
    }
  };
}

/** Tests take minutes in silence, and who watches the runs stops the ones that say nothing. */
async function patiently(job) {
  const beat = setInterval(pulse, 20_000);
  try { return await job(); } finally { clearInterval(beat); }
}

/** Whether something works less than it did on the main branch there. @returns {Promise<string|null>} */
async function worse(sha, theirs, signal) {
  const now = await patiently(() => verifyAtCommit(sha, { signal }));
  if (now.ok) return null;
  if (now.error) return now.error;
  const before = await patiently(() => verifyAtCommit(theirs, { signal }));
  const key = (x) => `${x.dir}\0${x.id}`;
  const red = (v) => (v.suites ?? []).filter((x) => !x.ok && !x.skipped).map(key);
  const already = new Set(red(before));
  return red(now).some((k) => !already.has(k)) || (!now.boots.ok && before.boots?.ok) ? `together they do not work: ${now.summary}` : null;
}

/** One commit that holds both sides, checked. No branch moves. */
async function joined(w, s, { signal }) {
  const dir = await createSandbox([], s.work);
  try {
    still(w);
    await gitAsync([...ME, 'merge', '--no-ff', '--no-commit', '--no-verify', s.theirs], dir).catch(async (err) => {
      if (err.status !== 1 || !(await gitAsync(['ls-files', '-u'], dir))) throw new Error(`git could not join them: ${String(err.stderr || err.message).split('\n')[0]}`);
    });
    const { solved, left } = await solveConflicts(dir, { ask: keeper(w, s, signal), signal });
    if (left.length) return no('the same lines changed on both sides, and a person has to choose', { left, solved });
    const lines = solved.map((x) => `- ${x.file}: ${x.how}`);
    const sha = await commitStaged(dir, [`Joins what is new on ${w.base}: ${s.behind} commit(s)`, lines.length && `Changed on both sides:\n${lines.join('\n')}`, SIGNATURE].filter(Boolean).join('\n\n'));
    const why = await worse(sha, s.theirs, signal);
    return why ? no(why, { solved }) : { ok: true, sha, solved };
  } finally { await removeWorktree(dir); }
}

/** The branch of the agents moves to what was joined, and it is written who decided what. */
function take(w, s, { sha, solved }, by) {
  still(w);
  moveBranch(w.work, sha, s.work);
  keepBrought({ sha, theirs: s.theirs, person: by, solved });
  const chosen = solved.filter((x) => x.by === 'model');
  if (chosen.length) {
    enqueueReview({
      agent: KEEPER, title: `Joins what is new on ${w.base}: ${chosen.length} file(s) changed on both sides`, commitSha: sha, filesChanged: solved.length, files: solved.map((x) => x.file),
      toSee: 'an agent chose between lines changed on both sides: somebody has to look at them',
    });
  }
  audit('request.brought_in', { actor: by ?? 'isl', target: short(sha), detail: { from: short(s.theirs), commits: s.behind, solved: solved.length, byModel: chosen.length } });
}

/**
 * The main branch of this computer goes where the one there is, unless something of a person is in the way.
 *
 * Work of the agents can be in there without saying so: merged on the site as one commit, before ISL ever saw the request.
 * So it always takes the right to release and the rules of a release, and where the same files changed on both sides what
 * the agents have not released yet is judged too: as it is now, as it is there and as it was sent, which can be three things.
 */
async function followBase(w, theirs, onTheirs, { by, alone, mayRelease }) {
  if (await isIn(w.repo, theirs, w.base)) {
    await forgetSent(w.repo, { but: onTheirs }); // everything there is has been taken, and only what is on the branch there can still come
    return null;
  }
  if (!(await isIn(w.repo, w.base, theirs))) return `${w.base} here has commits that are not there`;
  if (!mayRelease) return 'moving it takes the right to release';
  const there = await filesSince(w.repo, w.base, theirs);
  const tips = [];
  for (const sha of new Set([w.work, onTheirs, ...await sentTips(w.repo)].filter(Boolean).map((r) => revParse(`${r}^{commit}`)))) {
    if (!sha) return UNREAD;
    if ((await filesSince(w.repo, w.base, sha)).some((f) => there.includes(f))) tips.push(sha);
  }
  still(w);
  if (currentBranch() !== w.base) return `${w.base} is not the branch you have open`;
  const commits = commitsBetween(revParse(w.base), theirs);
  if (!commits.length) return UNREAD;
  const hold = whyNotRelease(theirs, { by });
  if (hold) return hold;
  let unsaid = null;
  for (const tip of tips) unsaid ??= whyNotRelease(tip, { by });
  if (alone) unsaid ??= await needsSomeone(w, theirs, tips);
  if (unsaid) return `it changes files the agents changed too, and their work cannot go out: ${unsaid}`;
  if (commits.some((c) => c.byIsl)) {
    try { promoteToMain(theirs, { from: `${THERE}${w.base}`, by }); return null; } catch (err) { return err.message; }
  }
  return gitAsync(['merge', '--ff-only', '--quiet', theirs], w.repo).then(() => null, () => 'files you have edited are in the way');
}

/** @returns {Promise<boolean>} whether something was sent */
async function send(t, w, sha, branches) {
  const there = branches.get(w.work) ?? null;
  if (!t.push || !sha || there === sha) return false;
  await sendCommit(t, sha, w.work, { was: there ? t.pushed : null, repo: w.repo });
  still(w);
  notePushed(t.id, sha);
  return true;
}

async function bring(t, w, { by, alone, mayRelease, signal }) {
  const s = await look(t, w);
  const main = () => followBase(w, s.theirs, s.there, { by, alone, mayRelease }).catch((err) => err.message); // it stays where it is
  if (!s.theirs || !s.work) return no(`there is no ${s.theirs ? w.work : w.base} branch ${s.theirs ? 'here' : 'there'} yet`);
  if (s.request?.is === 'merged' && !requestRow(t.id).followed) {
    // Asked again here: it can have been merged there after the page was read.
    if (!mayRelease) return no('it was merged there, and bringing it here is a release: your role in this project does not allow it');
    return follow(t, w, s, { by, alone, signal });
  }
  if (!s.behind) {
    const was = revParse(w.base), note = s.late ? await main() : null;
    return { ok: true, nothing: revParse(w.base) === was, note, sent: await send(t, w, s.work, s.branches) };
  }
  let solved = [], sha = s.theirs;
  if (s.ahead) {
    const j = await joined(w, s, { signal });
    if (!j.ok) return j;
    signal?.throwIfAborted();
    take(w, s, j, by);
    ({ sha, solved } = j);
  } else moveBranch(w.work, s.theirs, s.work); // nothing of the agents is waiting: they go on from there
  const note = await main();
  const sent = s.ahead ? await send(t, w, sha, s.branches) : false;
  return { ok: true, sha: short(sha), brought: s.behind, solved, note, sent };
}

/* ------------------------------------- the merge ------------------------------------- */

async function settled(t, number, signal) {
  const until = Date.now() + SETTLES;
  for (;;) {
    const r = await KINDS[t.kind].requests.state(t, number);
    if (r.is === 'merged') return true;
    if (r.is === 'closed' || Date.now() > until) return false;
    signal?.throwIfAborted();
    await new Promise((done) => { setTimeout(done, 1500); });
  }
}

async function merge(t, w, { by, alone = false, signal }) {
  const s = await look(t, w);
  const reasons = against(s);
  if (alone && !reasons.length) reasons.push(...await notByItself(w, s));
  if (reasons.length) return no(`not merged: ${reasons[0]}`, { reasons });
  await askBeforeRelease();
  still(w);
  const hold = whyNotRelease(s.work, { by });
  if (hold) return no(`not merged: ${hold}`);
  // Where nobody checks it there, it is checked here. A person can decide without.
  if (alone && !s.request.checks.length) {
    const v = await patiently(() => verifyAtCommit(s.work, { signal }));
    if (!v.ok || v.nothingChecked) return no(`not merged: ${v.summary ?? v.error}`);
  }
  const { name, requests } = KINDS[t.kind];
  const { number } = s.request;
  const now = await requests.state(t, number); // the last word before it: not every service can be told which commit is meant
  still(w);
  if (now.is !== 'open' || !sameCommit(now.head, s.work)) return no('not merged: it changed there a moment ago, look again');
  const [late] = against({ ...s, request: kept(now) });
  if (late) return no(`not merged: ${late}`);
  try { await requests.merge(t, number, { sha: s.work, version: now.version }); } catch (err) {
    // A line that drops says nothing of what happened there.
    const after = err.http ? null : await requests.state(t, number).catch(() => null);
    if (after?.is !== 'merged') return no(`${name} did not merge it: ${err.said ?? err.message}`);
  }
  audit('request.merged', { actor: by ?? 'isl', target: String(number), detail: { commit: short(s.work), place: t.place, alone } });
  if (!(await settled(t, number, signal))) return no(`${name} accepted it and has not merged it yet: look again in a moment`);
  still(w);
  const got = await follow(t, w, await look(t, w), { by, alone, signal });
  return got.ok ? { ...got, merged: number } : { ...got, merged: number, ok: false };
}

/** The commits that were not in what was merged, put on top of the main branch there. */
async function replayed(w, s, commits, signal) {
  const dir = await createSandbox([], s.theirs);
  try {
    for (const sha of commits) {
      const before = (await gitAsync(['rev-parse', 'HEAD'], dir)).trim();
      try { await gitAsync([...ME, 'cherry-pick', sha], dir); } catch {
        const open = await gitAsync(['ls-files', '-u'], dir), left = await gitAsync(['diff', '--cached', '--name-only'], dir);
        if (open || left) return no(`${short(sha)} does not apply on the main branch there: a person has to bring it`);
        await gitAsync(['cherry-pick', '--skip'], dir); // it is there already
      }
      signHead(dir, before);
    }
    const sha = (await gitAsync(['rev-parse', 'HEAD'], dir)).trim();
    const why = sha === s.theirs ? null : await worse(sha, s.theirs, signal);
    return why ? no(why) : { ok: true, sha };
  } finally { await removeWorktree(dir); }
}

/** What was merged there arrives here: it is a release, with the rules of a release. */
async function follow(t, w, s, { by, alone, signal }) {
  const r = s.request;
  const known = (sha) => (/^[0-9a-f]{7,64}$/i.test(sha || '') && revParse(`${sha}^{commit}`)) || null;
  const [head, made] = [known(r.head), known(r.mergedAs)];
  const notHere = (why) => no(`it was merged there, and not here: ${why}`);
  if (!s.theirs || !head) return notHere('what was merged is not the work of this computer');
  const whole = await isIn(w.repo, head, s.theirs);
  if (!whole && !(made && await isIn(w.repo, made, s.theirs))) return notHere('the main branch there does not show it yet, look again in a moment');
  still(w);

  const isOut = await isIn(w.repo, s.theirs, w.base); // somebody pulled it by hand
  const mine = await isIn(w.repo, head, s.work);
  const holds = isOut ? null : whyNotRelease(s.theirs, { by }) ?? (whole ? null : whyNotRelease(head, { by })) ?? (alone ? await needsSomeone(w, s.theirs, [head], whole ? null : made) : null); // in one commit nobody can tell the runs apart: they are judged where they were made
  if (holds) return notHere(holds);

  let next = null, carries = null;
  if (whole) {
    if (await isIn(w.repo, s.work, s.theirs)) next = s.theirs;
    else {
      const j = await joined(w, s, { signal });
      if (!j.ok) return { ...j, why: `it was merged there, and not here: ${j.why}` };
      take(w, s, j, by);
    }
  } else {
    // Many commits became one there. The runs stay tied to that one, and what is newer goes on top of it.
    const from = (await gitAsync(['merge-base', head, `${made}^`], w.repo)).trim();
    carries = { sha: made, commits: commitsBetween(from, head) };
    const newer = mine ? (await gitAsync(['rev-list', '--reverse', '--no-merges', `${head}..${s.work}`, '--'], w.repo)).split('\n').filter(Boolean) : [];
    const p = newer.length ? await replayed(w, s, newer, signal) : { ok: true, sha: s.theirs };
    if (!p.ok) return { ...p, why: `it was merged there, and not here: ${p.why}` };
    if (mine || await isIn(w.repo, s.work, s.theirs)) next = p.sha;
  }
  still(w);
  if (!isOut) {
    try { promoteToMain(s.theirs, { from: `${THERE}${w.base}`, by, carries }); } catch (err) { return notHere(err.message); }
  } else if (carries) recordDeployment({ from: revParse(`${made}^`), to: made, carries });
  let aside = null;
  if (next && next !== s.work) {
    if (!whole) aside = setAside(w.work, s.work); // the commits as the runs made them stay where they can be found
    moveBranch(w.work, next, s.work);
  }
  keepFollowed(t.id);
  await forgetSent(w.repo, { into: head });
  audit('request.followed', { actor: by ?? 'isl', target: String(r.number), detail: { main: short(s.theirs), oneCommit: !whole, aside } });
  return { ok: true, sha: short(s.theirs), number: r.number, aside };
}

/** The first text of a request, when no run opened it. */
async function open(t, w, { by }) {
  const s = await look(t, w);
  if (s.request?.is === 'open') return { ok: true, number: s.request.number, url: s.request.url, known: true };
  if (s.request?.is === 'merged' && !requestRow(t.id).followed) return no('the last one was merged there: bring it here first');
  if (!s.theirs) return no(`there is no ${w.base} branch there yet`);
  if (!s.ahead) return no('the agents have nothing new to ask for');
  const sent = await send(t, w, s.work, s.branches);
  if (!sent && !s.there) return no('the branch of the agents is not there: send it, or let ISL send it, in the connections of the project');
  const titles = (await gitAsync(['log', '--no-merges', '--reverse', '--format=%h %s', `${s.theirs}..${s.work}`, '--'], w.repo)).split('\n').filter(Boolean);
  const plain = (l) => l.replace(/^\w+ (?:\[ai-iter#\d+\] )?/, '');
  const near = s.others.filter((o) => o.clash.length).map((o) => `- ${o.title} (${o.url}): ${o.clash.join(', ')}`);
  const made = await KINDS[t.kind].requests.open(t, {
    title: `[ISL] ${titles.length === 1 ? plain(titles[0]) : `${titles.length} changes: ${plain(titles[0] ?? '')}`}`.slice(0, 120),
    body: [`The work of the agents of **ISL** that is not on \`${w.base}\` yet: ${titles.length} commit(s).`, titles.slice(0, 60).map((l) => `- ${l}`).join('\n'), titles.length > 60 && `And ${titles.length - 60} more.`, near.length && `### Other open requests that change the same lines\n${near.join('\n')}`].filter(Boolean).join('\n\n'),
    head: w.work, base: w.base,
  });
  still(w);
  audit('request.opened', { actor: by ?? 'isl', target: String(made.number), detail: { place: t.place, commits: titles.length } });
  return { ok: true, number: made.number, url: made.url };
}

/* ----------------------------------- who asks for it ----------------------------------- */

const connected = () => { const t = requestsTo(); if (!t) throw bad('No connection of this project opens pull requests.'); return t; };

let turn = Promise.resolve();
/** One thing at a time: they read and write the same branches. */
const inTurn = (job) => { const mine = turn.then(job); turn = mine.catch(() => {}); return mine; };

/** Reads how things are there. It changes nothing, here or there. */
export const lookAtRequest = () => inTurn(async () => {
  const w = here(), t = connected();
  try { await look(t, w); } catch (err) { if (w.home === whichDb()) keepError(t.id, err.message); throw err; } finally { if (w.home === whichDb()) emit('request.seen', {}); }
  return requestNow();
});

const JOBS = { bring: [bring, 'bringing the main branch in'], merge: [merge, 'merging the pull request'], open: [open, 'opening the pull request'] };
/** What moves a branch, with no run at work. */
async function doIt(what, { by = null, alone = false, mayRelease = false } = {}) {
  const [job, label] = JOBS[what];
  const t = connected(), w = here();
  const got = await inTurn(() => { still(w); return controller.aside((signal) => job(t, w, { by, alone, mayRelease, signal }), label); });
  if (got.busy) throw bad('a run is in progress and works on this branch — wait for it to end, or stop it, then try again');
  const said = got.error ? no(got.error) : got;
  if (w.home !== whichDb()) return said;
  if (what !== 'open') noteCalled(KEEPER, said.ok ? 1 : 0);
  const s = requestRow(t.id)?.seen;
  keepTried(t.id, said.ok ? null : { what, key: keyOf(s), why: said.why, left: said.left?.slice(0, 20) ?? [], at: Date.now() });
  if (said.ok) await inTurn(() => look(t, w)).catch((err) => lg.warn(err.message)); // as it is now
  emit('request.changed', { what, ok: said.ok });
  lg[said.ok ? 'info' : 'warn'](`${what}: ${said.ok ? 'done' : said.why}`);
  return said;
}
const keyOf = (s) => [s?.work, s?.theirs, s?.request?.number, s?.request?.is].join(':');

export const bringIn = (who) => doIt('bring', who);
export const mergeRequest = (who) => doIt('merge', who);
export const openRequest = (who) => doIt('open', who);
/** Whether bringing in would also take the release that was made there. */
export const waitsToArrive = () => { const t = requestsTo(); const r = t && requestRow(t.id); return r?.state === 'merged' && !r.followed; };

export function setKeep(mode, by) {
  if (!MODES.includes(mode)) throw bad('Choose what ISL does with the pull request.', 400);
  const t = connected();
  if (!t.id) throw bad('This connection is written in the environment of ISL: add it to the connections of the project to choose.');
  noteKeep(t.id, mode);
  keepTried(t.id, null);
  audit('request.mode', { actor: by, target: mode, detail: { place: t.place } });
  emit('request.changed', { what: 'mode', ok: true });
  return { keep: mode };
}

/** What the page shows. */
export function requestNow() {
  let t;
  try { t = requestsTo(); } catch (err) { return { connected: null, error: err.message }; }
  if (!t) return { connected: null, error: null };
  const row = requestRow(t.id), s = row?.seen ?? null;
  const open = s?.request?.is === 'open';
  return {
    connected: { kind: t.kind, name: KINDS[t.kind].name, place: t.place, push: !!t.push, chosen: !!t.id },
    keep: t.keep ?? 'look', companyWantsAPerson: !!companyRules().personReleases, agent: !!getAgent(KEEPER)?.enabled, base: BASE_BRANCH,
    request: s?.request ? { ...s.request, version: undefined, arrived: !!row.followed } : null,
    ahead: s?.ahead ?? 0, behind: s?.behind ?? 0, late: !!s?.late, clash: s?.clash ?? [], others: s?.others ?? [], waitsFor: s?.waitsFor ?? [],
    against: open ? against(s) : [], hold: open ? askingGitOnce(() => whyNotRelease(WORK_BRANCH)) : null,
    stale: !!s && s.work !== revParse(`refs/heads/${WORK_BRANCH}`),
    tried: row?.tried ? { what: row.tried.what, why: row.tried.why, left: row.tried.left ?? [], at: row.tried.at } : null, last: lastBrought(), lookedAt: row?.lookedAt ?? null, error: row?.error ?? null,
  };
}

/** Why a person has to look at it, for the list of what waits. */
export function requestNeeds() {
  const n = requestNow();
  if (!n.connected || !n.request) return null;
  const red = n.request.checks.filter((c) => c.is === 'red');
  const why = n.tried?.why ?? (n.request.is === 'merged' && !n.request.arrived && n.keep === 'look' ? 'it was merged there, and not here yet' : null)
    ?? (n.request.is === 'open' && n.clash?.length ? 'the same lines changed on the main branch there' : null)
    ?? (n.request.is === 'open' && red.length ? against({ ...n, request: { ...n.request, checks: red, missing: null, draft: false, head: 'x'.repeat(8) }, work: 'x'.repeat(8), behind: 0, others: [], waitsFor: [] })[0] : null);
  return why && { number: n.request.number, why, at: n.tried?.at ?? n.lookedAt };
}

/** One round, by the clock: a look, and what was allowed. */
export async function keepRequest() {
  let t;
  try { t = requestsTo(); } catch { return null; } // the page of the connections says why
  if (!t) return null;
  const n = await lookAtRequest();
  if (!t.id || n.keep === 'look' || autonomyMode().mode === 'stabilize') return n;
  const { seen: s, tried, followed } = requestRow(t.id);
  const r = s.request;
  const what = (r?.is === 'merged' && !followed) || s.behind || (r?.is === 'open' && t.push && !sameCommit(r.head, s.work)) ? 'bring'
    : n.keep === 'merge' && r?.is === 'open' && !n.companyWantsAPerson && !n.against.length && !n.hold && !(await notByItself(here(), s)).length ? 'merge' : null;
  if (!what || (tried?.key === keyOf(s) && tried.what === what && Date.now() - tried.at < AGAIN)) return n;
  const got = await doIt(what, { alone: true, mayRelease: true }); // whoever chose the mode has the right to release
  if (!got.ok) notifyOnce({ windowMs: 24 * 60 * 60_000, kind: 'promotion', severity: 'warn', title: 'The pull request needs a person', body: got.why, link: 'deploy' });
  return got;
}

let wired = false;
export function wireRequests() {
  if (wired) return false;
  wired = true;
  const round = () => keepRequest().catch((err) => lg.warn(err.message));
  bus.on('event', (e) => { if (e.type === 'iteration.finished') setTimeout(round, 3000).unref(); }); // between a run and the next
  setInterval(round, EVERY).unref();
  return true;
}

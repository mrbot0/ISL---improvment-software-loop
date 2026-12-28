import { bringAnswers } from '../context/contextDb.js';
import { keepTracker, listTrackers } from '../connect/trackers.js';
import { getSetting } from '../db.js';
import { addFeature, setFeatureStatus } from '../db_iteration.js';
import { setGoal } from '../iteration/goal.js';
import { log } from '../logger.js';
import { askEverybody, deskClosed } from '../research/desk.js';
import { audit, pdb } from './platformDb.js';
import { KINDS } from './projectQuestions.js';
import { unseal } from './secretBox.js';

/**
 * WHAT A PROJECT HAS TO BECOME, ASKED WHEN IT IS ADDED.
 *
 * A software that does not exist yet has no code to read, and one that exists does not say what its people want of it.
 * So whoever adds a project says which of the two it is and answers a few questions. The answers wait here until the
 * project is opened for the first time, because its database is only made then; from that moment they are where
 * everybody looks for them: with the questions of ISL (who plans, writes and reviews reads them, and they can be
 * corrected), in the objective, and in the backlog.
 */
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const LONGEST = 1500, MOST_LINES = 30;
const isKind = (kind) => Object.hasOwn(KINDS, kind);
export const linesOf = (text) => String(text || '').split('\n').map((l) => l.replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);

/** What came from the form, as it is kept. @returns {{answers: object, look: boolean}} @throws 400 that says what to correct */
export function checkedBrief(kind, { answers = {}, look = false } = {}) {
  if (!isKind(kind)) throw bad('Say whether this is a new software or one that exists already.');
  const kept = {};
  for (const q of KINDS[kind]) {
    const said = String(answers?.[q.id] ?? '').replace(/\r\n?/g, '\n').trim();
    if (!said) { if (q.needed) throw bad(`This question needs an answer: “${q.question}”`); continue; }
    if (said.length > LONGEST) throw bad(`Keep each answer under ${LONGEST} characters: every agent reads it, every time.`);
    if (q.choices && !q.choices.includes(said)) throw bad(`Choose one of the answers to: “${q.question}”`);
    if (q.lines && linesOf(said).length > MOST_LINES) throw bad(`Write at most ${MOST_LINES} things for each question: the others can go in the backlog later.`);
    kept[q.id] = said;
  }
  return { answers: kept, look: look === true };
}

const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/** Nothing can be built before there is something to build on: the foundations first, then every other thing. */
function firstVersion(name, a) {
  const whole = addFeature({ title: cut(`The first version of ${name}`, 160), description: a.what, source: 'operator', priority: 95 });
  setFeatureStatus(whole, 'split');
  addFeature({
    title: cut(`Lay the foundations of ${name}`, 160), source: 'operator', priority: 95, parentId: whole, stage: 1,
    description: [
      `There is no code yet. What it has to do: ${a.what}`,
      a.form && `What it is: ${a.form}.`,
      a.stack ? `Asked for: ${a.stack}` : 'Nobody said which language and framework: choose the simplest that fits and is maintained, and write why in the README.',
      a.runs && `It will run on: ${a.runs}`,
      'Make the least that starts and is tested: the manifest, the folders, an entry point that starts, one test that passes, and in the README how to start it and how to test it. None of its features yet: each of them comes after, by itself.',
    ].filter(Boolean).join('\n'),
  });
  const things = linesOf(a.first);
  (things.length ? things : [`Make ${name} do the main thing it is for`]).forEach((line, i) => addFeature({
    title: cut(line, 160), source: 'operator', priority: Math.max(60, 90 - i), parentId: whole, stage: 2,
    description: `${line}\nIt is part of the first version. What the whole software has to do: ${a.what}`,
  }));
  return 2 + Math.max(1, things.length);
}

function whatToImprove(a) {
  const add = (text, priority, about) => linesOf(text).map((line, i) => addFeature({ title: cut(line, 160), description: `${line}\n${about}`, source: 'operator', priority: Math.max(50, priority - i) }));
  return add(a.wrong, 88, 'It goes wrong today, says who added the project: find the cause before correcting it.').length
    + add(a.missing, 78, 'It is missing today, says who added the project.').length;
}

/** What the four who look online are asked. */
const toLookFor = (kind, a) => cut(flat((kind === 'existing' ? [
  `We are improving a software that people use already. What has to get better: ${a.better}`,
  a.what && `What it is: ${a.what}`, a.missing && `What is missing: ${linesOf(a.missing).join('; ')}.`,
  'What do similar ones do, which ways of doing it are recommended today, and which mistakes do people regret?',
] : [
  `We are about to build ${a.form && a.form !== 'Something else' ? a.form.replace(/^A/, 'a') : 'a software'} from nothing.`,
  a.stack ? `With: ${a.stack}.` : 'Which language, framework and tools are recommended today for it?',
  'What do similar ones do, what does everybody expect from it, and which mistakes do people regret?',
  a.like && `Similar to: ${a.like}.`, `What it has to do: ${a.what}`,
]).filter(Boolean).join(' ')), 1100);

/** The repository online the project was added with: from now on it is one of its connections, like any other. */
function connect(remote, project) {
  if (!remote || listTrackers().some((t) => t.kind === remote.kind && t.site === remote.site && t.place === remote.place)) return;
  const token = unseal(remote.token);
  if (!token) { log.warn('project', `the token of ${remote.place} cannot be read: connect it again from the rules`); return; }
  const t = keepTracker({ ...remote, token });
  audit('tracker.added', { actor: project.createdBy || 'system', target: String(t.id), detail: { kind: t.kind, place: t.place, requests: t.requests, push: t.push } });
}

/**
 * The project was just opened: if its answers are still waiting, they go where they are read. Doing it twice changes
 * nothing, so a program that stops in the middle finishes the next time.
 */
export function useBrief(project) {
  const row = pdb.prepare('SELECT kind, brief FROM projects WHERE id = ?').get(project.id);
  if (!row?.brief || !isKind(row.kind)) return null;
  const { answers: a, look, remote } = JSON.parse(row.brief);
  bringAnswers(KINDS[row.kind].filter((q) => a[q.id]).map((q) => ({ question: q.question, answer: a[q.id] })));
  const entries = row.kind === 'new' ? firstVersion(project.name, a) : whatToImprove(a);
  if (!getSetting('projectGoal', null)) setGoal({ text: cut(flat(row.kind === 'new' ? a.what : a.better), 400) });
  connect(remote, project);
  pdb.prepare('UPDATE projects SET brief = NULL WHERE id = ?').run(project.id);
  let asked = 0;
  if (look) {
    const closed = deskClosed();
    if (closed) log.info('project', `nobody looks online for ${project.id}: ${closed}`);
    else asked = askEverybody({ question: toLookFor(row.kind, a), by: 'operator' }).length;
  }
  return { entries, asked };
}

import { bus, emit } from '../bus.js';
import { noteCalled } from '../agents/plugins.js';
import { skillsInFront } from '../agents/skills.js';
import { customAgents, specialist } from '../agents/specialists.js';
import { suits } from '../agents/teamWork.js';
import { invalidateKnowledgeIndex } from '../context/knowledgeIndex.js';
import { egressPolicy } from '../core/egress.js';
import { readerFor } from '../core/modelAssignments.js';
import { likeness, wordsOf } from '../core/similar.js';
import { getAgent, getSetting, setSetting, whichDb } from '../db.js';
import { matchesAny } from '../glob.js';
import { log } from '../logger.js';
import { lookOnline } from './look.js';
import { beginNote, closeNote, openNote, readNote, sameQuestion } from './notes.js';
import { ofField } from '../core/ofField.js';

/**
 * THE DESK OF THOSE WHO LOOK ONLINE.
 *
 * Four agents know how to look, each for a kind of thing. Whoever has a doubt leaves the question here: it goes to the
 * one who knows that kind of thing best among those who are free, to any other that is free, and waits when none is.
 * Who writes code waits for the answer, so its questions go before those a person left to be read later.
 */
const lg = log.for('research');
const KEY = 'research.agentsMayAsk';
const LONGEST = { quick: 8 * 60_000, deep: 25 * 60_000 };
const WAITS_AT_MOST = 40;
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

const working = new Map(); // agent → the question it has
let waiting = [];

export const researchers = () => customAgents().filter((a) => a.enabled && a.role === 'researches');
/** Why nobody can look, or null. */
export function deskClosed() {
  if (!egressPolicy().webSearch) return 'searching the web is switched off in the rules of this project';
  if (!researchers().length) return 'no agent that looks online is switched on';
  return null;
}
export const agentsMayAsk = () => getSetting(KEY, true) !== false;
export const letAgentsAsk = (on) => { setSetting(KEY, on === true); return agentsMayAsk(); };
export const deskOpenToAgents = () => { try { return agentsMayAsk() && !deskClosed(); } catch { return false; } };

/** Who takes a question: of those who are free, who is called for what it is about; then who has worked least. */
export function whoTakes(question, free) {
  const work = { files: [], text: question };
  return free.map((a) => ({ a, n: suits(a.calledFor, work, matchesAny) }))
    .sort((x, y) => y.n - x.n || (x.a.called?.times || 0) - (y.a.called?.times || 0) || x.a.id.localeCompare(y.a.id))[0]?.a ?? null;
}

function next() {
  waiting.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.id - b.id);
  for (const job of [...waiting]) {
    const free = researchers().filter((a) => !working.has(a.id) && (!job.to || a.id === job.to));
    const who = whoTakes(`${job.question} ${job.why ?? ''}`, free);
    if (!who) continue;
    waiting = waiting.filter((j) => j !== job);
    working.set(who.id, job);
    begin(job, who);
  }
}

async function begin(job, who) {
  const here = () => job.home === whichDb();
  const say = (doing) => { job.doing = doing; if (here()) emit('research.step', { noteId: job.id, agentId: who.id, agentName: who.name, doing, iterationId: job.iterationId }); };
  const limit = AbortSignal.timeout(LONGEST[job.depth]);
  let answer;
  try {
    job.agent = who.id;
    job.since = Date.now();
    beginNote(job.id, who.id);
    say('searching');
    const { model } = readerFor(who.id, 'research');
    answer = await job.look({ question: job.question, why: job.why, depth: job.depth, persona: [specialist(who.id)?.text, skillsInFront(who.id)].filter(Boolean).join('\n\n'), model, signal: AbortSignal.any([job.stop.signal, limit]), step: say });
  } catch (err) {
    answer = job.stop.signal.aborted ? { state: 'stopped', note: String(job.stop.signal.reason?.message ?? 'somebody stopped it') }
      : { state: 'failed', note: limit.aborted ? 'it took too long' : String(err.message).slice(0, 300) };
  }
  working.delete(who.id);
  if (here()) {
    closeNote(job.id, answer);
    if (answer.state === 'done') invalidateKnowledgeIndex();
    if (['done', 'nothing'].includes(answer.state)) noteCalled(who.id, answer.findings.length);
    emit('research.done', { noteId: job.id, agentId: who.id, agentName: who.name, state: answer.state, question: job.question.slice(0, 200), findings: answer.findings?.length ?? 0, iterationId: job.iterationId });
    lg.info(`${who.id} ${answer.state === 'done' ? `found ${answer.findings.length} thing(s) about` : `did not find (${answer.note})`}: ${job.question.slice(0, 120)}`);
    job.done(readNote(job.id));
  } else job.done({ ...answer, id: job.id, question: job.question, findings: [], open: [], pages: [], state: 'stopped', note: 'another project was opened' });
  next();
}

const clip = (s, n) => String(s ?? '').trim().slice(0, n);

/**
 * Leaves a question. What was answered not long ago is answered at once, and one that somebody is already looking for is
 * not looked for twice.
 * @param {object} o  { question, why, depth, by, to, iterationId, together, urgent, again, look }
 * @returns {{id: number, known: boolean, answer: Promise<object>}}
 */
export function askOnline({ question, why = null, depth = 'quick', by, to = null, iterationId = null, together = null, urgent = false, again = false, look = lookOnline }) {
  const q = clip(question, 1200);
  if (q.length < 10) throw ofField('question', bad('Write the question, in at least a few words.'));
  const closed = deskClosed();
  if (closed) throw bad(`Nobody can look online: ${closed}.`, 409);
  if (to && !researchers().some((a) => a.id === to)) throw bad('This agent does not look online, or is switched off.');
  const care = depth === 'deep' ? 'deep' : 'quick';
  if (!again) {
    const had = sameQuestion(q, care);
    if (had) return { id: had.id, known: true, answer: Promise.resolve(had) };
    const words = wordsOf(q);
    const same = [...working.values(), ...waiting].find((j) => j.home === whichDb() && (care === 'quick' || j.depth === 'deep') && (!to || to === (j.agent ?? j.to)) && likeness(words, wordsOf(j.question)) >= 0.8);
    if (same) return { id: same.id, known: true, answer: same.answer };
  }
  if (waiting.length >= WAITS_AT_MOST) throw bad('Too many questions are waiting: try again when some are answered.', 429);
  const job = { home: whichDb(), question: q, why: clip(why, 1500) || null, depth: care, by, to, iterationId, urgent, look, stop: new AbortController(), doing: 'waiting' };
  job.answer = new Promise((r) => { job.done = r; });
  job.id = openNote({ question: q, why: job.why, depth: care, to, by, iterationId, together });
  waiting.push(job);
  emit('research.asked', { noteId: job.id, by: getAgent(by)?.name ?? by, question: q.slice(0, 300), iterationId });
  next();
  return { id: job.id, known: false, answer: job.answer };
}

/** The same matter to all of them at once, each from its own side. */
export function askEverybody({ question, why = null, depth = 'deep', by, look }) {
  const together = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return researchers().map((a) => askOnline({ question, why: `${why ? `${why}\n` : ''}The same question went to other colleagues: look only at your side of it. ${a.description}`, depth, by, to: a.id, together, again: true, ...(look ? { look } : {}) }));
}

export function stopLooking(id, why = 'somebody stopped it') {
  const at = [...working.values(), ...waiting].find((j) => j.id === Number(id) && j.home === whichDb());
  if (!at) throw bad('Nobody is looking for this any more.', 409);
  at.stop.abort(new Error(why));
  if (waiting.includes(at)) {
    waiting = waiting.filter((j) => j !== at);
    closeNote(at.id, { state: 'stopped', note: why });
    emit('research.done', { noteId: at.id, state: 'stopped', question: at.question.slice(0, 200), findings: 0 });
    at.done(readNote(at.id));
  }
}

/** Who is there, and what each one has in hand. */
export function deskState() {
  const jobs = new Map([...working].filter(([, j]) => j.home === whichDb()));
  return {
    closed: deskClosed(), agentsMayAsk: agentsMayAsk(), waiting: waiting.filter((j) => j.home === whichDb()).length,
    researchers: customAgents().filter((a) => a.role === 'researches').map((a) => {
      const j = jobs.get(a.id);
      return { id: a.id, name: a.name, description: a.description, enabled: a.enabled, called: a.called, now: j ? { note: j.id, question: j.question, doing: j.doing, since: j.since } : null };
    }),
  };
}

// What was left for another project is not looked for any more: its database is closed.
bus.on('project.activated', () => {
  const home = whichDb();
  for (const j of [...working.values(), ...waiting]) if (j.home !== home) j.stop.abort(new Error('another project was opened'));
  for (const j of waiting.filter((x) => x.home !== home)) j.done({ id: j.id, question: j.question, findings: [], open: [], pages: [], state: 'stopped', note: 'another project was opened' });
  waiting = waiting.filter((j) => j.home === home);
});

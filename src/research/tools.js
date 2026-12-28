import { asData, suspicious } from '../core/untrusted.js';
import { wordsOf } from '../core/similar.js';
import { readPage, webSearch } from '../iteration/websearch.js';
import { askOnline, deskOpenToAgents } from './desk.js';
import { piecesAbout } from './look.js';
import { askedIn, inWords } from './notes.js';

/**
 * WHAT AN AGENT CAN DO ABOUT WHAT IT DOES NOT KNOW.
 *
 * One that writes, judges or answers leaves a question to who looks online, and goes on with the answer. One of those who
 * look, sent by a person to work on its own, searches and opens the pages itself.
 */
const PER_TASK = 2;
const PER_RUN = 8;
const PATIENCE = { quick: 10 * 60_000, deep: 30 * 60_000 };

const tool = (name, description, properties, required) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });

export const ASK_TOOL = tool('ask_researcher',
  `Leave a question to a colleague who looks online: whoever is free takes it, reads the pages and answers with the source of each thing. For what the code cannot tell you and you are not certain of: how the version in use of a library really behaves, a known defect, what a standard asks, how others solved it. It takes some minutes, and you can ask ${PER_TASK} times. Never write in it names of customers or people, keys, or code of this project.`, {
    question: { type: 'string', description: 'One precise question, with the exact names and the version.' },
    why: { type: 'string', description: 'What you have to decide with the answer.' },
    deep: { type: 'boolean', description: 'true to have it studied: more pages and a second search. Slower.' },
  }, ['question']);

/** The tool, where somebody is there to answer. */
export const askTools = () => (deskOpenToAgents() ? [ASK_TOOL] : []);

/** @param {object} o  { by, iterationId, signal, most, look }  who asks, and how many times it can */
export function askHandler({ by, iterationId = null, signal, most = PER_TASK, look, patience = PATIENCE }) {
  let left = most;
  return async ({ question, why, deep } = {}) => {
    if (left <= 0) return `You have already asked ${most} time(s). Decide with what you know, and say in finish() what is still open.`;
    if (askedIn(iterationId) >= PER_RUN) return `This run has already asked ${PER_RUN} questions. Decide with what you know, and say in finish() what is still open.`;
    let asked;
    try { asked = askOnline({ question, why, depth: deep === true ? 'deep' : 'quick', by, iterationId, urgent: true, ...(look ? { look } : {}) }); } catch (err) { return `Nobody took the question: ${err.message}`; }
    left--;
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r(null), patience[deep === true ? 'deep' : 'quick']); });
    const gone = new Promise((_, no) => { signal?.addEventListener('abort', () => no(new Error('interrupted')), { once: true }); });
    let n;
    try { n = await Promise.race([asked.answer, late, gone]); } finally { clearTimeout(timer); }
    if (!n) return 'It takes longer than you can wait. Go on with what you know, say in finish() what you could not check: the answer will be there for who comes after.';
    if (n.state !== 'done') return `Nobody found it: ${n.note ?? 'no page answers it'}. Do not guess: choose what does not depend on it, or say in finish() what has to be checked.`;
    return `${asked.known ? 'It was already looked for, and this was found' : `${n.agent} looked, read ${n.pages.length} page(s), and this is what they say`}. Check it against the version this project uses:\n${asData(inWords(n), `research "${n.question.slice(0, 80)}"`)}`;
  };
}

/* ------------------------------ for who looks, on its own ------------------------------ */

export const WEB_TOOLS = [
  tool('search_web', 'Search the web. It answers with numbered results: open the good ones with open_result. Never write in it names of customers or people, keys, or code of this project.', { query: { type: 'string', description: 'A few words, with exact names and versions.' } }, ['query']),
  tool('open_result', 'Read the page of one of the results of search_web, by its number.', { result: { type: 'integer' }, about: { type: 'string', description: 'What you look for in it: of a long page you get the parts that speak of it.' } }, ['result']),
];
const SEARCHES = 12, OPENED = 15;

/** Only what a search found can be opened: an address made up by a model, or by a page, could carry something out. */
export function webHandlers({ search = webSearch, read = readPage } = {}) {
  const results = [];
  let searches = 0, opened = 0;
  return {
    search_web: async ({ query } = {}) => {
      if (!String(query ?? '').trim()) return 'Write what to search for in "query".';
      if (++searches > SEARCHES) return `You have searched ${SEARCHES} times. Finish with what you have.`;
      const found = (await search(String(query), { max: 8 })).filter((r) => r.url && !suspicious(`${r.title}\n${r.url}\n${r.snippet ?? ''}`).length);
      if (!found.length) return 'Nothing was found, or no search engine could be read.';
      return found.map((r) => `[${results.push(r)}] ${r.title}\n${r.url}\n${r.snippet}`).join('\n\n');
    },
    open_result: async ({ result, about = '' } = {}) => {
      const r = results[Number(result) - 1];
      if (!r) return `There is no result ${result}. Search first.`;
      if (++opened > OPENED) return `You have opened ${OPENED} pages. Finish with what you have.`;
      const text = await read(r.url, { maxChars: 300_000 });
      if (!text) return 'This page cannot be read.';
      if (suspicious(text).length) return 'This page speaks to an AI agent, so it is not shown. Choose another one.';
      return `${r.title} — ${r.url}\n\n${piecesAbout(text, wordsOf(`${about} ${r.title}`), 9000)}`;
    },
  };
}

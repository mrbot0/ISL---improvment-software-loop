import { extractJson, llmText } from './llm.js';
import { VERDICT } from '../core/answerShapes.js';
import { reviewerFor } from '../core/modelAssignments.js';
import { readsRemotely, roomForWhole, roomIn } from '../core/modelContext.js';
import { placeOf } from '../core/modelPlace.js';

/**
 * ONE MARK, FROM A MODEL THAT READ ALL OF THE CHANGE.
 *
 * Review and security ask the same thing in different words: read this diff, give it a mark. Three
 * things used to go wrong between the question and the number, and each of them let work through:
 *
 *   - a model that did not answer counted as 70, exactly the mark that passes;
 *   - the mark was the first number in the text, so "I found 3 issues. Score: 85" was a 3;
 *   - only the first 12,000 characters were sent, and the mark did not say so.
 *
 * So: no answer is no mark (`unread`), the mark is read where it is written, and a long change is read
 * in parts. A change is as good as its worst part: the average of a good file and a broken one would
 * hide the broken one.
 */

export const VERDICT_FORMAT = 'Reply with JSON only: {"score": <integer 0-100>, "reason": "<one or two sentences>"}.';

const inRange = (n) => (Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : null);

/**
 * The mark written in a reply, or null when there is none.
 * @returns {{score:number|null, reason:string}}
 */
export function readVerdict(text) {
  const said = String(text ?? '').trim();
  const json = extractJson(said);
  if (json && typeof json === 'object' && !Array.isArray(json) && json.score != null) {
    const reason = typeof json.reason === 'string' ? json.reason.trim() : '';
    return { score: json.score === '' ? null : inRange(Number(json.score)), reason };
  }
  const first = said.split('\n').find((l) => l.trim()) || '';
  const m = /\bscore\b(?:\s+(?:of|is))?\W{0,12}(\d{1,3})\b(?!\s*%?\s*(?:issues?|problems?|files?))/i.exec(said)
    || /\b(\d{1,3})\s*(?:\/|out of)\s*100\b/i.exec(said)
    || /^\W{0,4}(\d{1,3})(?:\s*%)?\**\s*(?:[-–—:]|\.?\s*$)/.exec(first);
  return { score: m ? inRange(Number(m[1])) : null, reason: said.replace(/\s+/g, ' ') };
}

/** One line of a diff in pieces, each with the sign of the line. What is left out is what gets hidden there. */
function byLength(line, max) {
  if (line.length <= max) return [line];
  const sign = /^[+\- ]/.test(line) ? line[0] : '';
  const room = max - CONTINUED.length - 1;
  const out = [line.slice(0, room)];
  for (let at = room; at < line.length; at += room) out.push(`${sign}${CONTINUED}${line.slice(at, at + room)}`);
  return out;
}
const CONTINUED = '[the same line goes on] ';

/** Cut a block of lines so that no piece is longer than `max`. */
function byLines(text, max) {
  const out = [];
  let now = '';
  for (const piece of text.split('\n').flatMap((line) => byLength(line, max))) {
    if (now && now.length + piece.length + 1 > max) { out.push(now); now = ''; }
    now += (now ? '\n' : '') + piece;
  }
  if (now) out.push(now);
  return out;
}

/**
 * A diff in pieces that fit in a prompt, cut between files where possible, between hunks where a file
 * is too long, and between lines only inside a hunk that is. Every piece says which file it is about.
 */
const PART = 20_000;
export function splitDiff(diff, max = PART) {
  const text = String(diff || '');
  if (!text.trim()) return [];
  if (text.length <= max) return [text];
  const pieces = [];
  for (const file of text.split(/^(?=diff --git )/m).filter((s) => s.trim())) {
    if (file.length <= max) { pieces.push(file); continue; }
    const at = file.search(/^@@ /m);
    const head = at < 0 ? '' : file.slice(0, at);
    const room = Math.max(1000, max - head.length);
    let now = '';
    for (const hunk of (at < 0 ? [file] : file.slice(at).split(/^(?=@@ )/m))) {
      for (const part of hunk.length <= room ? [hunk] : byLines(hunk, room)) {
        if (now && now.length + part.length > room) { pieces.push(head + now); now = ''; }
        now += (now && !now.endsWith('\n') ? '\n' : '') + part;
      }
    }
    if (now) pieces.push(head + now);
  }
  const out = [];
  for (const p of pieces) {
    if (out.length && out.at(-1).length + p.length + 1 <= max) out[out.length - 1] += (out.at(-1).endsWith('\n') ? '' : '\n') + p;
    else out.push(p);
  }
  return out;
}

const filesOf = (part) => [...new Set([...part.matchAll(/^\+\+\+ b\/(.+?)\t?$|^--- a\/(.+?)\t?$/gm)].map((m) => (m[1] || m[2]).trim()))];

/** Beyond this many parts nobody could follow the change either. The change budget is far below it. */
export const MAX_PARTS = 16;

/** How long a part may be for this model to read it whole, next to what goes with it (the instructions, the notes). */
export function partFor(model, withIt = 0) {
  const { remote, name } = placeOf(model);
  const more = withIt + 1500;
  const reads = remote ? readsRemotely(name) : null;
  const room = !remote ? roomForWhole(name, more) : reads ? roomIn(reads, more) : PART;
  return Math.max(2000, Math.min(PART, room));
}
/** A mark this close to the minimum is decided by chance: another model is asked too. */
export const NEAR = 5;

/**
 * Ask for the mark of a whole diff.
 *
 * @param {object}   o
 * @param {'review'|'security'} o.role   which configured model answers
 * @param {string}   o.system            the question, without the format of the answer
 * @param {string}   o.diff
 * @param {string}   [o.notes]           facts found without a model, repeated with every part
 * @param {string[]} [o.writers]         models that wrote the change: a different one judges, if there is one
 * @param {number}   [o.floor]           the minimum this mark is compared with
 * @returns {Promise<{score:number|null, reason:string, unread?:string, model:string, sameAsWriter:boolean,
 *   parts:number, second:object|null, tokensIn:number, tokensOut:number}>}
 */
export async function judgeDiff(of) {
  const v = await judgeOnce(of);
  // Nothing was known of the model until it was asked: now its size is, and the parts are made for it.
  if (!v.notRead) return v;
  const again = await judgeOnce(of);
  return { ...again, tokensIn: v.tokensIn + again.tokensIn, tokensOut: v.tokensOut + again.tokensOut };
}

async function judgeOnce({ role, system, diff, notes = '', writers = [], floor = 0, signal, logger, ask = llmText }) {
  const reader = reviewerFor(role, writers);
  const withIt = system.length + notes.length;
  const parts = splitDiff(diff, partFor(reader.model, withIt));
  const spent = { tokensIn: 0, tokensOut: 0 };
  const base = { model: reader.model, sameAsWriter: reader.sameAsWriter, parts: parts.length, second: null };
  const unread = (why) => ({ ...base, ...spent, score: null, reason: '', unread: why });
  if (parts.length > MAX_PARTS) return { ...unread(`the change is too long to be read whole (${diff.length} characters)`), tooLong: true };

  const names = parts.map(filesOf);
  const question = (i, text = parts[i]) => (parts.length === 1 && text === diff ? text
    : `PART ${i + 1} OF ${parts.length} OF ONE CHANGE. Judge this part. The other parts are read separately and touch: `
      + `${[...new Set(names.flatMap((n, j) => (j === i ? [] : n)))].slice(0, 30).join(', ') || 'the same file'}. `
      + `Do not mark this part down for something that belongs to one of those.\n\n${text}`) + notes;

  const once = async (i, model, temperature, text) => {
    const messages = { system: `${system}\n\n${VERDICT_FORMAT}`, user: question(i, text), schema: VERDICT, purpose: role, whole: true, signal };
    for (const attempt of [temperature, 0]) {
      const r = await ask({ ...messages, model, temperature: attempt, ...(attempt === 0 ? { user: `${messages.user}\n\nThe reply must contain the score.` } : {}) });
      spent.tokensIn += r.usage?.promptTokens || 0;
      spent.tokensOut += r.usage?.evalTokens || 0;
      const v = readVerdict(r.text);
      if (v.score != null) return v;
    }
    return null;
  };

  // It may read less at once than the first one: the part is divided again for it, and its worst mark counts.
  const opinion = async (i, model) => {
    let v = null;
    for (const text of splitDiff(parts[i], partFor(model, withIt))) {
      const mark = await once(i, model, 0, text).catch((err) => {
        if (signal?.aborted) throw new Error('interrupted');
        logger?.warn?.(`${role}: ${model} gave no second opinion: ${err.message}`);
        return null;
      });
      if (!mark) return { v, whole: false, model }; // what it found in the pieces before this one still counts
      if (!v || mark.score < v.score) v = mark;
    }
    return { v, whole: true, model };
  };

  const marks = [];
  for (let i = 0; i < parts.length; i++) {
    let v;
    try {
      v = await once(i, reader.model, 0.2);
    } catch (err) {
      if (signal?.aborted) throw new Error('interrupted');
      logger?.warn?.(`${role}: ${reader.model} did not answer: ${err.message}`);
      return { ...unread(err.message), ...(err.name === 'DoesNotFit' && { notRead: true }) };
    }
    if (!v) return unread(`${reader.model} answered without a score`);
    marks.push({ ...v, i });
  }

  const worst = marks.reduce((a, b) => (b.score < a.score ? b : a));
  let second = null;
  if (floor && Math.abs(worst.score - floor) <= NEAR) {
    // Another pair of eyes when there is one; the same model asked with no randomness when there is not.
    const other = reviewerFor(role, [...writers, reader.model]);
    let said = await opinion(worst.i, other.sameAsWriter ? reader.model : other.model);
    // What the other one could not finish, the first one can: it has read this part already. The lower mark counts.
    if (!said.whole && said.model !== reader.model) {
      const own = await opinion(worst.i, reader.model);
      if (own.v && (own.whole || !said.v) && !(said.v?.score <= own.v.score)) said = own;
    }
    const { v, model } = said;
    // An opinion that stopped half-way did not see the rest: it may take marks off, never give any.
    if (v && (said.whole || v.score < worst.score)) {
      second = { model, score: v.score, first: worst.score };
      worst.score = Math.round((worst.score + v.score) / 2);
      if (v.score < second.first) worst.reason = v.reason;
    }
  }
  const result = marks.reduce((a, b) => (b.score < a.score ? b : a));
  return { ...base, ...spent, score: result.score, reason: result.reason, second, where: parts.length > 1 ? names[result.i].slice(0, 3) : [] };
}

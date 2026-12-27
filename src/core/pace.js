import { db, getAgent } from '../db.js';
import { TOOL_HISTORY_BUDGET } from '../config.js';
import { roomForTalk } from './modelContext.js';
import { placeOf } from './modelPlace.js';

/**
 * HOW AN AGENT SPENDS ITS STEPS: when it thinks at length, how much it may use, how much it remembers.
 *
 * Reasoning is most of what a step costs. It is worth it to decide, to write and to understand a failure; to choose the
 * next file to open it is not. So a step that follows only answers to questions goes without, two in a row at most.
 */
const ASKS = /^(?:list_|read_|search_|find_|outline$|line_history$|glob$)/;
const WENT_WRONG = /^\s*(?:error|unknown tool|not found|no such|refused|file not found)\b/i;
const QUIET_IN_A_ROW = 2;

export function thinkingPace(always = process.env.ISL_THINKING === 'always') {
  let think = true;
  let quiet = 0;
  return {
    get on() { return always || think; },
    /** Something was said to the agent that it has to think about. */
    deep() { think = true; quiet = 0; },
    /** @param {{name: string, said: string}[]} calls  the tools of the step just done, with what they answered */
    after(calls) {
      const onlyAsked = calls.length > 0 && calls.every((c) => ASKS.test(c.name) && !WENT_WRONG.test(String(c.said).slice(0, 200)));
      think = !(onlyAsked && quiet < QUIET_IN_A_ROW);
      quiet = think ? 0 : quiet + 1;
    },
  };
}

/** What an agent is told when its answer reached the longest one allowed. */
export const CUT_SHORT = 'Your answer was cut: it reached the greatest length allowed, so the end of it is missing. Do less at a time: '
  + 'write a large file in parts (the first with one call, the rest added with an edit), and keep the reasoning short.';

/* ------------------------------ how much it may use ------------------------------ */

const TIMES_THE_USUAL = 4;
const NEVER_UNDER = 300_000;
const ENOUGH_KNOWN = 5;
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/**
 * The most tokens an agent may use in one pass, or in one task of a run. Chosen by a person, or worked out from what it
 * usually needs: several times that is not a hard job, it is a job that is getting nowhere.
 * @returns {{ tokens: number, chosen: boolean } | null} null when there is not enough to go by
 */
export function capFor(agentId, { task = false } = {}) {
  if (!agentId) return null;
  try {
    const chosen = getAgent(agentId)?.maxTokens;
    if (chosen) return { tokens: chosen, chosen: true };
    const used = db.prepare(task
      ? 'SELECT tokens AS n FROM tasks WHERE agent = ? AND tokens > 0 ORDER BY id DESC LIMIT 20'
      : "SELECT tokens_in + tokens_out AS n FROM runs WHERE agent_id = ? AND status = 'done' AND tokens_in > 0 ORDER BY id DESC LIMIT 20").all(agentId).map((r) => r.n);
    return used.length < ENOUGH_KNOWN ? null : { tokens: Math.max(NEVER_UNDER, middle(used) * TIMES_THE_USUAL), chosen: false };
  } catch { return null; }
}

const STEPS_TO_END = 2;
/** Watches what a job uses. The first time it goes past its cap, it says how many steps are left to end it. */
export function watchTokens(cap) {
  let told = false;
  return (used) => {
    if (!cap || told || used < cap.tokens) return null;
    told = true;
    return {
      steps: STEPS_TO_END,
      say: `You have used ${used} tokens: this job may use ${cap.tokens}. Stop exploring. You have ${STEPS_TO_END} steps left: bring what you have to an end, then call finish.`,
      why: `Stopped: it used ${used} tokens, and one job of this agent may use ${cap.tokens}.`,
    };
  };
}

/* ------------------------------ how much it remembers ------------------------------ */

/** How many characters of the conversation are kept, given the model that reads them and what never changes. */
export function memoryOf(model, messages, tools, answer) {
  const { remote, name } = placeOf(model);
  if (remote) return TOOL_HISTORY_BUDGET;
  const fixed = messages.slice(0, 2).reduce((n, m) => n + String(m.content || '').length, 0) + JSON.stringify(tools ?? []).length;
  return roomForTalk(name, fixed, answer);
}

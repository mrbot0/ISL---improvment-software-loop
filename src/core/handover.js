import { addFeature, listFeatures } from '../db_iteration.js';
import { emit } from '../bus.js';
import { inferArea } from './decisionNetwork.js';
import { covered, wordsOf } from './similar.js';

/**
 * A defect one agent saw and another has to repair.
 *
 * Each agent is told where its role stops and to whom it hands over the rest. What it wrote ended in the summary of
 * its run, where nobody goes to look. Here it becomes an item of the backlog, with who saw it and who should do it.
 */
const PER_RUN = 3;
const OPEN = new Set(['pending', 'in_progress', 'split']);
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The tool of one run. `agents` are the ones that exist; the one that speaks cannot hand over to itself. */
export function handOverTool(from, agents) {
  return {
    type: 'function',
    function: {
      name: 'hand_over',
      description: 'Leave a defect you saw and must not repair to the agent whose work it is. It goes into the backlog. Only for something you read in the code, never for an idea.',
      parameters: {
        type: 'object',
        properties: {
          to: { type: 'string', enum: agents.filter((a) => a !== from) },
          title: { type: 'string', description: 'What has to change, in one line, naming the symbol.' },
          problem: { type: 'string', description: 'What goes wrong today, and how you know.' },
          file: { type: 'string' },
        },
        required: ['to', 'title', 'problem', 'file'],
      },
    },
  };
}

/** Tools that bring back what was written outside the project. */
const FROM_OUTSIDE = ['ask_researcher', 'search_web', 'open_result', 'read_company_page', 'release_notes'];
export const bringsOutside = (tool) => FROM_OUTSIDE.includes(tool);
/** From the first time one of them is used, `seen.outside` is true: what the agent writes after can hold a sentence of a page. */
export function noteOutside(tools, seen) {
  for (const name of FROM_OUTSIDE) {
    const real = tools[name];
    if (real) tools[name] = (...args) => { seen.outside = true; return real(...args); };
  }
  // The search of the project mixes them with the code, and says which they are.
  const search = tools.search_knowledge;
  if (search) tools.search_knowledge = async (...args) => { const said = await search(...args); if (/^- \[(?:company page|found online)/m.test(said)) seen.outside = true; return said; };
}

/**
 * @param {{outside: boolean}} [o.seen]  whether who hands over has read something from outside; when nobody says it, it has
 * @returns {(args) => string} the handler: what it answers is what the agent reads
 */
export function handOverHandler({ from, agents, exists = () => true, run = null, seen = { outside: true } }) {
  let left = PER_RUN;
  return ({ to, title, problem, file } = {}) => {
    if (!agents.includes(to) || to === from) return `There is no agent "${to}" to hand this over to. Choose one of: ${agents.filter((a) => a !== from).join(', ')}.`;
    const what = clip(title, 160);
    const why = clip(problem, 1200);
    if (what.length < 8 || why.length < 20) return 'Say in "title" what has to change and in "problem" what goes wrong today: who reads it has not seen what you saw.';
    const where = clip(file, 300).replace(/\\/g, '/').replace(/^\.?\//, '');
    if (!where || !exists(where)) return `${where || 'The file'} is not there. Name the file where you saw it.`;
    if (left <= 0) return `You have already handed over ${PER_RUN} things in this run. Say the others in finish().`;

    const words = wordsOf(what);
    const same = listFeatures({ limit: 400 }).find((f) => OPEN.has(f.status) && (f.title === what || (f.description.includes(where) && covered(words, wordsOf(f.title)) >= 0.7)));
    if (same) return `The backlog already has this: "${same.title}". Go on with your task.`;
    left--;
    const id = addFeature({
      title: what, description: `${why}\n\nTarget files/areas: ${where}`, area: inferArea([where]), source: seen.outside ? 'online' : 'agent', agent: to, askedBy: from, priority: to === 'security' ? 75 : 55,
    });
    emit('backlog.handed_over', { id, from, to, title: what, run });
    return `Handed over to ${to}: it is in the backlog. Leave that code alone and go on with your task.`;
  };
}

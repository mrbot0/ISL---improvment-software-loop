import { llmText } from './llm.js';
import { llmGate } from '../core/semaphore.js';
import { modelForAgent } from '../core/modelAssignments.js';
import { DATA_RULE, asData } from '../core/untrusted.js';
import { emit } from '../bus.js';

/**
 * A question to a colleague while the work is being done.
 *
 * The agents of one run write different files at the same time, and each knows only what the others left when they had
 * finished. Here one can ask another: the one that is asked answers as the specialist it is, knowing which task it has
 * in this run and seeing the file the question is about. It answers; it changes nothing.
 */
const PER_TASK = 2;
const clip = (s, n) => String(s ?? '').trim().slice(0, n);

export const askColleagueTool = (from, agents) => ({
  type: 'function',
  function: {
    name: 'ask_colleague',
    description: `Ask another agent one question about its field or about what it is doing in this run: the shape of an answer, the name it will use, whether something is safe. You can ask ${PER_TASK} times. Not for what you can read in the code.`,
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', enum: agents.filter((a) => a !== from) },
        question: { type: 'string', description: 'One precise question, with the names it is about.' },
        file: { type: 'string', description: 'The file the question is about, if there is one.' },
      },
      required: ['to', 'question'],
    },
  },
});

const about = (t) => [`- "${t.title}"`, t.files?.length && `files: ${t.files.join(', ')}`, t.steps?.length && `steps: ${t.steps.slice(0, 6).join(' / ')}`].filter(Boolean).join('; ');

/**
 * @param {object} o  { task, tasks (the others of the run), read (the agent's own way of reading a file), personaOf, signal, ask }
 * @returns {(args) => Promise<string>}
 */
export function askColleagueHandler({ task, tasks = [], agents, read = () => '', personaOf = () => null, iterationId = null, signal, ask = llmText }) {
  let left = PER_TASK;
  return async ({ to, question, file } = {}) => {
    if (!agents.includes(to) || to === task.agent) return `There is no agent "${to}" to ask. Choose one of: ${agents.filter((a) => a !== task.agent).join(', ')}.`;
    const q = clip(question, 1000);
    if (q.length < 10) return 'Ask one precise question in "question".';
    if (left <= 0) return `You have already asked ${PER_TASK} questions. Decide with what you know, and say in finish() what is still open.`;
    left--;

    const theirs = tasks.filter((t) => t.agent === to);
    let code = '';
    const rel = clip(file, 300).replace(/\\/g, '/');
    if (rel) {
      try { code = `\n\nThe file, as it is in front of who asks:\n${asData(String(await read(rel)).slice(0, 12_000), rel)}`; } catch { /* it asks about something it may not read, or that is not there yet */ }
    }
    emit('impl.asked', { iterationId, taskTitle: task.title, from: task.agent, to, question: q.slice(0, 300) });
    const { model } = modelForAgent(to);
    const { text } = await llmGate.run(() => ask({
      model,
      purpose: 'implement',
      temperature: 0.2,
      signal,
      system: [
        personaOf(to),
        'A colleague who is working on the same project at this moment asks you one question. Answer it in at most six sentences: what is true, then what you would do in their place.',
        'Say plainly when you do not know: an invented name or signature breaks their work. You cannot change any file, and you cannot give them another task.',
        DATA_RULE,
      ].filter(Boolean).join('\n\n'),
      user: `${theirs.length ? `In this run you have: \n${theirs.map(about).join('\n')}\n\n` : 'You have no task in this run.\n\n'}`
        + `The colleague is the ${task.agent} agent, doing: ${about(task)}${code}\n\nThe question:\n${asData(q, `question from ${task.agent}`)}`,
    }), signal, model);
    const said = clip(text, 2500) || 'No answer.';
    emit('impl.answered', { iterationId, taskTitle: task.title, from: task.agent, to, answer: said.slice(0, 600) });
    return `The ${to} agent answers (an opinion: check it in the code before relying on it):\n${asData(said, `answer from ${to}`)}`;
  };
}

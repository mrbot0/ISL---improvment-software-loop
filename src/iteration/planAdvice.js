import { customAgents, specialist } from '../agents/specialists.js';
import { suits } from '../agents/teamWork.js';
import { noteCalled } from '../agents/plugins.js';
import { skillsInFront } from '../agents/skills.js';
import { giveHandbook, handbookFor, roomFor } from '../handbook/forWork.js';
import { PLAN_POINTS } from '../core/answerShapes.js';
import { getQualityGates } from '../core/governance.js';
import { languageRule } from '../core/language.js';
import { readerFor } from '../core/modelAssignments.js';
import { llmGate } from '../core/semaphore.js';
import { DATA_RULE, asData } from '../core/untrusted.js';
import { modelFor } from '../config.js';
import { emit } from '../bus.js';
import { matchesAny } from '../glob.js';
import { extractJson, llmText } from './llm.js';

/**
 * WHO READS THE PLAN BEFORE ANYBODY STARTS.
 *
 * The agents that advise know how to threat-model a sign-in, or what a contract between two programs has to say. That is
 * worth most before the code is written. So the one the plan is about is asked, once, and what it says goes to the second
 * reader of the plan, who has the code in front of them and decides. An adviser adds no task and takes none away.
 */
const MOST_POINTS = 4;
const LEAST_SURE = 60;
const FOR_THE_READER = 3000;

const ORDER = `You are called to read the plan of one piece of work on this project, before anybody starts, for what you know best. You do not decide and you do not write code: a second reader checks what you say against the code.

- Say only what would make one of these tasks fail, do harm or have to be done again, in your own field. Not what else could be done, and no new tasks.
- For each point: "task", the id between brackets; "problem", what goes wrong and for whom; "do", what the task should do instead, in one or two sentences that can be followed.
- You see the plan and nothing else, and you have no tools. What would need the code to be certain, say as a question the second reader can answer.
- At most ${MOST_POINTS} points. An empty list is a good answer, and the usual one.

Reply with JSON only: {"points": [{"task": "T1", "problem": "", "do": "", "sure": <0-100>}]}.`;

/** What it is told, piece by piece: the run sends these, and its page shows them. */
export const advicePieces = (id, handbook = handbookFor({ agent: id, opens: false }).text) => [
  { id: 'own', text: specialist(id)?.text ?? '' },
  { id: 'skills', text: skillsInFront(id) },
  { id: 'handbook', text: handbook },
  { id: 'judge', text: ORDER },
  { id: 'data', text: DATA_RULE },
  { id: 'language', text: languageRule() },
].filter((p) => p.text);

const workOf = (t) => ({ files: t.files ?? [], text: `${t.title} ${t.rationale ?? ''}`, feature: t.kind === 'feature' });

/** The ones this plan is about, at most `most`: first who fits best, then who was called least so far. */
export function whoAdvises(tasks, { agents = customAgents(), most = getQualityGates().advisers } = {}) {
  return agents.filter((a) => a.enabled && a.role === 'advises')
    .map((agent) => ({ agent, weight: Math.max(0, ...tasks.map((t) => suits(agent.calledFor, workOf(t), matchesAny))) }))
    .filter((r) => r.weight > 0)
    .sort((a, b) => b.weight - a.weight || (a.agent.called?.times || 0) - (b.agent.called?.times || 0) || a.agent.id.localeCompare(b.agent.id))
    .slice(0, most);
}

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/**
 * @param {string} plan the tasks as the second reader sees them, `[T1]` and so on
 * @returns {Promise<{read: object[], notes: string, tokensIn: number, tokensOut: number}>} one that does not answer stops nothing
 */
export async function askAdvisers({ tasks, plan, ids, iterationId = null, signal, logger, ask = llmText, most }) {
  const spent = { tokensIn: 0, tokensOut: 0 };
  const read = await Promise.all(whoAdvises(tasks, most == null ? {} : { most }).map(async ({ agent }) => {
    const said = { id: agent.id, name: agent.name, points: [] };
    try {
      const { model } = readerFor(agent.id, 'review', [modelFor('plan')]);
      said.model = model;
      const handbook = giveHandbook({ agent: agent.id, files: tasks.flatMap((t) => t.files ?? []), about: plan, room: roomFor(model) / 2, opens: false });
      const { text, usage } = await llmGate.run(() => ask({
        model, system: advicePieces(agent.id, handbook).map((p) => p.text).join('\n\n'), user: plan, purpose: 'plan', temperature: 0.1, schema: PLAN_POINTS, signal,
      }), signal, model);
      spent.tokensIn += usage?.promptTokens || 0;
      spent.tokensOut += usage?.evalTokens || 0;
      const points = extractJson(text)?.points;
      if (!Array.isArray(points)) throw new Error('the model did not answer with a list of points');
      for (const p of points) {
        const task = clip(p?.task, 20).replace(/[[\]]/g, '').toUpperCase();
        if (!ids.has(task) || !p.problem || Number(p.sure) < LEAST_SURE || said.points.length >= MOST_POINTS) continue;
        said.points.push({ task, title: clip(ids.get(task).title, 180), problem: clip(p.problem, 400), fix: clip(p.do, 300) });
      }
    } catch (err) {
      if (signal?.aborted) throw new Error('interrupted');
      said.error = err.message;
      logger?.warn?.(`${agent.id} was called on this plan and did not answer: ${err.message}`);
    }
    noteCalled(agent.id, said.points.length);
    emit('plan.specialist', { iterationId, agentId: agent.id, agentName: agent.name, points: said.points.length, worst: said.points[0]?.problem ?? null, error: said.error ?? null });
    return said;
  }));
  const lines = read.flatMap((r) => r.points.map((p) => `- [${p.task}] ${r.id}: ${p.problem}${p.fix ? ` To do: ${p.fix}` : ''}`));
  let left = FOR_THE_READER;
  const fit = lines.filter((l) => (left -= l.length + 1) >= 0);
  return {
    read, ...spent,
    notes: fit.length ? `WHAT SPECIALISTS SAID ABOUT THIS PLAN (each looked only at its own field and did not see the code. These are opinions: check each one in the code, use the ones that hold in the steps, and leave out the others)\n${asData(fit.join('\n'), 'the specialists')}` : '',
  };
}

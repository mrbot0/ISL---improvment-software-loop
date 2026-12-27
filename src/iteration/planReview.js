import { PLAN_OPINION } from '../core/answerShapes.js';
import { reviewerFor } from '../core/modelAssignments.js';
import { llmGate } from '../core/semaphore.js';
import { DATA_RULE, asData } from '../core/untrusted.js';
import { modelFor } from '../config.js';
import { log } from '../logger.js';
import { llmJson } from './llm.js';
import { vetTaskPaths } from './pathGuard.js';
import { askAdvisers } from './planAdvice.js';
import { codeAbout } from './planReading.js';

/**
 * A SECOND OPINION ON THE PLAN, before any of it is written.
 *
 * A wrong plan costs a whole run: every gate at the end judges work that should not have started. One more call reads
 * the plan next to the code it is about, with another model when there is one of the same size.
 *
 * It can correct the steps of a task, add a file it forgot, or say that a task is wrong. It cannot add tasks, and it
 * never empties the plan: with nothing left there is no run at all, so the doubt travels with the task instead.
 */
const SYSTEM = `You are the second reader of a plan for ONE iteration on a codebase. Another engineer wrote it. You see each
task next to the code it is about. Find what would make a task fail or do harm, before anybody starts.

For each task, look at the code and ask, in this order:
1. Is the defect or the gap really there? Name the line that shows it is not.
2. Would the steps do what the title says, in the files that are listed? Is a file missing: a caller that breaks, the
   test that covers it, the migration of a new column?
3. Does it take away behaviour that somebody uses, without saying so?
4. Is it one task, or five?

Answer with one entry per task, with its "id":
- "verdict": "go" when it can be done as it is written. That is the usual answer: do not look for something to say.
- "verdict": "fix" when it is worth doing but the steps or the files are wrong. Give the COMPLETE new list in "steps", and in
  "files" only the files that were missing.
- "verdict": "drop" only when the task is wrong at its root: the defect is not there, or the change would break something that works.
- "why": one or two sentences that name the file and the line. Empty for "go".
Return ONLY JSON: {"tasks":[{"id","verdict","why","steps":[],"files":[]}]}.`;

const line = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

const describe = (t, id) => [
  `[${id}] ${t.title} (${t.agent})`,
  t.rationale && `why: ${t.rationale}`,
  `files: ${t.files.map((f) => (t.newFiles?.includes(f) ? `${f} (new)` : f)).join(', ') || 'none named'}`,
  t.steps.length && `steps:\n${t.steps.map((s, i) => `  ${i + 1}. ${s}`).join('\n')}`,
  t.acceptance && `it has worked when: ${t.acceptance}`,
  t.breaks?.length && `removes on purpose: ${t.breaks.join(', ')}`,
].filter(Boolean).join('\n');

/**
 * @returns {Promise<{tasks:object[], dropped:object[], asked:boolean, model?:string, tokensIn:number, tokensOut:number}>}
 *          `dropped` tasks carry the reason in `pathIssue`, as a task that cannot be done does.
 */
export async function secondOpinion(tasks, { briefing = '', iterationId = null, signal, logger = log.for('planner'), ask = llmJson, advisers = askAdvisers } = {}) {
  if (!tasks.length) return { tasks, dropped: [], asked: false, advice: [], tokensIn: 0, tokensOut: 0 };
  const ids = new Map(tasks.map((t, i) => [`T${i + 1}`, t]));
  // Who knows the field speaks first: what they say is checked here, against the code.
  const advice = await advisers({ tasks, ids, plan: [...ids].map(([id, t]) => describe(t, id)).join('\n\n'), iterationId, signal, logger });
  const none = { tasks, dropped: [], asked: false, advice: advice.read, tokensIn: advice.tokensIn, tokensOut: advice.tokensOut };
  const most = Math.max(1200, Math.floor(30_000 / tasks.length));
  const user = [
    briefing,
    ...[...ids].map(([id, t]) => {
      let code = '';
      try { code = codeAbout({ file: t.files[0], name: t.symbol, files: t.files, text: t.title }, most); } catch { /* the task is judged without its code */ }
      return `${describe(t, id)}${code ? `\n${asData(code, `code of ${id}`)}` : ''}`;
    }),
    advice.notes,
    'Return the JSON now.',
  ].filter(Boolean).join('\n\n');

  const { model } = reviewerFor('review', [modelFor('plan')]);
  let answer;
  try {
    answer = await llmGate.run(() => ask({ system: `${SYSTEM}\n${DATA_RULE}`, user, model, purpose: 'plan', temperature: 0.1, schema: PLAN_OPINION, signal }), signal, model);
  } catch (err) {
    if (err.message === 'interrupted') throw err;
    logger.warn?.(`nobody checked the plan: ${err.message}`);
    return none;
  }
  const said = new Map((Array.isArray(answer.data?.tasks) ? answer.data.tasks : []).map((o) => [String(o?.id || '').replace(/[[\]]/g, '').toUpperCase(), o]));
  const kept = [];
  const dropped = [];
  for (const [id, t] of ids) {
    const o = said.get(id);
    const why = line(o?.why, 400);
    if (o?.verdict === 'drop' && why) {
      dropped.push({ ...t, viable: false, pathIssue: `the second reader of the plan found it wrong: ${why}`, opinion: { verdict: 'drop', why } });
    } else if (o?.verdict === 'fix' && why) {
      const steps = (Array.isArray(o.steps) ? o.steps : []).map((s) => line(s, 600)).filter(Boolean).slice(0, 10);
      const more = (Array.isArray(o.files) ? o.files : []).filter((f) => typeof f === 'string').map((f) => f.replace(/\\/g, '/').replace(/^\.?\//, '')).filter((f) => f && !t.files.includes(f)).slice(0, 4);
      const vet = more.length ? vetTaskPaths({ files: more, kind: t.kind, agent: t.agent }) : { files: [], newFiles: [] };
      kept.push({ ...t, steps: steps.length ? steps : t.steps, files: [...t.files, ...vet.files].slice(0, 8), newFiles: [...(t.newFiles || []), ...vet.newFiles], opinion: { verdict: 'fix', why } });
    } else kept.push(t);
  }
  if (!kept.length && dropped.length) {
    const { pathIssue, ...first } = dropped.shift();
    kept.push({ ...first, viable: true, pathIssue: null, integration: `${first.integration || ''} A second reader doubts this task: ${first.opinion.why} Look at that first. If it is so, change nothing and say why.`.trim() });
  }
  if (dropped.length || kept.some((t) => t.opinion)) logger.info?.(`second opinion on the plan: ${dropped.length} left out, ${kept.filter((t) => t.opinion?.verdict === 'fix').length} corrected`);
  return { tasks: kept, dropped, asked: true, model, advice: advice.read, tokensIn: advice.tokensIn + (answer.usage?.promptTokens || 0), tokensOut: advice.tokensOut + (answer.usage?.evalTokens || 0) };
}

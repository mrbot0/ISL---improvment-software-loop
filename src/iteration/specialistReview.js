import { customAgents, specialist } from '../agents/specialists.js';
import { noteCalled } from '../agents/plugins.js';
import { skillsInFront } from '../agents/skills.js';
import { giveHandbook, handbookFor, roomFor } from '../handbook/forWork.js';
import { SPECIALIST_POINTS } from '../core/answerShapes.js';
import { getQualityGates } from '../core/governance.js';
import { languageRule } from '../core/language.js';
import { readerFor } from '../core/modelAssignments.js';
import { isTestPath } from '../core/projectRoots.js';
import { llmGate } from '../core/semaphore.js';
import { DATA_RULE } from '../core/untrusted.js';
import { matchesAny } from '../glob.js';
import { emit } from '../bus.js';
import { isJudged } from './changedLines.js';
import { extractJson, llmText } from './llm.js';
import { partFor, splitDiff } from './verdict.js';

/**
 * WHO ELSE READS A CHANGE BEFORE IT IS MARKED.
 *
 * One reviewer reads everything and gives the mark. Somebody who knows only databases, or only accessibility, sees
 * what that one does not; but their opinion of the whole is worth little, and ten of them on every change would cost
 * more than the change. So the agents whose work is to judge are called for what they know: a few, the ones this change
 * is about. They give no mark. What they saw goes to the reviewer, who has to find it in the diff before it counts.
 */
const MOST_PARTS = 3;      // of one change, for one of them: they read only the files they were called for
const MOST_POINTS = 5;     // of one of them
const LEAST_SURE = 50;
const FOR_THE_REVIEWER = 5000;

/* ------------------------------------ what a change is ------------------------------------ */

/** The change file by file: the lines that came in and went out, and whether the file is new. */
export function filesOfDiff(diff) {
  const out = [];
  for (const block of String(diff || '').split(/^(?=diff --git )/m)) {
    const to = /^\+\+\+ b\/(.+?)\t?$/m.exec(block)?.[1];
    const from = /^--- a\/(.+?)\t?$/m.exec(block)?.[1];
    const path = (to ?? from)?.trim();
    if (!path) continue;
    const lines = block.slice(Math.max(0, block.search(/^@@ /m))).split(/\r?\n/);
    const of = (sign) => lines.filter((l) => l.startsWith(sign)).map((l) => l.slice(1));
    out.push({ path, isNew: !from, added: of('+'), removed: of('-'), text: block });
  }
  return out;
}

const NEW_MODULE = /(^|\/)(__init__\.py|index\.[cm]?[jt]sx?|mod\.rs|go\.mod|package\.json|pyproject\.toml|Cargo\.toml|pom\.xml|build\.gradle(\.kts)?|composer\.json)$/;
const OPEN_TO_OTHERS = /^\s*(?:export\s|public\s|pub\s|def\s+[a-z]|class\s|func\s+(?:\([^)]*\)\s*)?[A-Z])/;
const LOOPS = /\b(?:for|while|until|loop)\b.*[({:]|\.(?:reduce|flatMap|sort)\(/;
const HARD_WORK = /\b(?:heapq|bisect|memo(?:ize)?|recurs\w*|binary.?search|priority.?queue|backtrack\w*)\b/i;

const FACTS = {
  any_code: (files) => files.some((f) => isJudged(f.path)),
  new_modules: (files) => files.some((f) => f.isNew && NEW_MODULE.test(f.path)),
  public_api_changed: (files) => files.some((f) => /(^|\/)openapi[^/]*$/i.test(f.path) || (isJudged(f.path) && !isTestPath(f.path) && [...f.added, ...f.removed].some((l) => OPEN_TO_OTHERS.test(l)))),
  deprecated_apis: (files) => files.some((f) => isJudged(f.path) && f.added.some((l) => /deprecat/i.test(l))),
  algorithmic_change: (files) => files.some((f) => isJudged(f.path) && !isTestPath(f.path) && (f.added.filter((l) => LOOPS.test(l)).length > 1 || f.added.some((l) => HARD_WORK.test(l)))),
};

const plain = (s) => ` ${String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;

/** Why this agent should read this change, and which files: `null` when it has nothing to do with it. */
export function reasonToCall(agent, files, about = '') {
  const c = agent.calledFor ?? { globs: [], words: [], facts: ['any_code'], tags: [] };
  const mine = files.filter((f) => matchesAny(f.path, agent.include?.length ? agent.include : ['**/*']) && !matchesAny(f.path, agent.exclude ?? []));
  if (!mine.length) return null;
  const byPath = mine.filter((f) => matchesAny(f.path, c.globs));
  const byWord = mine.filter((f) => isJudged(f.path) && f.added.some((l) => c.words.some((w) => l.includes(w))));
  const text = plain(`${mine.map((f) => f.path).join(' ')} ${about}`);
  const tag = c.tags.find((t) => text.includes(plain(t)));
  const fact = c.facts.find((f) => f !== 'any_code' && FACTS[f]?.(mine));
  const close = [...new Set([...byPath, ...byWord])];
  if (close.length) return { weight: 3, files: close.map((f) => f.path), why: byPath.length ? 'files' : 'words' };
  const code = mine.filter((f) => isJudged(f.path)).map((f) => f.path);
  if (fact || tag) return { weight: 2, files: code.length ? code : mine.map((f) => f.path), why: fact ?? tag };
  return c.facts.includes('any_code') && code.length ? { weight: 1, files: code, why: 'any_code' } : null;
}

/**
 * The ones to call, at most `most`: first who is called for exactly this, then who was called least so far. They take
 * turns, so where security is touched one of the places is kept for it: it must not wait for its turn.
 */
export function whoReads({ files, about = '', agents = customAgents(), most = getQualityGates().specialists }) {
  const all = agents.filter((a) => a.enabled && a.role === 'reviews')
    .map((agent) => ({ agent, call: reasonToCall(agent, files, about) }))
    .filter((r) => r.call)
    .sort((a, b) => b.call.weight - a.call.weight || (a.agent.called?.times || 0) - (b.agent.called?.times || 0) || a.agent.id.localeCompare(b.agent.id));
  const guard = most > 1 ? all.find((r) => r.call.weight === 3 && r.agent.theme === 'security') : null;
  return (guard ? [guard, ...all.filter((r) => r !== guard)] : all).slice(0, most);
}

/* ------------------------------------ what one of them is asked ------------------------------------ */

const ORDER = `You are called to read one change to the project, for what you know best. You do not give a mark and you do not decide: a reviewer does, and checks every point you make in the diff.

- Report only defects this change brings in, in your own field, that somebody would have to repair. Not style, not what was there before, not what might be nice.
- For each one: the file; "quote", one line of the diff copied exactly, the one the defect is in; what goes wrong and for whom; what to do. A point whose quote is not in the diff is thrown away.
- You see the diff and nothing else, and you have no tools. What would need the rest of the code to be certain is not a point.
- At most ${MOST_POINTS} points, the worst first. An empty list is a good answer, and the usual one.

Reply with JSON only: {"points": [{"file": "", "quote": "", "severity": "critical|high|medium|low", "problem": "", "fix": "", "sure": <0-100>}]}.`;

/** What it is told, piece by piece: the run sends these, and its page shows them. */
export function reviewPieces(id, handbook = handbookFor({ agent: id, opens: false }).text) {
  const agent = specialist(id);
  return [
    { id: 'own', text: agent?.text ?? '' },
    { id: 'skills', text: skillsInFront(id) },
    { id: 'handbook', text: handbook },
    { id: 'judge', text: ORDER },
    { id: 'data', text: DATA_RULE },
    { id: 'language', text: languageRule() },
  ].filter((p) => p.text);
}

const LEVELS = ['critical', 'high', 'medium', 'low'];
const squeeze = (s) => String(s ?? '').replace(/^[+-]/, '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Only the points about a line that is there: a file or a line it made up is the commonest mistake of a small model. */
export function pointsThatStand(points, files) {
  const kept = [];
  for (const p of Array.isArray(points) ? points : []) {
    const quote = squeeze(p?.quote);
    const file = files.find((f) => f.path === clip(p?.file, 300).replace(/\\/g, '/').replace(/^(?:[ab]\/|\.\/)/, ''));
    if (!file || quote.length < 4 || !p.problem || Number(p.sure) < LEAST_SURE) continue;
    if (![...file.added, ...file.removed].some((l) => squeeze(l).includes(quote))) continue;
    if (kept.some((k) => k.file === file.path && k.quote === quote.slice(0, 200))) continue;
    kept.push({ file: file.path, quote: quote.slice(0, 200), severity: LEVELS.includes(p.severity) ? p.severity : 'medium', problem: clip(p.problem, 500), fix: clip(p.fix, 300) });
  }
  return kept.sort((a, b) => LEVELS.indexOf(a.severity) - LEVELS.indexOf(b.severity)).slice(0, MOST_POINTS);
}

/**
 * Call them, each on the files it was called for. One that does not answer is written down and stops nothing: the
 * review that decides is made anyway.
 * @returns {Promise<{read: object[], notes: string, tokensIn: number, tokensOut: number}>}
 */
export async function askSpecialists({ diff, tasks = [], writers = [], iterationId = null, signal, logger, ask = llmText, most }) {
  const files = filesOfDiff(diff);
  const spent = { tokensIn: 0, tokensOut: 0 };
  const called = whoReads({ files, about: tasks.map((t) => `${t.title} ${t.area ?? ''}`).join(' '), ...(most == null ? {} : { most }) });
  const read = await Promise.all(called.map(async ({ agent, call }) => {
    const said = { id: agent.id, name: agent.name, why: call.why, points: [] };
    try {
      const { model } = readerFor(agent.id, 'review', writers);
      const mine = files.filter((f) => call.files.includes(f.path));
      const handbook = giveHandbook({ agent: agent.id, files: call.files, about: tasks.map((t) => t.title).join(' '), code: mine.flatMap((f) => f.added).join('\n'), room: roomFor(model) / 2, opens: false });
      const system = reviewPieces(agent.id, handbook).map((p) => p.text).join('\n\n');
      const parts = splitDiff(mine.map((f) => f.text).join(''), partFor(model, system.length));
      said.model = model;
      const all = [];
      let understood = 0;
      for (const [i, part] of parts.slice(0, MOST_PARTS).entries()) {
        const { text, usage } = await llmGate.run(() => ask({
          model, system, purpose: 'review', temperature: 0.1, schema: SPECIALIST_POINTS, whole: true, signal,
          user: `${parts.length > 1 ? `PART ${i + 1} OF ${parts.length} OF ONE CHANGE\n\n` : ''}${part}`,
        }), signal, model);
        spent.tokensIn += usage?.promptTokens || 0;
        spent.tokensOut += usage?.evalTokens || 0;
        const points = extractJson(text)?.points;
        if (Array.isArray(points)) { understood++; all.push(...points); }
      }
      // Words that are not a list of points are no answer: they must not look like "nothing wrong here".
      if (parts.length && !understood) throw new Error('the model did not answer with a list of points');
      if (parts.length > understood) said.notRead = parts.length - understood;
      said.points = pointsThatStand(all, files);
      said.dropped = all.length - said.points.length;
    } catch (err) {
      if (signal?.aborted) throw new Error('interrupted');
      said.error = err.message;
      logger?.warn?.(`${agent.id} was called on this change and did not answer: ${err.message}`);
    }
    noteCalled(agent.id, said.points.length); // also when it did not answer: another one has its turn the next time
    emit('review.specialist', { iterationId, agentId: agent.id, agentName: agent.name, points: said.points.length, worst: said.points[0]?.problem ?? null, error: said.error ?? null });
    return said;
  }));
  return { read, notes: notesOf(read), ...spent };
}

function notesOf(read) {
  const lines = read.flatMap((r) => r.points.map((p) => ({ at: LEVELS.indexOf(p.severity), text: `- [${r.id}, ${p.severity}] ${p.file}, at \`${p.quote}\`: ${p.problem}${p.fix ? ` To do: ${p.fix}` : ''}` })));
  if (!lines.length) return '';
  let left = FOR_THE_REVIEWER;
  const fit = lines.sort((a, b) => a.at - b.at).filter((l) => (left -= l.text.length + 1) >= 0);
  return 'WHAT SPECIALISTS SAW IN THIS CHANGE (each looked only at its own field and saw only the diff. These are opinions: look for each point in the diff, '
    + 'count the ones that hold, by how much they hurt, and leave out the others)\n' + fit.map((l) => l.text).join('\n');
}

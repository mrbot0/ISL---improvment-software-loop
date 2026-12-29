import fs from 'node:fs';
import path from 'node:path';
import { MAX_AGENT_STEPS, REPO_ROOT } from '../config.js';
import { fit } from '../core/conversation.js';
import { handOverHandler, handOverTool } from '../core/handover.js';
import { offLimits } from '../core/offLimits.js';
import { stepsFor } from '../core/modelRouting.js';
import { openTranscript, unfinished } from '../core/transcript.js';
import { asText, ownPass } from './instructions.js';
import { HANDBOOK_TOOL, giveHandbook, handbookHandlers } from '../handbook/forWork.js';
import { guideHandlers, guideTools, looksOnline, mayWrite, readingOrder, readingTools, researchOrder, withoutWriting, writersNear } from './roles.js';
import { ASK_TOOL, WEB_TOOLS, askHandler, webHandlers } from '../research/tools.js';
import { deskOpenToAgents } from '../research/desk.js';
import { egressPolicy } from '../core/egress.js';
import { measureDrafts } from '../tools/measure.js';
import { modelForAgent, reviewerFor } from '../core/modelAssignments.js';
import { MAX_PARTS, partFor, splitDiff } from '../iteration/verdict.js';
import { createPlan, createProposal, createRun, finishRun, linkPlanProposal, promptOfRun, reopenRun } from '../db.js';
import { emit } from '../bus.js';
import { answerLimit, chat, isTransient, toolArgs } from '../ollama.js';
import { CUT_SHORT, capFor, memoryOf, thinkingPace, watchTokens } from '../core/pace.js';
import { buildDiff, makeTools, toolSchemasFor } from '../tools/index.js';
import { headCommit } from '../sandbox/worktree.js';
import { verifyFiles } from '../sandbox/verifier.js';
import { llmText } from '../iteration/llm.js';
import { asData, toolAnswer } from '../core/untrusted.js';
import { LOOKERS, hasEyes, looksOfCommit, report, whyNotLook } from '../workbench/looks.js';
import { log } from '../logger.js';

/**
 * Run one agent to completion.
 *
 * The loop is a standard ReAct cycle: the model calls tools, we execute them and
 * feed observations back. Proposals are buffered by the tool layer and only turned
 * into DB rows once the run ends cleanly — a crashed run leaves no half-state.
 *
 * @returns {Promise<{runId:number, summary:string, proposalIds:number[], steps:number}>}
 */
export async function runAgent(whole, { trigger = 'loop', instruction = null, signal, jobId = null, lastAttempt = true } = {}) {
  let agent = whole;
  const base = headCommit();
  // A pass that was cut short goes on from its last complete step, with the drafts it had. Only on the same code.
  const before = unfinished(jobId, base);
  if (before) reopenRun(before.runId);
  const runId = before?.runId ?? createRun(agent.id, trigger, instruction);
  agent = { ...agent, ...promptOfRun(runId) }; // half of the passes follow the instructions that are being tried
  emit('agent.started', { runId, agentId: agent.id, agentName: agent.name, trigger, instruction, resumed: before?.steps ?? null });
  log.info(agent.id, `run #${runId} ${before ? `goes on from step ${before.steps}` : 'started'} (${trigger})${instruction ? `: ${instruction}` : ''}`, { agentId: agent.id, runId });

  // The model this agent's manager chose for it, fixed for the whole run.
  const choice = modelForAgent(agent.id);
  const writes = mayWrite(agent);
  // Who looks online does it itself. The others leave the question to them, if there is anybody.
  const online = looksOnline(agent) ? (egressPolicy().webSearch ? { tools: WEB_TOOLS, more: webHandlers() } : null)
    : deskOpenToAgents() ? { tools: [ASK_TOOL], more: { ask_researcher: askHandler({ by: agent.id, signal }) } } : null;
  let limit = before?.state.limit ?? MAX_AGENT_STEPS; // what an ordinary job gets: the plan says if this one is bigger
  const tools = makeTools({
    scope: agent.scope,
    agentId: agent.id,
    runId,
    maxProposals: agent.maxProposals,
    verifyBudget: 3,
    verifyFiles: (files) => {
      emit('verify.started', { runId, agentId: agent.id, paths: files.map((f) => f.path), inline: true });
      return verifyFiles(files, {
        baseCommit: base,
        onProgress: (p) => emit('verify.progress', { runId, agentId: agent.id, inline: true, ...p }),
      }).then((v) => {
        emit('verify.finished', { runId, agentId: agent.id, ok: v.ok, inline: true, failed: v.checks?.find((c) => !c.ok)?.name ?? null });
        return v;
      });
    },
    critiqueBudget: 2,
    critique: async (diff) => {
      emit('agent.critique', { runId, agentId: agent.id });
      log.info(agent.id, 'requesting red-team critique of draft', { agentId: agent.id, runId });
      // A critique is a judgement: another model makes it, not the one that wrote the draft.
      const { model } = reviewerFor('review', [choice.model]);
      const parts = splitDiff(diff, partFor(model));
      const read = parts.slice(0, MAX_PARTS);
      const said = [];
      for (const [i, part] of read.entries()) {
        const { text } = await llmText({
          model,
          purpose: 'review',
          system:
            'You are a rigorous senior reviewer red-teaming a proposed code change to the project ' +
            'under improvement. Judge it against the code in the diff and the conventions it shows — ' +
            'assume no particular stack. Find real problems only — do not nitpick style. ' +
            'Check, in order: (1) correctness bugs, (2) does it break any caller/route/export, ' +
            '(3) does it match existing conventions, (4) is it over-reaching beyond its stated goal, ' +
            '(5) security. Reply with a short numbered list of concrete concerns, most serious first. ' +
            'If the change is genuinely sound, say "No blocking concerns." Be terse.',
          user: `Review this diff${read.length > 1 ? ` (part ${i + 1} of ${read.length} of one change)` : ''}:\n\n${part}`,
          temperature: 0.2,
          whole: true,
          signal,
        });
        said.push(text.trim());
      }
      if (parts.length > read.length) said.push(`The last ${parts.length - read.length} part(s) of this diff were not read: it is too long for one change.`);
      return said.join('\n\n');
    },
    measure: (drafts, what) => measureDrafts(drafts, what, base),
    more: {
      hand_over: handOverHandler({ from: agent.id, agents: writersNear(agent.id), exists: (rel) => !offLimits(REPO_ROOT, rel) && fs.existsSync(path.join(REPO_ROOT, rel)), run: `pass #${runId}` }),
      ...guideHandlers(agent.id),
      ...handbookHandlers(agent.id),
      ...online?.more,
    },
    onProposal: (path) => emit('agent.proposal_drafted', { runId, agentId: agent.id, path }),
    onVerify: (paths) => log.info(agent.id, `self-verifying ${paths.join(', ')}`, { agentId: agent.id, runId }),
    onPlan: (p) => {
      limit = Math.max(limit, stepsFor(MAX_AGENT_STEPS, { agent: agent.id, files: p.files, steps: String(p.approach || '').split(/\n|(?<=\.)\s+/).filter((x) => x.trim()) }));
      emit('agent.plan', { runId, agentId: agent.id, title: p.title, criticality: p.criticality });
      // Extended, structured logging of the decision: the critical task + weighed trade-offs.
      log.info(agent.id, `PLAN [${p.criticality}] ${p.title}`, { agentId: agent.id, runId, data: { approach: p.approach, files: p.files, pros: p.pros, cons: p.cons, risks: p.risks } });
      log.debug(agent.id, `plan trade-offs — pros: ${p.pros.join('; ')} | cons: ${p.cons.join('; ')}`, { agentId: agent.id, runId });
    },
  });

  // What it learned from past rejections, what landed, the project, its memory: see `ownPass`.
  const messages = [
    { role: 'system', content: asText(ownPass(agent, instruction, { model: choice.model, handbook: giveHandbook })) },
    {
      role: 'user',
      content: [
        `Your objective for this run:`,
        agent.objective,
        instruction ? `\nThe operator has given you a specific instruction, which overrides the objective above:\n${instruction}` : '',
        ...(writes ? [
          `\nWorkflow: orient (list_files/outline) → gather evidence (read_file/search_code/find_references) → ` +
            `pick the single most CRITICAL improvement and commit to it with submit_plan (weighing pros & cons) → ` +
            `implement with stage_edit → prove it with verify_change → get a second opinion with critique_change → finish.`,
          `You may propose at most ${agent.maxProposals} change(s). Plan before you act; verify before you propose.`,
        ] : [`\n${looksOnline(agent) ? researchOrder : readingOrder}`]),
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  if (LOOKERS.has(agent.id) && !before && !whyNotLook(REPO_ROOT)) {
    const seen = await looksOfCommit(base, { signal }).catch(() => []);
    if (seen.length) {
      messages[1].content += `\n\nWhat a browser measures on the pages as they are now, without the server behind them:\n${asData(report(seen), 'the pages')}`;
      if (hasEyes(choice.model)) messages[1].images = seen.slice(0, 2).map((l) => l.png.toString('base64'));
    }
  }
  const every = toolSchemasFor(agent.id, [handOverTool(agent.id, writersNear(agent.id)), ...guideTools(agent.id), HANDBOOK_TOOL, ...(online?.tools ?? [])]);
  const schemas = writes ? every : readingTools(every);
  if (!writes) withoutWriting(tools); // not offered, and not there if it asks all the same
  const transcript = before?.transcript ?? openTranscript({ runId, jobId, agentId: agent.id, model: choice.model, base, title: instruction }, messages);
  let turn = []; // what is said in the step being done, as it was said: `messages` gets shorter as it grows
  const say = (m, raw = m) => { messages.push(m); turn.push(raw); };
  if (before) {
    tools.__restore(before.state.tools);
    for (const m of before.messages) {
      if (m.role === 'tool') messages.push({ role: 'tool', tool_name: m.tool, content: toolAnswer(m.tool, m.args, m.content) });
      else messages.push({ role: m.role, content: m.content, ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}) });
    }
    say({ role: 'user', content: 'ISL was stopped in the middle of this run. Everything above is what you had done, and your drafts are still there. Go on from where you were.' });
    fit(messages, memoryOf(choice.model, messages, schemas, answerLimit()));
  }

  const remembers = () => memoryOf(choice.model, messages, schemas, answerLimit());
  const pace = thinkingPace();
  const overCap = watchTokens(capFor(agent.id));
  let stopped = null; // why it had to end early
  let steps = before?.steps ?? 0;
  let nudges = 0;
  let summary = null;
  let error = null;
  let interrupted = false; // the model went away: the same work can go on later
  let tokensIn = before?.state.tokensIn ?? 0;
  let tokensOut = before?.state.tokensOut ?? 0;
  let llmCalls = before?.state.llmCalls ?? 0;
  const endStep = () => { transcript.step(steps, turn, { tools: tools.__state(), limit, tokensIn, tokensOut, llmCalls }); turn = []; };

  try {
    while (steps < limit) {
      if (signal?.aborted) throw new Error('cancelled');
      steps++;
      if (limit - steps === 3) {
        say({ role: 'user', content: `You have ${limit - steps + 1} steps left. ${writes ? 'Bring what you have to an end: verify it, then call finish. If nothing is worth proposing, say so in finish.' : 'Bring it to an end: call finish with what you have found, and what you could not check.'}` });
      }

      const { content, thinking, toolCalls, usage, cut } = await chat({
        messages,
        model: choice.model,
        purpose: 'agent',
        tools: schemas,
        think: pace.on,
        signal,
        onToken: (text, kind) => emit('agent.token', { runId, agentId: agent.id, text, kind }),
      });
      llmCalls++;
      tokensIn += usage?.promptTokens || 0;
      tokensOut += usage?.evalTokens || 0;

      // Keep the assistant turn in history so the model sees its own tool calls.
      const answer = { role: 'assistant', content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) };
      say(answer, { ...answer, ...(thinking ? { thinking } : {}) });
      if (thinking) emit('agent.thought', { runId, agentId: agent.id, thinking: thinking.slice(0, 4000) });

      if (!toolCalls.length) {
        // No tool call this turn. If the model actually said something, treat it
        // as its closing summary. But a thinking-enabled model often ends a turn
        // with reasoning and empty content — ending there would waste the whole
        // run. Nudge it once or twice to commit to finish() or propose_change.
        if (content.trim() && !cut) {
          summary = content.trim();
          break;
        }
        if (nudges++ < 2) {
          emit('agent.nudged', { runId, agentId: agent.id, nudge: nudges });
          say({
            role: 'user',
            content: cut ? CUT_SHORT : !writes
              ? 'You did not call a tool. Go on reading, or call finish(summary) with your answer: the conclusion, the reasons with file and line, what you could not check.'
              : 'You did not call a tool. You must now either call propose_change with a concrete ' +
                'improvement, or call finish(summary) describing what you examined and why nothing ' +
                'needs changing. Do not reply in prose — call one of those tools.',
          });
          pace.deep();
          endStep();
          continue;
        }
        summary = 'Run ended without a decision after repeated nudges.';
        break;
      }

      let finished = false;
      const did = [];
      for (const call of toolCalls) {
        const name = call.function?.name;
        const args = toolArgs(call);
        emit('agent.tool_call', { runId, agentId: agent.id, tool: name, args: preview(args) });
        if (name === 'propose_change')
          log.info(agent.id, `proposing change to ${args.path}: ${args.title}`, { agentId: agent.id, runId });

        const fn = tools[name];
        let observation;
        if (!fn || name.startsWith('__')) {
          observation = `Unknown tool: ${name}. Available: ${schemas.map((t) => t.function.name).join(', ')}`;
        } else {
          try {
            observation = await fn(args);
          } catch (err) {
            // Tool errors are observations, not failures — the model can recover.
            observation = `Error: ${err.message}`;
          }
        }

        if (typeof observation === 'string' && observation.startsWith('__FINISH__')) {
          summary = observation.slice('__FINISH__'.length);
          finished = true;
          observation = 'Run complete.';
        }

        did.push({ name, said: observation });
        emit('agent.tool_result', { runId, agentId: agent.id, tool: name, result: String(observation).slice(0, 600) });
        say({ role: 'tool', tool_name: name, content: toolAnswer(name, args, observation) }, { role: 'tool', tool: name, args, content: String(observation) });
      }
      if (finished) { endStep(); break; }
      pace.after(did);
      if (cut) { say({ role: 'user', content: CUT_SHORT }); pace.deep(); }
      const over = overCap(tokensIn + tokensOut);
      if (over) {
        say({ role: 'user', content: over.say });
        pace.deep();
        limit = Math.min(limit, steps + over.steps);
        stopped = over.why;
        log.warn(agent.id, over.why, { agentId: agent.id, runId });
      }
      endStep();
      fit(messages, remembers());
    }

    if (summary === null) summary = stopped ?? `Stopped after reaching the ${limit}-step limit.`;
  } catch (err) {
    error = err.message;
    interrupted = !signal?.aborted && (isTransient(err) || err.name === 'BudgetReached');
    emit('agent.error', { runId, agentId: agent.id, error: err.message });
    log.error(agent.id, `run #${runId} failed: ${err.message}`, { agentId: agent.id, runId });
  }

  // Persist whatever the agent drafted, even if the loop later errored.
  // Cut short, it will be taken up again: its drafts wait for that, and are not proposals yet.
  const waits = interrupted && jobId != null && !lastAttempt;
  const drafted = waits ? [] : tools.__collect();
  const proposalIds = [];

  // Persist the implementation plan (the critical task + weighed trade-offs).
  const draftedPlan = waits ? null : tools.__plan?.();
  let planId = null;
  if (draftedPlan) {
    planId = createPlan({ runId, agentId: agent.id, ...draftedPlan });
  }

  for (const d of drafted) {
    const { diff, additions, deletions } = buildDiff([d]);
    const id = createProposal({
      runId,
      agentId: agent.id,
      title: d.title,
      rationale: d.rationale,
      severity: d.severity,
      confidence: d.confidence ?? null,
      files: [{ path: d.path, newContent: d.newContent, oldContent: d.oldContent, isNew: d.isNew }],
      diff,
      additions,
      deletions,
      baseCommit: base,
    });
    proposalIds.push(id);
    if (planId) linkPlanProposal(planId, id);
    emit('proposal.created', {
      runId,
      agentId: agent.id,
      proposalId: id,
      title: d.title,
      severity: d.severity,
      path: d.path,
      additions,
      deletions,
    });
  }

  transcript.step(steps, turn);
  transcript.close(signal?.aborted ? 'cancelled' : error ? 'error' : 'done');
  finishRun(runId, { status: error ? 'error' : 'done', summary, error, steps, tokensIn, tokensOut, llmCalls });
  if (!error)
    log.info(agent.id, `run #${runId} done · ${proposalIds.length} proposal(s) · ${steps} steps · ${tokensIn + tokensOut} tokens`, {
      agentId: agent.id,
      runId,
    });
  emit('agent.finished', {
    runId,
    agentId: agent.id,
    agentName: agent.name,
    status: error ? 'error' : 'done',
    summary,
    error,
    steps,
    tokensIn,
    tokensOut,
    llmCalls,
    proposals: proposalIds.length,
  });

  return { runId, summary, proposalIds, steps, error, interrupted, tokensIn, tokensOut, llmCalls };
}

/** Tool args go to the UI — keep giant file bodies out of the event stream. */
function preview(args) {
  const out = {};
  for (const [k, v] of Object.entries(args ?? {})) {
    out[k] = typeof v === 'string' && v.length > 200 ? `${v.slice(0, 200)}… (${v.length} chars)` : v;
  }
  return out;
}

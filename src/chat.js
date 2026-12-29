import path from 'node:path';
import { can } from './platform/rbac.js';
import { ACTIVE_PROJECT_ID, REPO_ROOT, ollama } from './config.js';
import { describeShape, exampleGlob, repoShape } from './core/projectRoots.js';
import { chat as ollamaChat, toolArgs } from './ollama.js';
import {
  getAgent,
  getAllManagerBriefs,
  getProposal,
  listAgents,
  listProposals,
  listRuns,
  updateAgent,
} from './db.js';
import { approveProposal, rejectProposal } from './apply.js';
import { orchestrator } from './orchestrator.js';
import { controller } from './core/controller.js';
import { verifyProposal } from './sandbox/verifier.js';
import { onboardingStatus, projectContextBlurb, buildContext } from './context/contextManager.js';
import { getCodeStats } from './context/codeScan.js';
import { hasPages, readPage } from './connect/outsidePages.js';
import { queryIndex } from './context/knowledgeIndex.js';
import { HANDBOOK_TOOL, handbookHandlers } from './handbook/forWork.js';
import { PAGE_TOOL } from './iteration/sandboxTools.js';
import { DATA_RULE, asData, toolAnswer } from './core/untrusted.js';
import { askOnline } from './research/desk.js';
import { inWords } from './research/notes.js';
import { complianceReport, startComplianceCheck } from './bestpractices/complianceManager.js';
import { reliabilityReport } from './reliability/reliabilityManager.js';
import { landedCommits } from './summary.js';
import { researchProposals } from './iteration/researcher.js';
import { makeTools } from './tools/index.js';
import { listProjects, getProject } from './platform/projects.js';
import { activateProject, getActiveProject, whetherItCanOpen } from './platform/activeProject.js';
import { followAdvice } from './platform/routes/managerRoutes.js';
import { decideAdvice } from './managers/advice.js';
import { questionsFor } from './managers/duties.js';
import { runningManagers as managers } from './managers/index.js';
import { log } from './logger.js';
import { getIteration, listIterations, listPhases, listTasks } from './db_iteration.js';
import { roomForTalk, tokensIn, usualContext } from './core/modelContext.js';
import { effectiveModels, getDetected } from './core/models.js';
import { assignmentsSnapshot, managerOf, modelForAgent } from './core/modelAssignments.js';
import { collectInbox } from './platform/inbox.js';
import { addToThread, cardsOf, namedIn, openThread, saidIn } from './chatThreads.js';

const SYSTEM = `
You are Alfred — the operations assistant for ISL, an autonomous software-improvement platform.
The operator talks to you to understand and steer the improvement of the ACTIVE PROJECT's code.

You can: explain what the project is and its risks; steer the agents (change focus, scope, run
them); start/stop the improvement loop; review and land proposed changes; run online feature
research; run a best-practice compliance check across all the project's languages; report what has
shipped; and switch between projects.

BEHAVIOUR
- For what waits for the operator, call get_inbox first.
- Use your tools to read real state before answering. Never guess a proposal's status, an agent's
  scope, the loop state, or the project's languages — look it up.
- Act when the operator clearly asks you to. Ask first only when the request is ambiguous or destructive.
- approve_proposal LANDS CODE, and switch_project changes the runtime for everyone. Only call these
  when the operator explicitly asked for that exact action. If a proposal failed verification, say so
  and make them confirm before approving anyway.
- What the active project is made of is stated at the end of this message, read from its files. Do not
  assume any other language, framework, folder or service.
- For a question on a language, a framework, a weakness or good practice in general, call open_handbook before
  you answer, and say which page it comes from. What THIS project does is in its files: read those.
- When you change an agent's scope/objective, restate the new value so the operator can catch a mistake.
- Name a proposal or a run with its number after a hash, as in #12: the operator then gets a card with its buttons.
- When the message says "this" (this run, this proposal), it is what the operator has open, stated at the end.
- Be concise. The operator reads you in a sidebar, not a report. Answer in the operator's language.
`.trim();

const WAITS_FOR_ANSWER = 75_000; // for a question left to who looks online: then the answer is on its page

/** The standing instructions, then the project as its own files and its profile describe it. */
export function systemPrompt() {
  const name = getActiveProject()?.project?.name || path.basename(REPO_ROOT);
  return [
    `${SYSTEM}\n${DATA_RULE}`,
    `ACTIVE PROJECT: ${name}\n${describeShape(repoShape(REPO_ROOT))}`,
    projectContextBlurb() || 'This project has no profile yet: what it is for is known only from its files. Read its README before you say anything about it, and tell the operator that build_context makes a profile.',
  ].join('\n\n');
}

const TOOLS = [
  HANDBOOK_TOOL,
  {
    type: 'function',
    function: {
      name: 'get_status',
      description: 'Current fleet status: loop state, interval, queue, pending backlog, apply mode.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_inbox',
      description: 'Everything that waits for a person, most urgent first: proposals, questions, managers in alarm, runs that ended badly, releases, missing models. Use it for "what is waiting for me?".',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_agents',
      description: 'The agents, one line each: id, name, what it is for, and whether it is off.',
      parameters: { type: 'object', properties: { about: { type: 'string', description: 'Only those whose id, name or purpose has these words, e.g. "security".' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_agent',
      description: 'All about one agent: its objective, the files it may change, its manager and the model it works with.',
      parameters: { type: 'object', properties: { agent_id: { type: 'string', description: 'An id of list_agents, e.g. "security"' } }, required: ['agent_id'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'configure_agent',
      description:
        'Change what an agent works on. Supply only the fields you want to change. ' +
        'Use this to redirect an agent ("focus on the payments routes") or park it.',
      parameters: {
        type: 'object',
        properties: {
          agent_id: { type: 'string', description: 'The agent id — call list_agents to see valid ids.' },
          objective: { type: 'string', description: 'The new objective, written as an instruction to the agent.' },
          enabled: { type: 'boolean' },
          include_globs: {
            type: 'array',
            items: { type: 'string' },
            get description() { return `Files the agent may modify, as globs of folders that exist, e.g. ["${exampleGlob(repoShape(REPO_ROOT))}"]`; },
          },
          exclude_globs: { type: 'array', items: { type: 'string' } },
          max_proposals: { type: 'integer', description: 'Proposals per run, 1-5' },
        },
        required: ['agent_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_agent',
      description: 'Queue an agent to run now, optionally with a one-off instruction that overrides its objective.',
      parameters: {
        type: 'object',
        properties: {
          agent_id: { type: 'string' },
          instruction: { type: 'string', description: 'Optional task for this run only.' },
        },
        required: ['agent_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'control_loop',
      description: 'Start or stop the automatic improvement loop, change its interval, or cancel the running agent.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['start', 'stop', 'cancel_current'] },
          interval_seconds: { type: 'integer', description: 'Optional: set the tick interval (min 30).' },
        },
        required: ['action'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_proposals',
      description: 'List proposals, newest first. Filter by status to find what needs review.',
      parameters: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['verifying', 'verified', 'failed', 'approved', 'rejected', 'applied', 'stale'],
          },
          agent_id: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_proposal',
      description: 'Full detail for one proposal: rationale, diff, and the verification output.',
      parameters: {
        type: 'object',
        properties: { proposal_id: { type: 'integer' } },
        required: ['proposal_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'approve_proposal',
      description:
        'APPROVE AND LAND a proposal. This writes code (commits it to a branch, or to the working tree). ' +
        'Only ever call this when the operator explicitly asked you to approve that exact proposal.',
      parameters: {
        type: 'object',
        properties: { proposal_id: { type: 'integer' }, note: { type: 'string' } },
        required: ['proposal_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'reject_proposal',
      description: 'Reject a proposal with a reason. Safe — nothing is written.',
      parameters: {
        type: 'object',
        properties: { proposal_id: { type: 'integer' }, reason: { type: 'string' } },
        required: ['proposal_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'reverify_proposal',
      description: 'Re-run lint and tests for a proposal in a fresh sandbox. Use after the base branch has moved.',
      parameters: {
        type: 'object',
        properties: { proposal_id: { type: 'integer' } },
        required: ['proposal_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_run',
      description: 'One run of the loop: its plan, what each check said, its score, and why it failed if it did. Without a number: the last runs.',
      parameters: { type: 'object', properties: { run_id: { type: 'integer' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'recent_activity',
      description: 'The last few agent runs and what they concluded.',
      parameters: { type: 'object', properties: { limit: { type: 'integer' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_project_context',
      description: 'What the active project IS: profile (purpose, objective, stack, key flows), documentation status, and any open onboarding questions.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_code_composition',
      description: 'The languages in the project and their share of the code (files and lines), including proprietary languages like ABAP.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_knowledge',
      description: 'Semantic search over the whole codebase (files + key symbols) AND the fleet\'s learned lessons. Use it to answer "where is X handled?", "which files touch Y?", or to ground any answer about the code in the actual architecture, ranked by relevance.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Natural-language description of what to find.' } },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_files',
      description: 'The files of the project, by glob.',
      parameters: { type: 'object', properties: { glob: { type: 'string', description: 'e.g. "**/*.md" or "src/**"' } } },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a file of the project: its README to know what it is, or the code a question is about. Never files with secrets.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'From the root of the project, e.g. "README.md"' }, start_line: { type: 'integer' }, end_line: { type: 'integer' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_compliance',
      description: 'Best-practice compliance: score, open violations by language, and the top findings.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_compliance_check',
      description: 'Audit the project code against best practices for every language it uses. Runs in the background.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_research',
      description: 'Search the web for the best features to add to this kind of project and land ideas in the backlog. Background.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ask_researcher',
      description: 'Leave a question to an agent that looks online and answers with the source of each thing: a library, a standard, how others solved something, similar products. Whoever is free takes it. Not for what is in the project.',
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'One precise question, with exact names and versions. Never names of customers or people, keys or code of the project.' },
          why: { type: 'string', description: 'What the answer is for.' },
          deep: { type: 'boolean', description: 'true to have it studied: more pages and a second search.' },
        },
        required: ['question'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'build_context',
      description: 'Re-analyse the project documentation and rebuild the context profile and onboarding questions. Background.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_reliability',
      description: 'Fleet reliability: error clusters, anomalies and open improvement signals.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_shipped_summary',
      description: 'What has actually landed: committed improvements with totals (files, churn, score).',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_models',
      description: 'The models installed on this computer and which one works for each step, for you and for the agents. Says when one that was chosen is not installed and what takes its place.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_managers',
      description: 'What every agent manager says now: its state, its advice (with ids) and the questions it can answer.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ask_manager',
      description: 'Ask a manager one of the questions it can answer (see list_managers). The answer is computed from the data.',
      parameters: { type: 'object', properties: { manager: { type: 'string' }, question: { type: 'string', description: 'The key of the question' } }, required: ['manager', 'question'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'decide_advice',
      description: 'Follow, postpone or close an advice of a manager. "follow" also does what the advice says. Only when the operator explicitly asked for it.',
      parameters: {
        type: 'object',
        properties: {
          advice_id: { type: 'integer' }, decision: { type: 'string', enum: ['follow', 'postpone', 'close'] },
          reason: { type: 'string', description: 'Needed to close: the words of the operator' }, days: { type: 'integer', description: 'For postpone' },
        },
        required: ['advice_id', 'decision'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_projects',
      description: 'All projects ISL manages, and which one is active.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'switch_project',
      description: 'Change the ACTIVE project (re-points the whole runtime). Refused while an iteration is running. Only when explicitly asked.',
      parameters: { type: 'object', properties: { project_id: { type: 'string' } }, required: ['project_id'] },
    },
  },
];

/** Reading the files of the project, with the limits the agents have: nothing outside of it, and no secrets. */
const theFiles = makeTools({ scope: null });

const J = (v) => JSON.stringify(v, null, 1);
const NOT_THE_CODE = 'not shown: the role of the signed-in user does not include reading the code';
const few = (list) => (list.length > 15 ? [...list.slice(0, 15), `… and ${list.length - 15} more`] : list);

const HANDLERS = {
  ...handbookHandlers('assistant'),
  get_status: () => J(controller.state()),

  get_inbox: () => {
    const { items, counts, unavailable } = collectInbox();
    if (!items.length && !unavailable.length) return 'Nothing is waiting for a person.';
    return J({
      counts,
      waiting: items.slice(0, 20).map((i) => ({ id: i.id, urgency: i.level, what: i.title, detail: i.detail ?? undefined, page: i.to, for: i.forName })),
      ...(items.length > 20 ? { and_more: items.length - 20 } : {}),
      ...(unavailable.length ? { could_not_be_read: unavailable } : {}),
    });
  },

  // One line each: with the files of every agent it is longer than a model on this computer can read.
  list_agents: ({ about }) => {
    const words = String(about ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const all = listAgents();
    const found = all.filter((a) => { const text = `${a.id} ${a.name} ${a.description}`.toLowerCase(); return words.every((w) => text.includes(w)); });
    if (!found.length) return `No agent is about "${about}". Call it without words to see all ${all.length}.`;
    return `${found.length} of ${all.length} agents:\n${found.map((a) => `${a.id} · ${a.name}${a.enabled ? '' : ' (off)'}: ${String(a.description || '').slice(0, 110)}`).join('\n')}`;
  },

  get_agent: ({ agent_id }) => {
    const a = getAgent(agent_id);
    if (!a) return `Unknown agent: ${agent_id}`;
    return J({ id: a.id, name: a.name, enabled: a.enabled, manager: managerOf(a.id) || undefined, model: modelForAgent(a.id).model, for: a.description, objective: a.objective, may_change: few(a.scope.include), never: few(a.scope.exclude), proposals_per_run: a.maxProposals });
  },

  configure_agent: ({ agent_id, objective, enabled, include_globs, exclude_globs, max_proposals }) => {
    if (!getAgent(agent_id)) return `Unknown agent: ${agent_id}`;
    const patch = {};
    if (objective !== undefined) patch.objective = objective;
    if (enabled !== undefined) patch.enabled = !!enabled;
    if (max_proposals !== undefined) patch.maxProposals = Math.min(5, Math.max(1, max_proposals));
    if (include_globs || exclude_globs) {
      patch.scope = {};
      if (include_globs) patch.scope.include = include_globs;
      if (exclude_globs) patch.scope.exclude = exclude_globs;
    }
    if (!Object.keys(patch).length) return 'Nothing to change — no fields supplied.';
    const a = updateAgent(agent_id, patch, { by: 'chat' });
    return `Updated. ${J({ id: a.id, enabled: a.enabled, objective: a.objective, scope: a.scope, maxProposals: a.maxProposals })}`;
  },

  run_agent: ({ agent_id, instruction }) => {
    if (!getAgent(agent_id)) return `Unknown agent: ${agent_id}`;
    const r = orchestrator.enqueue(agent_id, { trigger: 'chat', instruction: instruction || null });
    return `Queued ${agent_id} at position ${r.position}.${instruction ? ` Instruction: "${instruction}"` : ''}`;
  },

  // One loop, one switch — this drives the unified pipeline, not a second engine.
  control_loop: ({ action, interval_seconds }) => {
    if (interval_seconds) controller.setInterval(interval_seconds);
    if (action === 'start') return J(controller.start());
    if (action === 'stop') return J(controller.stop());
    if (action === 'cancel_current') return J(controller.cancel());
    return `Unknown action: ${action}`;
  },

  list_proposals: ({ status, agent_id }) => {
    const rows = listProposals({ status, agentId: agent_id, limit: 25 });
    if (!rows.length) return 'No proposals match.';
    return J(
      rows.map((p) => ({
        id: p.id,
        agent: p.agentId,
        status: p.status,
        severity: p.severity,
        title: p.title,
        files: p.paths,
        churn: `+${p.additions}/-${p.deletions}`,
      })),
    );
  },

  get_proposal: ({ proposal_id }, { user } = {}) => {
    const p = getProposal(proposal_id);
    if (!p) return `No such proposal: ${proposal_id}`;
    const v = p.verification;
    return J({
      id: p.id,
      agent: p.agentId,
      status: p.status,
      severity: p.severity,
      title: p.title,
      rationale: p.rationale,
      files: p.paths,
      churn: `+${p.additions}/-${p.deletions}`,
      verification: v
        ? { ok: v.ok, skipped: v.skipped ?? false, checks: v.checks?.map((c) => ({ name: c.name, ok: c.ok })) }
        : null,
      failureOutput: v?.checks?.find((c) => !c.ok)?.output?.slice(-1500) ?? null,
      diff: !can(ACTIVE_PROJECT_ID, user, 'code.read') ? NOT_THE_CODE : p.diff.length > 6000 ? `${p.diff.slice(0, 6000)}\n…[diff truncated, open it in the dashboard]` : p.diff,
    });
  },

  approve_proposal: async ({ proposal_id, note }) => {
    const p = getProposal(proposal_id);
    if (!p) return `No such proposal: ${proposal_id}`;
    try {
      const r = await approveProposal(proposal_id, { note: note || 'approved via chat' });
      return `Approved and landed #${proposal_id} → ${r.apply.ref} (mode: ${r.apply.mode}).`;
    } catch (err) {
      return `Could not approve #${proposal_id}: ${err.message}`;
    }
  },

  reject_proposal: ({ proposal_id, reason }) => {
    if (!getProposal(proposal_id)) return `No such proposal: ${proposal_id}`;
    rejectProposal(proposal_id, reason || 'rejected via chat');
    return `Rejected #${proposal_id}.`;
  },

  reverify_proposal: async ({ proposal_id }) => {
    if (!getProposal(proposal_id)) return `No such proposal: ${proposal_id}`;
    const v = await verifyProposal(proposal_id);
    return `Re-verified #${proposal_id}: ${v.ok ? 'PASS' : 'FAIL'}. ${J(v.checks?.map((c) => ({ [c.name]: c.ok })) ?? [])}`;
  },

  get_run: ({ run_id }, { user } = {}) => {
    if (!run_id) return J(listIterations(8).map((r) => ({ id: r.id, status: r.status, title: r.planTitle, score: r.scores.total, files: r.filesChanged, failure: r.failure?.title })));
    const r = getIteration(run_id, { withDiff: true });
    if (!r) return `No such run: ${run_id}`;
    return J({
      id: r.id, status: r.status, title: r.planTitle, scores: r.scores, lowest_total: r.scoreRule?.bar,
      files: r.filesChanged, churn: `+${r.additions}/-${r.deletions}`, commit: r.commitSha,
      steps: listPhases(r.id).map((p) => ({ step: p.phase, status: p.status, score: p.score, says: p.summary })),
      tasks: listTasks(r.id).map((t) => ({ title: t.title, agent: t.agent, status: t.status, files: t.files })),
      failure: r.failure && { title: r.failure.title, explanation: r.failure.explanation, remedy: r.failure.remedy }, error: r.error,
      diff: !can(ACTIVE_PROJECT_ID, user, 'code.read') ? NOT_THE_CODE : r.diff?.length > 6000 ? `${r.diff.slice(0, 6000)}\n…[the rest is in the dashboard]` : r.diff,
    });
  },

  recent_activity: ({ limit = 8 }) =>
    J(
      listRuns(Math.min(20, limit)).map((r) => ({
        run: r.id,
        agent: r.agentId,
        status: r.status,
        trigger: r.trigger,
        steps: r.steps,
        summary: r.summary?.slice(0, 300),
      })),
    ),

  get_project_context: () => {
    const s = onboardingStatus();
    return J({
      profile: s.profile,
      documents: s.documents,
      pendingQuestions: s.pending,
      openQuestions: s.questions.filter((q) => !q.answer).map((q) => q.question),
    });
  },

  read_company_page: readPage,

  search_knowledge: async ({ query }) => {
    if (!query || !String(query).trim()) return 'query is required';
    const { results, mode } = await queryIndex(String(query), { k: 8 });
    if (!results?.length) return `No matches for "${query}".`;
    return J({
      mode,
      results: results.map((r) => ({
        kind: r.kind,
        title: r.title,
        ...(r.line ? { symbol: r.symbol ?? undefined, lines: `${r.line}-${r.endLine}` } : {}),
        symbols: r.symbols?.slice(0, 6),
        snippet: ['memory', 'page', 'research'].includes(r.kind) ? r.snippet : undefined,
        ...(r.kind === 'page' ? { page: r.page, url: r.url ?? undefined } : r.kind === 'research' ? { url: r.url ?? undefined } : {}),
        score: r.score,
      })),
    });
  },

  list_files: (args) => theFiles.list_files(args),
  read_file: (args) => theFiles.read_file(args),

  get_code_composition: () => {
    const cs = getCodeStats();
    if (!cs) return 'No code scan yet — run build_context first.';
    return J({
      files: cs.totalFiles,
      lines: cs.totalLines,
      languages: cs.byLanguage.filter((l) => l.pct != null).map((l) => ({ language: l.lang, pct: l.pct, lines: l.lines })),
    });
  },

  get_compliance: () => {
    const r = complianceReport();
    return J({
      score: r.lastRun?.score ?? null,
      openViolations: r.openViolations,
      byLanguage: r.byLanguage,
      top: r.findings.slice(0, 8).map((f) => ({ language: f.language, severity: f.severity, title: f.title, file: f.relPath })),
    });
  },

  run_compliance_check: () => {
    if (!startComplianceCheck()) return 'A best-practice compliance check is already running; ask get_compliance shortly.';
    return 'Started a best-practice compliance check across the project languages. It runs in the background; ask get_compliance shortly.';
  },

  run_research: () => {
    researchProposals({ count: 8 }).catch((e) => log.error('chat', `research failed: ${e.message}`));
    return 'Started online feature research, including what similar projects offer. Idea proposals will appear on the Proposals page shortly.';
  },

  ask_researcher: async ({ question, why, deep }, { user } = {}) => {
    const asked = askOnline({ question, why, depth: deep === true ? 'deep' : 'quick', by: user?.email || 'operator' });
    let timer;
    const late = new Promise((r) => { timer = setTimeout(() => r(null), WAITS_FOR_ANSWER); });
    const n = await Promise.race([asked.answer, late]).finally(() => clearTimeout(timer));
    if (!n) return `Somebody is looking for it: it takes some minutes. The answer will be on the Research page, as question ${asked.id}.`;
    if (n.state !== 'done') return `Nobody found it: ${n.note ?? 'no page answers it'}. Say so, and do not answer from memory as if it had been found.`;
    return `Found online. Give the address of each thing you repeat.\n${asData(inWords(n), `research "${n.question.slice(0, 80)}"`)}`;
  },

  build_context: () => {
    buildContext({ force: true }).catch((e) => log.error('chat', `context build failed: ${e.message}`));
    return 'Rebuilding the project context from its documentation. Ask get_project_context shortly.';
  },

  get_reliability: () => {
    const r = reliabilityReport();
    return J({
      errors24h: r.errors24h,
      clusters: r.clusters.slice(0, 6).map((c) => ({ count: c.count, sample: c.sample?.slice(0, 100) })),
      anomalies: r.anomalies.slice(0, 6).map((a) => ({ kind: a.kind, message: a.message })),
      signals: r.signals.slice(0, 6).map((s) => s.recommendation),
    });
  },

  get_shipped_summary: () => {
    const { commits, totals } = landedCommits({ limit: 60 });
    return J({
      totals,
      recent: commits.slice(0, 10).map((c) => ({ sha: c.sha, title: c.title, score: c.score, churn: `+${c.additions}/-${c.deletions}` })),
    });
  },

  get_models: () => {
    const { default: base, chat, embed, roles } = effectiveModels();
    const by = Object.groupBy(assignmentsSnapshot({ historyLimit: 1 }).agents, (a) => a.model);
    return J({
      installed: (getDetected()?.models ?? []).map((m) => ({ model: m.id, size: m.params ?? undefined, runs_elsewhere: m.remote || undefined, only_for_search: m.embedding || undefined })),
      in_use: { default: base, you: chat, search_by_meaning: embed, ...roles },
      agents: Object.entries(by).map(([model, list]) => ({ model, agents: list.length, ...(list.length <= 12 ? { which: list.map((a) => a.agent) } : {}) })),
      changed_in: 'the Models page',
    });
  },

  list_managers: () =>
    J(getAllManagerBriefs().map((b) => ({
      name: b.name, enabled: b.enabled !== false, status: b.status, says: b.headline,
      advice: (b.advice || []).map((a) => ({ id: a.id, text: a.text, does: a.action?.do ?? null })),
      can_answer: questionsFor(b.name),
    }))),

  ask_manager: ({ manager, question }) => {
    const m = managers()?.byName?.[manager];
    if (!m) return `Unknown manager: ${manager}`;
    if (!questionsFor(manager).some((q) => q.key === question)) return `${manager} cannot answer that. It can answer: ${questionsFor(manager).map((q) => q.key).join(', ')}`;
    return m.answerTo(question)?.summary ?? 'It has nothing to say about this yet.';
  },

  decide_advice: async ({ advice_id, decision, reason, days }, { user } = {}) => {
    const by = user?.email || 'chat';
    if (decision === 'follow') {
      const { said, advice } = await followAdvice(advice_id, { user, by });
      return said || `Marked as done: ${advice.text}`;
    }
    const a = decideAdvice(advice_id, { decision, reason, days, by });
    return `${decision === 'close' ? 'Closed' : 'Put off'}: ${a.text}`;
  },

  list_projects: () =>
    J({
      active: getActiveProject()?.project?.id ?? null,
      projects: listProjects({ includeArchived: false }).map((p) => ({ id: p.id, name: p.name, path: p.codePath, contextReady: p.contextReady })),
    }),

  switch_project: ({ project_id }, { user } = {}) => {
    if (!getProject(project_id)) return `Unknown project: ${project_id}`;
    if (!can(project_id, user, 'loop.run')) return 'Refused: the signed-in user may not open that project for the fleet.';
    if (controller.state().running) return 'An iteration is running — cancel it before switching projects.';
    whetherItCanOpen(getProject(project_id));
    const wasRunning = controller.desiredRunning === true || controller.state().looping;
    controller.stop({ persist: false }); // incidental stop for the DB swap, not an operator stop
    const active = activateProject(project_id);
    controller.projectChanged();
    if (wasRunning) controller.start();
    return `Switched active project to ${active.project.name} (${active.config.repoRoot}).`;
  },
};

/** Asking Alfred must not be a way around one's own role: same capabilities as the buttons. */
export const TOOL_CAPS = {
  list_files: 'code.read',
  read_file: 'code.read',
  configure_agent: 'agents.write',
  run_agent: 'agents.run',
  control_loop: 'loop.run',
  approve_proposal: 'review.decide',
  reject_proposal: 'review.decide',
  reverify_proposal: 'loop.run',
  run_compliance_check: 'loop.run',
  run_research: 'research.run',
  ask_researcher: 'research.run',
  build_context: 'context.write',
  switch_project: 'loop.run',
  decide_advice: 'scope.write',
};

/**
 * What the assistant is given to work with. The descriptions of all the tools are some three thousand tokens: read
 * without noticing by a model that reads thirty thousand, and half of what a small one can hold. There it gets the
 * ones that answer most questions, and one more that hands out the others by subject.
 */
const SUBJECTS = {
  agents: ['get_agent', 'configure_agent', 'run_agent', 'recent_activity'],
  loop: ['control_loop', 'run_research', 'get_shipped_summary', 'get_reliability', 'get_models'],
  proposals: ['approve_proposal', 'reject_proposal', 'reverify_proposal'],
  project: ['list_files', 'read_file', 'get_project_context', 'build_context', 'ask_researcher', 'get_code_composition', 'get_compliance', 'run_compliance_check', 'list_projects', 'switch_project'],
  managers: ['list_managers', 'ask_manager', 'decide_advice'],
};
const SHARE_FOR_TOOLS = 0.2;
const MORE_TOOLS = {
  type: 'function',
  function: {
    name: 'more_tools',
    description: `Get the tools of a subject. ${Object.entries(SUBJECTS).map(([k, names]) => `${k}: ${names.join(', ')}`).join('; ')}.`,
    parameters: { type: 'object', properties: { subject: { type: 'string', enum: Object.keys(SUBJECTS) } }, required: ['subject'] },
  },
};
const bySubject = new Set(Object.values(SUBJECTS).flat());

/** @param {number} reads  how many tokens the model reads at once  @param {string[]} asked  the subjects it asked for */
export function toolsFor(reads, asked = []) {
  if (tokensIn(JSON.stringify(TOOLS).length) <= reads * SHARE_FOR_TOOLS) return TOOLS;
  const wanted = new Set(asked.flatMap((s) => SUBJECTS[s] || []));
  return [...TOOLS.filter((t) => !bySubject.has(t.function.name) || wanted.has(t.function.name)), MORE_TOOLS];
}

const short = (text, most) => (text.length <= most ? text : `${text.slice(0, Math.ceil(most * 0.6))}\n[…]\n${text.slice(-Math.floor(most * 0.4))}`);

/** As much of the conversation as fits, from the end. An old answer that is very long is remembered in short. */
export function rememberedFrom(said, room) {
  const out = [];
  for (const m of [...said].reverse()) {
    const content = short(m.content, out.length ? 2000 : room);
    room -= content.length;
    if (room < 0 && out.length) break;
    out.unshift({ role: m.role, content });
  }
  while (out.length > 1 && out[0].role !== 'user') out.shift();
  return out;
}

/** What the operator has open, in words the model can use. The page sends only where it is: the rest is read here. */
export function lookingAt(view) {
  if (!view || typeof view !== 'object') return null;
  const lines = [];
  const page = /^[a-z][a-z-]{0,40}$/.test(view.page) ? view.page : null;
  const [run] = cardsOf(view.run ? [{ kind: 'run', id: Number(view.run) }] : []);
  const [proposal] = cardsOf(view.proposal ? [{ kind: 'proposal', id: Number(view.proposal) }] : []);
  if (page) lines.push(`the page "${page}" of the dashboard`);
  // Not the titles: a model wrote them, and here they would be read as something ISL says.
  if (run) lines.push(`run #${run.id} (${run.status}${run.score != null ? `, score ${run.score}` : ''}): get_run says what it is`);
  if (proposal) lines.push(`proposal #${proposal.id} (${proposal.status}): get_proposal says what it is`);
  return lines.length ? `WHAT THE OPERATOR HAS OPEN NOW: ${lines.join('; ')}.` : null;
}

/** The numbered things a tool brought back or was asked about: an answer that names them gets their card. */
const SEEN = {
  get_proposal: ({ proposal_id }) => [['proposal', proposal_id]], approve_proposal: ({ proposal_id }) => [['proposal', proposal_id]],
  reject_proposal: ({ proposal_id }) => [['proposal', proposal_id]], reverify_proposal: ({ proposal_id }) => [['proposal', proposal_id]],
  list_proposals: (_args, result) => idsIn(result).map((id) => ['proposal', id]),
  get_run: ({ run_id }, result) => (run_id ? [['run', run_id]] : idsIn(result).map((id) => ['run', id])),
};
const idsIn = (json) => { try { return JSON.parse(json).map((x) => x.id); } catch { return []; } };

/**
 * One turn: what the operator says, the tools the assistant uses, and its answer.
 * @param {{ thread?: number, view?: object, onStart?: Function, onToken?: Function, onTool?: Function }} opts
 *   `onToken` gets the answer as it is written, `onTool` each tool as it is used.
 */
export async function handleChatTurn(userText, { thread, view = null, images = [], onStart, onToken, onTool, signal, user = null } = {}) {
  const project = ACTIVE_PROJECT_ID;
  let talk = thread ?? openThread(user, null, userText);
  const asked = addToThread(talk, 'user', userText, images.length ? { images: images.length } : {});
  onStart?.({ thread: talk, message: asked });

  const reads = usualContext(ollama.chatModel);
  const subjects = [];
  const system = [systemPrompt(), lookingAt(view)].filter(Boolean).join('\n\n');
  const fixed = system.length + JSON.stringify(toolsFor(reads)).length;
  const earlier = saidIn(talk).filter((m) => m.role === 'user' || m.role === 'assistant');
  // Half of what is left: the other half is for what the tools bring back.
  const messages = [{ role: 'system', content: system }, ...rememberedFrom(earlier, Math.min(24_000, roomForTalk(ollama.chatModel, fixed, 4000) / 2))];

  // The images go with what was just said, without the "data:" in front. Only a model that sees uses them.
  if (images.length) {
    const last = messages.findLastIndex((m) => m.role === 'user');
    messages[last] = { ...messages[last], images: images.map((s) => String(s).replace(/^data:[^;]+;base64,/, '')) };
  }

  const usedTools = [];
  // The same number is something else in another project: each thing is remembered with the project it was read in.
  const seen = [];
  const noted = (list, where = project) => { for (const { kind, id } of list) seen.push({ kind, id: Number(id), project: where }); };
  noted(earlier.slice(-6).flatMap((m) => m.meta.refs || []));
  noted([...(view?.run ? [{ kind: 'run', id: view.run }] : []), ...(view?.proposal ? [{ kind: 'proposal', id: view.proposal }] : [])]);
  const finish = (content) => {
    // The project changed on the way: its database is another one, and the conversation goes on there.
    if (ACTIVE_PROJECT_ID !== project) { talk = openThread(user, null, userText); addToThread(talk, 'user', userText); }
    const refs = namedIn(content, seen.filter((x) => x.project === ACTIVE_PROJECT_ID));
    const id = addToThread(talk, 'assistant', content, { tools: usedTools, ...(refs.length ? { refs } : {}) });
    return { id, thread: talk, content, tools: usedTools, cards: cardsOf(refs) };
  };

  for (let step = 0; step < 8; step++) {
    const { content, toolCalls } = await ollamaChat({
      messages,
      tools: [...toolsFor(reads, subjects), ...(hasPages() ? [PAGE_TOOL] : [])],
      model: ollama.chatModel,
      purpose: 'chat',
      think: false, // the operator wants an answer, not a monologue
      temperature: 0.4,
      signal,
      onToken: (t, kind) => kind === 'content' && onToken?.(t),
    });

    messages.push({ role: 'assistant', content, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) });
    if (!toolCalls.length) return finish(content.trim());

    for (const call of toolCalls) {
      const name = call.function?.name;
      const args = toolArgs(call);
      if (name === 'more_tools') { // a matter between the model and ISL: nothing the operator needs to see
        const known = Object.hasOwn(SUBJECTS, args.subject);
        if (known) subjects.push(args.subject);
        messages.push({ role: 'tool', tool_name: name, content: known ? `You can now use: ${SUBJECTS[args.subject].join(', ')}.` : `Subjects: ${Object.keys(SUBJECTS).join(', ')}` });
        continue;
      }
      onTool?.({ name, args });
      usedTools.push({ name, args });

      let result, refused = false;
      try {
        const where = ACTIVE_PROJECT_ID;
        const needs = TOOL_CAPS[name];
        if (needs && !can(ACTIVE_PROJECT_ID, user, needs)) {
          refused = true;
          result = `Refused: the signed-in user's role does not allow this (${needs}). Tell them, and do not try another way.`;
        } else {
          result = Object.hasOwn(HANDLERS, name) ? await HANDLERS[name](args, { user }) : `There is no tool called ${name}. The ones you have: ${toolsFor(reads, subjects).map((t) => t.function.name).join(', ')}.`;
          noted((SEEN[name]?.(args, result) ?? []).map(([kind, id]) => ({ kind, id })).filter((x) => Number.isInteger(Number(x.id))), where);
        }
      } catch (err) {
        result = `Error: ${err.message}`;
      }
      messages.push({ role: 'tool', tool_name: name, content: toolAnswer(name, args, result, refused) });
    }
  }
  return finish('I hit the tool-call limit for this turn. Ask me again, more narrowly.');
}

export { TOOLS as CHAT_TOOLS };

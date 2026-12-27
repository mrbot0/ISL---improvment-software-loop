import fs from 'node:fs';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { notForThisAgent } from '../agents/specialists.js';
import { DENY_GLOBS, MAX_READ_BYTES, REPO_ROOT } from '../config.js';
import { isSecret, offLimits } from '../core/offLimits.js';
import { GENERATED_DIRS, exampleGlob, repoShape } from '../core/projectRoots.js';
import { matchesAny } from '../glob.js';
import { MEASURE_TOOL, NEWS_TOOL, sayMissed } from '../iteration/sandboxTools.js';
import { lineHistory, listFiles, outlineOf, referencesTo, replaceTexts, withEndingsOf } from './codeTools.js';
import { readDocs } from './libraryDocs.js';
import { notesFor } from '../iteration/libraryNews.js';

/** Repo-relative, forward-slashed. The only path format tools ever speak. */
const rel = (abs) => path.relative(REPO_ROOT, abs).split(path.sep).join('/');

class ToolError extends Error {}

/**
 * Resolve an agent-supplied path and prove it is safe to touch.
 * Rejects traversal, absolute escapes, denylisted trees and secrets.
 */
function resolveInScope(p, scope, { write = false } = {}) {
  if (typeof p !== 'string' || !p.trim()) throw new ToolError('path is required');
  const abs = path.resolve(REPO_ROOT, p);
  const relPath = rel(abs);

  if (relPath.startsWith('..') || path.isAbsolute(relPath)) {
    throw new ToolError(`path escapes the repository: ${p}`);
  }
  const closed = offLimits(REPO_ROOT, relPath);
  if (closed === 'outside') throw new ToolError(`path escapes the repository: ${p}`);
  if (closed === 'denied') {
    throw new ToolError(`path is on the global denylist: ${relPath}`);
  }
  // Secrets are unreadable, not merely unwritable: everything an agent reads is fed
  // to the model, echoed into the event stream, and persisted in the run history.
  if (closed === 'secret') {
    throw new ToolError(`refusing to ${write ? 'write to' : 'read'} a secret file: ${relPath}`);
  }
  if (scope?.exclude?.length && matchesAny(relPath, scope.exclude)) {
    throw new ToolError(`path is excluded from your scope: ${relPath}`);
  }
  if (write && scope?.include?.length && !matchesAny(relPath, scope.include)) {
    throw new ToolError(
      `path is outside your scope: ${relPath}. Your scope is: ${scope.include.join(', ')}. ` +
        `If this file genuinely needs changing, explain it in your finish() summary instead.`,
    );
  }
  return { abs, rel: relPath };
}

/** Pruned by name before the glob check — cheaper, and stops us descending into huge trees. */
const SKIP_DIRS = new Set([...GENERATED_DIRS, '.git', '.claude', '.data', 'uploads']);

/** Walk the repo once, cheaply, skipping denylisted trees. */
function walk(dirAbs, out = [], depth = 0) {
  if (depth > 12) return out;
  let entries;
  try {
    entries = fs.readdirSync(dirAbs, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const abs = path.join(dirAbs, e.name);
    const r = rel(abs);
    if (matchesAny(r, DENY_GLOBS) || matchesAny(r + '/', DENY_GLOBS)) continue;
    if (isSecret(r)) continue; // never even name a secret to the model
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(abs, out, depth + 1);
    } else if (e.isFile()) {
      out.push(r);
    }
  }
  return out;
}

/** Files the agent is allowed to see, given its scope. */
function scopedFiles(scope) {
  return walk(REPO_ROOT).filter(
    (r) =>
      (!scope?.include?.length || matchesAny(r, scope.include)) &&
      !(scope?.exclude?.length && matchesAny(r, scope.exclude)),
  );
}

/* ------------------------- tool schema (Ollama fmt) ------------------------ */

export const TOOL_SCHEMAS = [
  {
    type: 'function',
    function: {
      name: 'list_files',
      description:
        'List every file you are allowed to work on, optionally filtered by a glob. Call this first to orient yourself.',
      parameters: {
        type: 'object',
        properties: {
          glob: { type: 'string', get description() { return `Optional filter, e.g. "${exampleGlob(repoShape(REPO_ROOT))}"`; } },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a file with 1-indexed line numbers. Optionally pass start_line/end_line to read just a slice of a large file. Always read before changing.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Repo-relative path' },
          start_line: { type: 'integer', description: 'Optional 1-indexed first line' },
          end_line: { type: 'integer', description: 'Optional 1-indexed last line' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'outline',
      description: 'List the functions, exports and routes declared in a file, with line numbers — a fast map of a file without reading all of it.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: 'Repo-relative path' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_code',
      description: 'Regex search across the files in your scope. Returns matching lines with file:line references.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'JavaScript regular expression' },
          glob: { type: 'string', description: 'Optional file filter' },
          max_results: { type: 'integer', description: 'Default 40' },
        },
        required: ['pattern'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_references',
      description:
        'Find where a symbol (function, export, route path) is used across the codebase — the blast radius of changing it. ' +
        'Call this before changing anything shared, so you understand who depends on it.',
      parameters: {
        type: 'object',
        properties: { symbol: { type: 'string', description: 'The name to look for, e.g. "requireAuth" or "/auth/login"' } },
        required: ['symbol'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'line_history',
      description: 'Which change wrote a line, when, and what it said about itself. Ask before removing something that looks odd: it may be there on purpose.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' }, line: { type: 'integer' }, end_line: { type: 'integer' } },
        required: ['path', 'line'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_docs',
      description:
        'Read the documentation of a library, one page at a time: the copy installed with the project ("package"), or an official page of the web when the operator allows it ("url").',
      parameters: {
        type: 'object',
        properties: {
          package: { type: 'string', description: 'Name of the library as the project declares it.' },
          url: { type: 'string', description: 'https address of an official documentation page.' },
          find: { type: 'string', description: 'Show the part that speaks of this.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'verify_change',
      description:
        'Test your drafted change(s) in an isolated sandbox BEFORE proposing: runs a parse check, lint and the test suite. ' +
        'Returns pass/fail with the failure output so you can fix problems first. Use it after propose_change and before finish(). ' +
        'Proposing a change you have verified is far more valuable than proposing one blind.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'submit_plan',
      description:
        'Commit to an implementation plan BEFORE you edit anything. State the single most critical improvement ' +
        'you found, how you will make it, and weigh its trade-offs honestly. You must submit a plan before your ' +
        'first stage_edit / propose_change. This forces you to think before acting.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'The change you will make, imperative mood.' },
          criticality: { type: 'string', enum: ['low', 'medium', 'high', 'critical'], description: 'How important is this vs. everything else you saw?' },
          approach: { type: 'string', description: 'How you will implement it — concrete.' },
          steps: { type: 'array', items: { type: 'string' }, description: 'Ordered steps.' },
          files: { type: 'array', items: { type: 'string' }, description: 'Files you will touch.' },
          pros: { type: 'array', items: { type: 'string' }, description: 'Benefits of making this change.' },
          cons: { type: 'array', items: { type: 'string' }, description: 'Costs / downsides — be honest.' },
          risks: { type: 'string', description: 'What could go wrong, and how you mitigate it.' },
        },
        required: ['title', 'criticality', 'approach', 'pros', 'cons'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'stage_edit',
      description:
        'PREFERRED way to change an existing file: apply one exact string replacement. old_string must appear ' +
        'EXACTLY ONCE in the current file (add surrounding context to make it unique). Call it repeatedly to build ' +
        'up a change surgically — you never reproduce the whole file, so you cannot truncate it. Supply title and ' +
        'rationale on the first edit to a file. Then verify_change and finish.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Repo-relative path of an existing file' },
          old_string: { type: 'string', description: 'Exact text to replace (must be unique in the file)' },
          new_string: { type: 'string', description: 'Replacement text' },
          edits: {
            type: 'array',
            description: 'Several replacements of this file at once, instead of old_string and new_string: all of them are applied, or none.',
            items: { type: 'object', properties: { old_string: { type: 'string' }, new_string: { type: 'string' } }, required: ['old_string', 'new_string'] },
          },
          title: { type: 'string', description: 'One-line summary (required on the first edit to this file)' },
          rationale: { type: 'string', description: 'Why this change matters (required on the first edit to this file)' },
          severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
          confidence: { type: 'integer', description: 'Your confidence this is correct and mergeable, 0-100.' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'propose_change',
      description:
        'Supply the complete new content of ONE file. Use this for NEW files or genuine full rewrites; for editing an ' +
        'existing file prefer stage_edit (it cannot truncate). The change is diffed, verified, and queued for review.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Repo-relative path. May be a new file.' },
          new_content: { type: 'string', description: 'The ENTIRE new file content. Never a diff, never a fragment.' },
          title: { type: 'string', description: 'One-line summary, imperative mood, e.g. "Add rate limiting to /auth/login"' },
          rationale: { type: 'string', description: 'Why this change matters. Reference the concrete problem it fixes.' },
          severity: { type: 'string', enum: ['low', 'medium', 'high', 'critical'] },
          confidence: { type: 'integer', description: 'Your confidence this is correct and mergeable, 0-100.' },
        },
        required: ['path', 'new_content', 'title', 'rationale'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'critique_change',
      description:
        'Get an independent red-team review of your drafted change before proposing it: a second opinion that looks for ' +
        'correctness bugs, broken callers, convention mismatches, over-reach and security issues. Address its concerns ' +
        '(fix with stage_edit) or consciously reject them. Strongly recommended before finish().',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'finish',
      description: 'End your run. Call this when you have proposed your changes, or when you found nothing worth changing.',
      parameters: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'What you examined and what you concluded.' },
        },
        required: ['summary'],
      },
    },
  },
];

/** The tools of one agent: everybody's, and those of the job it has. */
export const toolSchemasFor = (agentId, extra = []) => [
  ...TOOL_SCHEMAS.slice(0, -1),
  ...(agentId === 'performance' ? [{ ...MEASURE_TOOL, function: { ...MEASURE_TOOL.function, name: 'measure_change' } }] : []),
  ...(['dependencies', 'upgrade'].includes(agentId) ? [NEWS_TOOL] : []),
  ...extra,
  TOOL_SCHEMAS.at(-1),
];

/* ------------------------------ implementations ---------------------------- */

/**
 * @param {object} ctx  { scope, agentId, runId, maxProposals, onProposal, more }
 * Returns a map of tool name → async (args) => string (the observation shown to the model).
 */
const clampConfidence = (v, prev) => {
  if (v === undefined || v === null || Number.isNaN(Number(v))) return prev ?? null;
  return Math.max(0, Math.min(100, Math.round(Number(v))));
};

export function makeTools(ctx) {
  const proposed = new Map(); // path → proposal payload, so a re-proposal replaces the earlier one
  let verifyCount = 0; // bounds how many times verify_change may run per run
  let critiqueCount = 0; // bounds how many times critique_change may run per run
  let plan = null; // the agent's committed implementation plan for this run

  return {
    async list_files({ glob }) {
      return listFiles(scopedFiles(ctx.scope), glob);
    },

    async read_file(args) {
      const p = args?.path;
      const { abs, rel: r } = resolveInScope(p, ctx.scope);
      if (!fs.existsSync(abs)) return `File does not exist: ${r}`;
      const raw = fs.readFileSync(abs, 'utf8');
      const allLines = raw.split('\n');

      // Optional line-range slice for large files.
      if (Number.isInteger(args?.start_line) || Number.isInteger(args?.end_line)) {
        const start = Math.max(1, args.start_line || 1);
        const end = Math.min(allLines.length, args.end_line || allLines.length);
        const slice = allLines
          .slice(start - 1, end)
          .map((line, i) => `${String(start + i).padStart(4)}  ${line}`)
          .join('\n');
        return `=== ${r} (lines ${start}-${end} of ${allLines.length}) ===\n${slice}`;
      }

      const truncated = raw.length > MAX_READ_BYTES;
      const body = truncated ? raw.slice(0, MAX_READ_BYTES) : raw;
      const numbered = body
        .split('\n')
        .map((line, i) => `${String(i + 1).padStart(4)}  ${line}`)
        .join('\n');
      return (
        `=== ${r} (${allLines.length} lines) ===\n${numbered}` +
        (truncated
          ? `\n\n[TRUNCATED at ${MAX_READ_BYTES} bytes — read a specific range with start_line/end_line rather than rewriting blind]`
          : '')
      );
    },

    async outline({ path: p }) {
      const { abs, rel: r } = resolveInScope(p, ctx.scope);
      if (!fs.existsSync(abs)) return `File does not exist: ${r}`;
      return outlineOf(r, fs.readFileSync(abs, 'utf8'));
    },

    async find_references({ symbol }) {
      return referencesTo(REPO_ROOT, scopedFiles(ctx.scope), symbol);
    },

    async line_history({ path: p, line, end_line }) {
      return lineHistory(REPO_ROOT, resolveInScope(p, ctx.scope).rel, line, end_line ?? line);
    },

    async read_docs(args) {
      return readDocs(REPO_ROOT, args);
    },

    async release_notes({ package: name }) {
      return notesFor(name);
    },

    async measure_change(args) {
      const drafts = [...proposed.values()];
      if (!drafts.length) return 'You have no drafted changes yet. Draft one, then measure it.';
      return ctx.measure ? ctx.measure(drafts, args) : 'Nothing can be measured in this run.';
    },

    async verify_change() {
      const drafts = [...proposed.values()];
      if (!drafts.length) return 'You have no drafted changes yet. Call propose_change first, then verify_change.';
      if (ctx.verifyBudget !== undefined && verifyCount >= ctx.verifyBudget) {
        return `You have used all ${ctx.verifyBudget} verification attempts for this run. Fix issues from memory, or finish().`;
      }
      verifyCount++;
      ctx.onVerify?.(drafts.map((d) => d.path));
      const files = drafts.map((d) => ({ path: d.path, newContent: d.newContent }));
      let v;
      try {
        v = await ctx.verifyFiles(files);
      } catch (err) {
        return `Verification could not run: ${err.message}`;
      }
      if (v.skipped) return `No automated checks cover ${files.map((f) => f.path).join(', ')}. The change parses, but has no test coverage — proceed with care.`;
      if (v.ok) return `✓ VERIFIED — all checks pass (${v.checks.map((c) => c.name).join(', ')}). This is a strong proposal. Call finish().`;
      const failed = v.checks.find((c) => !c.ok);
      return (
        `✕ VERIFICATION FAILED at ${failed.name} (exit ${failed.exitCode}). Fix the problem, then propose_change again with the corrected file and re-verify.\n\n` +
        `--- output ---\n${(failed.output || '').slice(-2500)}`
      );
    },

    async search_code({ pattern, glob, max_results = 40 }) {
      let re;
      try {
        re = new RegExp(pattern, 'g');
      } catch (err) {
        return `Invalid regular expression: ${err.message}`;
      }
      const files = scopedFiles(ctx.scope).filter((f) => !glob || matchesAny(f, [glob]));
      const hits = [];
      for (const f of files) {
        if (hits.length >= max_results) break;
        let content;
        try {
          content = fs.readFileSync(path.join(REPO_ROOT, f), 'utf8');
        } catch {
          continue;
        }
        if (content.includes('\u0000')) continue; // binary
        content.split('\n').forEach((line, i) => {
          if (hits.length >= max_results) return;
          re.lastIndex = 0;
          if (re.test(line)) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 200)}`);
        });
      }
      return hits.length ? hits.join('\n') : `No matches for /${pattern}/`;
    },

    async submit_plan(args) {
      const { title, criticality = 'medium', approach = '', steps = [], files = [], pros = [], cons = [], risks = '' } = args || {};
      if (!title) return 'A plan needs at least a title.';
      if (!Array.isArray(pros) || !pros.length || !Array.isArray(cons) || !cons.length) {
        return 'Weigh the trade-offs honestly: provide at least one pro AND one con. A change with no downsides is a change you have not thought about.';
      }
      plan = { title, criticality, approach, steps: steps || [], files: files || [], pros, cons, risks };
      ctx.onPlan?.(plan);
      return (
        `Plan committed: "${title}" [${criticality}]. ${pros.length} pro(s), ${cons.length} con(s) weighed. ` +
        `Now implement it with stage_edit, verify_change, critique_change, then finish.`
      );
    },

    async propose_change({ path: p, new_content: written, title, rationale, severity = 'medium', confidence }) {
      if (!plan) return 'Submit a plan first (submit_plan) — decide the critical change and weigh its trade-offs before editing.';
      if (proposed.size >= ctx.maxProposals && !proposed.has(p)) {
        return `You have reached your limit of ${ctx.maxProposals} proposals for this run. Call finish() now.`;
      }
      if (typeof written !== 'string' || !written.trim()) {
        return 'new_content must be the complete, non-empty file content.';
      }
      const { abs, rel: r } = resolveInScope(p, ctx.scope, { write: true });
      const notMine = ctx.agentId && notForThisAgent(ctx.agentId, r, { isNew: !fs.existsSync(abs) });
      if (notMine) return `REFUSED: ${r}: ${notMine}.`;

      const exists = fs.existsSync(abs);
      const oldContent = exists ? fs.readFileSync(abs, 'utf8') : '';
      const new_content = exists ? withEndingsOf(oldContent, written) : written; // or every line would look changed
      if (exists && oldContent === new_content) {
        return `Your proposed content for ${r} is identical to the current file. Nothing to change.`;
      }
      if (exists && new_content.length < oldContent.length * 0.4) {
        return (
          `Rejected: your new content for ${r} is less than 40% the size of the original ` +
          `(${new_content.length} vs ${oldContent.length} bytes). You are very likely truncating the file — ` +
          `use stage_edit for surgical changes instead of reproducing the whole file.`
        );
      }

      const prev = proposed.get(r);
      proposed.set(r, {
        path: r,
        newContent: new_content,
        oldContent,
        isNew: !exists,
        title: title || prev?.title,
        rationale: rationale || prev?.rationale,
        severity,
        confidence: clampConfidence(confidence, prev?.confidence),
      });
      ctx.onProposal?.(r);
      return (
        `Proposal recorded for ${r} (${proposed.size}/${ctx.maxProposals}). ` +
        `Now prove it with verify_change (and consider critique_change), then finish.`
      );
    },

    async stage_edit({ path: p, old_string, new_string, edits: list, title, rationale, severity, confidence }) {
      if (!plan) return 'Submit a plan first (submit_plan) — decide the critical change and weigh its trade-offs before editing.';
      if (proposed.size >= ctx.maxProposals && !proposed.has(p)) {
        return `You have reached your limit of ${ctx.maxProposals} proposals for this run. Call finish() now.`;
      }
      const { abs, rel: r } = resolveInScope(p, ctx.scope, { write: true });
      const notMine = ctx.agentId && notForThisAgent(ctx.agentId, r, { isNew: !fs.existsSync(abs) });
      if (notMine) return `REFUSED: ${r}: ${notMine}.`;
      if (!fs.existsSync(abs)) return `File does not exist: ${r}. Use propose_change to create a new file.`;

      const draft = proposed.get(r);
      const oldContent = draft ? draft.oldContent : fs.readFileSync(abs, 'utf8');
      const current = draft ? draft.newContent : oldContent; // apply successive edits to the evolving draft

      const wanted = Array.isArray(list) && list.length ? list : [{ old_string, new_string }];
      const got = replaceTexts(current, wanted);
      if (got.text === undefined) return (wanted.length > 1 ? `Edit ${got.at + 1} of ${wanted.length} did not work, so NONE was made. ` : '') + sayMissed(r, got);
      if (!draft && (!title || !rationale)) {
        return `This is your first edit to ${r} — provide title and rationale so the proposal has a summary.`;
      }

      const newContent = got.text;
      proposed.set(r, {
        path: r,
        newContent,
        oldContent,
        isNew: false,
        title: title || draft?.title,
        rationale: rationale || draft?.rationale,
        severity: severity || draft?.severity || 'medium',
        confidence: clampConfidence(confidence, draft?.confidence),
        edits: (draft?.edits || 0) + wanted.length,
      });
      ctx.onProposal?.(r);
      return `Edit ${proposed.get(r).edits} applied to ${r} (draft now ${newContent.split('\n').length} lines). Stage more edits, or verify_change then finish.`;
    },

    async critique_change() {
      const drafts = [...proposed.values()];
      if (!drafts.length) return 'You have no drafted changes yet. Draft one with stage_edit or propose_change first.';
      if (!ctx.critique) return 'Critique is unavailable in this run.';
      if (ctx.critiqueBudget !== undefined && critiqueCount >= ctx.critiqueBudget) {
        return `You have used all ${ctx.critiqueBudget} critique(s) for this run. Decide and finish().`;
      }
      critiqueCount++;
      const { diff } = buildDiff(drafts.map((d) => ({ path: d.path, oldContent: d.oldContent, newContent: d.newContent, isNew: d.isNew })));
      try {
        const text = await ctx.critique(diff);
        return `RED-TEAM REVIEW of your draft — address these before finishing (fix with stage_edit), or explain why they don't apply:\n\n${text}`;
      } catch (err) {
        return `Critique could not run: ${err.message}`;
      }
    },

    async finish({ summary }) {
      return `__FINISH__${summary || 'done'}`;
    },

    /** Not exposed to the model — the runner drains these once the loop ends. */
    __collect: () => [...proposed.values()],
    __plan: () => plan,
    /** What a run that is taken up again has to find as it was. */
    __state: () => ({ proposed: [...proposed.values()], plan, verifyCount, critiqueCount }),
    __restore: (was) => {
      for (const d of was?.proposed || []) proposed.set(d.path, d);
      plan = was?.plan ?? null;
      verifyCount = was?.verifyCount ?? 0;
      critiqueCount = was?.critiqueCount ?? 0;
    },
    ...ctx.more,
  };
}

/** Build a unified diff + line stats for a set of proposed file changes. */
export function buildDiff(files) {
  let additions = 0;
  let deletions = 0;
  const chunks = files.map((f) => {
    const patch = createTwoFilesPatch(
      f.isNew ? '/dev/null' : `a/${f.path}`,
      `b/${f.path}`,
      f.oldContent,
      f.newContent,
      undefined,
      undefined,
      { context: 4 },
    );
    for (const line of patch.split('\n')) {
      if (line.startsWith('+') && !line.startsWith('+++')) additions++;
      else if (line.startsWith('-') && !line.startsWith('---')) deletions++;
    }
    return patch;
  });
  return { diff: chunks.join('\n'), additions, deletions };
}

export { ToolError, resolveInScope, rel };

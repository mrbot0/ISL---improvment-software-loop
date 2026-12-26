import fs from 'node:fs';
import path from 'node:path';
import { emit } from '../bus.js';
import { getProposal, setProposalStatus } from '../db.js';
import { REPO_ROOT } from '../config.js';
import { createSandbox, removeWorktree } from './worktree.js';
import { runSuite } from './runSuite.js';
import { projectsTouched } from '../core/projectRoots.js';
import { lintCommandFor, parseCheckAll, testCommandFor, toolMissing, whyNotRun } from '../iteration/langRunners.js';
import { log } from '../logger.js';

/** Public exports + routes declared in a source string — the regression surface. */
function surfaceOf(content) {
  const out = new Set();
  let m;
  const reCjs = /(?:module\.)?exports\.([A-Za-z0-9_]+)\s*=/g;
  while ((m = reCjs.exec(content))) out.add(m[1]);
  const block = content.match(/module\.exports\s*=\s*\{([\s\S]*?)\}/);
  if (block) for (const part of block[1].split(',')) {
    const nm = part.split(':')[0].trim();
    if (/^[A-Za-z0-9_]+$/.test(nm)) out.add(nm);
  }
  const reEsm = /export\s+(?:async\s+)?(?:const|function|class|let)\s+([A-Za-z0-9_]+)/g;
  while ((m = reEsm.exec(content))) out.add(m[1]);
  for (const grp of content.match(/export\s*\{([^}]*)\}/g) || [])
    for (const part of grp.replace(/export\s*\{|\}/g, '').split(',')) {
      const nm = part.split(/\s+as\s+/)[0].trim();
      if (/^[A-Za-z0-9_]+$/.test(nm)) out.add(nm);
    }
  const reRoute = /\b(?:router|app)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`]+)['"`]/g;
  while ((m = reRoute.exec(content))) out.add(`${m[1].toUpperCase()} ${m[2]}`);
  return out;
}

/**
 * Regression guard for a proposal: does any changed file remove a public export
 * or route that existed before? Removing one silently breaks callers the tests
 * may not cover, so we block it. Compares each changed file's new content against
 * the version currently on disk.
 */
function surfaceRegression(files) {
  const removed = [];
  for (const f of files) {
    const abs = path.join(REPO_ROOT, f.path);
    if (!fs.existsSync(abs)) continue; // new file — nothing to regress
    const before = surfaceOf(fs.readFileSync(abs, 'utf8'));
    const after = surfaceOf(f.newContent);
    for (const sym of before) if (!after.has(sym)) removed.push(`${f.path}#${sym}`);
  }
  return removed;
}
/**
 * Check a set of drafts in a sandbox: cheapest first, stopping at the first failure — once a file does
 * not parse, the test output tells you nothing you don't know.
 *
 * This used to know two folders (`backend`, `frontend`), one parser and one test runner, so a proposal
 * for anything else was marked "verified" with no check at all. It now asks the same adapters the
 * iterations use.
 */
async function* checksFor(sandbox, paths) {
  // What actually catches the dominant failure of a model: a whole-file rewrite that got truncated.
  const started = Date.now();
  const parsed = await parseCheckAll(sandbox, paths);
  if (parsed.issues.length || parsed.checkedLangs.length) {
    yield { name: 'syntax', ok: !parsed.issues.length, exitCode: parsed.issues.length ? 1 : 0, ms: Date.now() - started, output: parsed.issues.join('\n') };
  }

  const ran = new Set();
  for (const dir of projectsTouched(sandbox, paths)) {
    for (const [kind, command] of [['lint', lintCommandFor(sandbox, dir)], ['test', testCommandFor(sandbox, dir)]]) {
      if (!command || ran.has(`${kind}:${command.cwd}`)) continue;
      ran.add(`${kind}:${command.cwd}`);
      const name = `${dir === '.' ? '' : `${dir}:`}${kind}`;
      if (kind === 'lint' && command.id === 'eslint' && !hasFlatConfig(command.cwd)) {
        yield skipped(name, 'no eslint flat config in this project');
        continue;
      }
      const res = await runSuite(sandbox, command);
      yield toolMissing(res)
        ? skipped(name, whyNotRun(res, command.id))
        : { name, ok: res.exitCode === 0, exitCode: res.exitCode, ms: res.ms, output: tail(res.output), isolated: res.isolated };
    }
  }
}

/**
 * ESLint 9 only reads flat config: with an `.eslintrc` it exits non-zero for every input, good or bad,
 * which would reject every proposal an agent ever makes.
 */
const hasFlatConfig = (projectDir) =>
  ['eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs'].some((f) => fs.existsSync(path.join(projectDir, f)));

const skipped = (name, why) => ({ name, ok: true, skipped: true, exitCode: 0, ms: 0, output: `skipped: ${why}` });

/**
 * Verify a proposal in an isolated git worktree. The user's working tree is
 * never touched — this is the whole reason the sandbox exists.
 *
 * @returns {Promise<{ok:boolean, checks:Array, skipped?:boolean}>}
 */
/**
 * Core: verify a set of {path, newContent} drafts in an isolated sandbox at
 * `baseCommit`. Returns { ok, skipped, checks } without any DB/event side effects.
 * Shared by verifyProposal (post-run) and the agents' in-loop verify_change tool.
 *
 * @param {Array<{path:string,newContent:string}>} files
 * @param {object} [opts] { baseCommit, onProgress }
 */
export async function verifyFiles(files, { baseCommit = 'HEAD', onProgress } = {}) {
  const paths = files.map((f) => f.path);

  // Regression guard first: refuse a change that removes a public export or route.
  const removed = surfaceRegression(files);
  if (removed.length) {
    const output = `Removed public symbol(s): ${removed.join(', ')}. Removing an export or route breaks callers — restore it or keep it.`;
    onProgress?.({ check: 'regression', ok: false, ms: 0 });
    return { ok: false, checks: [{ name: 'regression', ok: false, exitCode: 1, ms: 0, output }] };
  }

  let sandbox;
  const results = [];
  try {
    sandbox = createSandbox(files, baseCommit);
    for await (const check of checksFor(sandbox, paths)) {
      results.push(check);
      onProgress?.({ check: check.name, ok: check.ok, skipped: check.skipped, ms: check.ms });
      if (!check.ok) break;
    }
  } catch (err) {
    results.push({ name: 'sandbox', ok: false, exitCode: -1, ms: 0, output: err.message });
  } finally {
    if (sandbox) removeWorktree(sandbox);
  }
  // Nothing ran is not the same as everything passed, and whoever approves has to be able to tell.
  if (!results.some((r) => !r.skipped)) return { ok: true, skipped: true, checks: results, note: 'No automated checks cover these paths.' };
  return { ok: results.every((r) => r.ok), checks: results };
}

export async function verifyProposal(proposalId) {
  const proposal = getProposal(proposalId, { withFiles: true });
  if (!proposal) throw new Error(`No such proposal: ${proposalId}`);

  emit('verify.started', { proposalId, agentId: proposal.agentId, paths: proposal.paths });
  setProposalStatus(proposalId, 'verifying');

  const verification = await verifyFiles(proposal.files, {
    baseCommit: proposal.baseCommit || 'HEAD',
    onProgress: (p) => emit('verify.progress', { proposalId, agentId: proposal.agentId, ...p }),
  });
  if (verification.skipped) {
    setProposalStatus(proposalId, 'verified', { verification });
    emit('verify.finished', { proposalId, agentId: proposal.agentId, ok: true, skipped: true });
    return verification;
  }

  setProposalStatus(proposalId, verification.ok ? 'verified' : 'failed', { verification });
  const failedCheck = verification.checks.find((r) => !r.ok)?.name ?? null;
  emit('verify.finished', { proposalId, agentId: proposal.agentId, ok: verification.ok, failed: failedCheck });
  log[verification.ok ? 'info' : 'warn'](
    'verifier',
    `#${proposalId} ${verification.ok ? 'verified' : `failed at ${failedCheck}`} (${verification.checks.map((r) => r.name).join(', ')})`,
    { agentId: proposal.agentId },
  );
  return verification;
}

/** Test runners put the useful part at the end; keep the tail, not the head. */
const tail = (s, n = 6000) => (s.length <= n ? s : `…[${s.length - n} chars trimmed]…\n${s.slice(-n)}`);

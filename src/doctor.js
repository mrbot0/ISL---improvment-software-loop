/** Preflight: verifies every external dependency the fleet needs before you rely on it. */
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, ollama as ollamaCfg } from './config.js';
import { health } from './ollama.js';
import { createSandbox, currentBranch, headCommit, removeWorktree } from './sandbox/worktree.js';
import { runSuite } from './sandbox/runSuite.js';
import { projectRoots } from './core/projectRoots.js';
import { testCommandFor, toolMissing, whyNotRun } from './iteration/langRunners.js';

const checks = [];
const record = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? ` — ${detail}` : ''}`);
};

console.log('\nISL — preflight\n');

// 1. Node
const [major] = process.versions.node.split('.').map(Number);
record('node >= 22.5 (node:sqlite)', major >= 22, `v${process.versions.node}`);

// 2. Repo
record('repo is a git checkout', fs.existsSync(path.join(REPO_ROOT, '.git')), REPO_ROOT);
record('on a branch', !!currentBranch(), `${currentBranch()} @ ${headCommit().slice(0, 8)}`);

// 3. What ISL will be able to check here. The sandbox links dependencies, it does not install them.
const roots = projectRoots(REPO_ROOT);
record('projects found', roots.length > 0, roots.join(', ') || 'no package.json, pyproject.toml, go.mod, Cargo.toml… in this repository');
for (const p of roots.filter((r) => fs.existsSync(path.join(REPO_ROOT, r, 'package.json')))) {
  const { dependencies = {}, devDependencies = {} } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, p, 'package.json'), 'utf8'));
  if (Object.keys({ ...dependencies, ...devDependencies }).length) {
    record(`${p}: dependencies installed`, fs.existsSync(path.join(REPO_ROOT, p, 'node_modules')), `if not: npm --prefix ${p} install`);
  }
}

// 4. Ollama
const h = await health();
record('ollama reachable', h.ok, h.ok ? h.host : h.error);
if (h.ok) {
  record(`model "${ollamaCfg.model}" pulled`, h.modelReady, h.modelReady ? '' : `run: ollama pull ${ollamaCfg.model}`);
}

// 5. The sandbox — the single most failure-prone piece, so exercise it for real.
let sandbox;
try {
  sandbox = await createSandbox([], 'HEAD');
  record('git worktree sandbox', true, sandbox);
  for (const p of roots) {
    const suite = testCommandFor(sandbox, p);
    if (!suite) continue;
    const res = await runSuite(sandbox, suite);
    if (toolMissing(res)) { record(`${p}: ${suite.id}`, false, whyNotRun(res, suite.id)); continue; }
    record(`${p}: ${suite.id} suite green at HEAD`, res.exitCode === 0, `exit ${res.exitCode} in ${res.ms}ms, ${res.isolated ? `in ${res.image}` : `on this machine (${res.isolationReason})`}`);
    if (res.exitCode !== 0) console.log(res.output.slice(-800));
  }
} catch (err) {
  record('git worktree sandbox', false, err.message);
} finally {
  if (sandbox) await removeWorktree(sandbox);
}

const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed.\n`);
process.exit(failed.length ? 1 : 0);

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * A project where the agents have been at work for a month, written into the ISL_DATA_DIR this process was given:
 * `node busyProject.js <folder>`. Empty pages always look right; these are the ones people have in front of them,
 * long names and failures included.
 */
if (!process.env.ISL_DATA_DIR) throw new Error('only in a folder of its own');
const project = path.join(process.argv[2], 'project');
const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(project, f)), { recursive: true }); fs.writeFileSync(path.join(project, f), text); };
const git = (...a) => execFileSync('git', ['-c', 'user.email=t@example.test', '-c', 'user.name=T', ...a], { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

const FILES = ['src/index.js', 'src/checkout/basket.js', 'src/checkout/payment.js', 'src/account/session.js', 'src/catalogue/recommendations/personalisedRecommendationsForReturningCustomers.js'];
write('package.json', '{"name":"shop","version":"1.4.0","scripts":{"test":"node --test"},"dependencies":{"express":"^4.18.0"}}');
write('README.md', '# Shop\n\nA shop with a basket.\n');
write('test/basket.test.js', "import { test } from 'node:test';\ntest('empty', () => {});\n");
for (const f of FILES) write(f, `/** ${f} */\nimport fs from 'node:fs';\n\nexport function total(list) {\n  let sum = 0;\n  for (const x of list) { if (x.price > 0) { sum += x.price; } }\n  return sum; // TODO: taxes\n}\n`);
git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-q', '-m', 'first');
const base = git('rev-parse', 'HEAD');
git('checkout', '-q', '-b', 'agents/auto-improve');

const { ensureDefaultProject } = await import('../../src/platform/projects.js');
const { activateProject } = await import('../../src/platform/activeProject.js');
const it = await import('../../src/db_iteration.js');
const { db, createRun, createProposal, finishRun, setProposalStatus } = await import('../../src/db.js');
const { recordUsage } = await import('../../src/core/costMeter.js');
activateProject(ensureDefaultProject().id);

const HOUR = 3600e3;
const TITLES = [
  'Validate the amount before saving it', 'Close the session when the token expires', 'Labels on the search form', 'Read the list of orders one page at a time instead of loading all of them, which takes nine seconds for the largest customers',
  'One helper for the dates', 'Tests for the empty basket', 'Retry when the payment service does not answer', 'Say why a file was refused',
];
const AGENTS = ['security', 'quality', 'ux', 'performance', 'tests', 'resilience', 'frontend', 'docs'];
const at = (table, id, from, to) => db.prepare(`UPDATE ${table} SET started_at = ?, finished_at = ? WHERE id = ?`).run(from, to, id);
for (let i = 0; i < 26; i++) {
  const [title, agent, file, start] = [TITLES[i % TITLES.length], AGENTS[i % AGENTS.length], FILES[i % FILES.length], Date.now() - (26 - i) * 20 * HOUR];
  const how = i % 7 === 3 ? 'rolled_back' : i % 6 === 5 ? 'error' : 'committed';
  const id = it.startIteration(i % 5 ? 'loop' : 'manual', base);
  let sha = null; let diff = null;
  if (how === 'committed') {
    fs.appendFileSync(path.join(project, file), `\n/** ${title} */\nexport const step${i} = (value) => (Number.isFinite(value) ? value : 0);\n`);
    git('add', '.'); git('commit', '-q', '-m', title); sha = git('rev-parse', 'HEAD'); diff = git('show', '--format=', sha);
  }
  const score = 60 + ((i * 7) % 38);
  for (const phase of ['research', 'plan', 'implement', 'review', 'security', 'regression', 'test', 'workbench']) {
    it.finishPhase(it.startPhase(id, phase), how === 'error' && phase === 'test' ? 'error' : 'ok', `${phase}: done`, null, ['research', 'plan', 'implement'].includes(phase) ? null : score);
  }
  for (const [n, who] of [agent, AGENTS[(i + 3) % AGENTS.length]].entries()) {
    const t = it.startTask(id, { kind: 'improvement', title: n ? `Then ${title.toLowerCase()}` : title, rationale: 'It was missing', files: [file], steps: ['read it', 'change it'], agent: who, wave: n, area: 'checkout' });
    it.finishTask(t, how === 'error' && n ? 'failed' : 'done', 'Two lines instead of seven', [file], how === 'error' && n ? 'the change could not be applied' : null, null, 21_000);
    at('tasks', t, start + n * 6e5, start + (n + 1) * 6e5);
  }
  it.updateIteration(id, { status: how, planTitle: title, planJson: JSON.stringify({ title, summary: 'One small change', improvements: [{ title, rationale: 'It was missing', files: [file] }] }), reviewScore: score, securityScore: 90, regressionScore: 88, testScore: how === 'error' ? 0 : 84, workbenchScore: 80, totalScore: score, filesChanged: 1, additions: 3, deletions: 1, diff, improvements: 1, commitSha: sha, branch: 'agents/auto-improve', rolledBack: how === 'rolled_back', tokensIn: 21_000 + i * 300, tokensOut: 3100, finishedAt: start + 20 * 60e3, wavesJson: JSON.stringify([{ wave: 1, tasks: [0], waits: [] }, { wave: 2, tasks: [1], waits: [] }]) });
  if (how === 'error') it.recordFailure(id, { kind: 'verification', code: 'tests_failed', title: 'The tests failed', explanation: 'Two tests that passed before this change do not pass any more.', remedy: 'Read the output of the tests, then restart from the implementation.', resumeFrom: 'implement', resumable: true }, 'diff');
  db.prepare('UPDATE iterations SET started_at = ? WHERE id = ?').run(start, id);
  db.prepare('UPDATE phases SET started_at = ?, finished_at = ? WHERE iteration_id = ?').run(start, start + 2 * 60e3, id);
  recordUsage({ purpose: agent, model: i % 3 ? 'qwen3-coder:30b' : 'llama3.2:3b', promptTokens: 21_000, evalTokens: 3100, ms: 90_000 });

  const run = createRun(agent, 'schedule');
  if (i % 3 === 0) {
    const p = createProposal({ runId: run, agentId: agent, title, rationale: 'What is read from outside was used as it came.', severity: ['critical', 'high', 'medium', 'low'][i % 4], confidence: 0.8, files: [{ path: file, content: fs.readFileSync(path.join(project, file), 'utf8') }], diff: git('show', '--format=', 'HEAD'), additions: 3, deletions: 1, baseCommit: base });
    setProposalStatus(p, ['verified', 'applied', 'rejected', 'failed'][(i / 3) % 4]);
  }
  finishRun(run, i % 9 === 8 ? { status: 'error', error: 'the model did not answer in time' } : { status: 'done', summary: 'One proposal', steps: 9, tokensIn: 21_000, tokensOut: 900, llmCalls: 9 });
  it.addFeature({ title: `${title} — again, for the ${['web', 'mobile', 'API'][i % 3]}`, description: 'Asked by the people who use it.', area: ['checkout', 'account', 'catalogue'][i % 3], priority: 30 + i, agent, source: i % 4 ? 'research' : 'operator' });
  if (i % 4 === 0) it.notify({ kind: how === 'error' ? 'failure' : 'iteration', severity: how === 'error' ? 'warn' : 'info', title: `Run #${id} finished`, body: title, link: '#runs' });
}
it.upsertFunctions(FILES.map((f, i) => ({ path: f, name: 'total', loc: 40 + i * 30, startLine: 4, complexity: 4 + i * 5, todos: 1, weight: 90 - i * 6 })));
git('checkout', '-q', 'main');

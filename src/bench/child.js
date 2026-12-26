import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The exercises run in a process and a database of their own. An agent that works on them must not know the project ISL is
 * working on, nor leave there what it learned here: with the memory of a project two marks would not be comparable.
 *
 * What may leave this machine is decided by the same policy, and every call goes back with the results: the record of
 * the calls and their cost belong to the installation.
 */
process.once('message', (job) => { work(job).then(() => process.exit(0), (err) => { process.send({ type: 'error', message: err.message }, () => process.exit(1)); }); });

async function work({ models, exercises, home, policy, isolation, minutes }) {
  await import('../db_iteration.js');
  const { initCoreSchema, openProjectDb, setSetting } = await import('../db.js');
  const config = await import('../config.js');
  const { pdb, setPlatformSetting } = await import('../platform/platformDb.js');
  await import('../core/costMeter.js');
  const { setEgressPolicy } = await import('../core/egress.js');
  const { detectModels } = await import('../core/models.js');
  const { runTask } = await import('../iteration/implementer.js');
  const { changedFiles } = await import('../sandbox/worktree.js');
  const { seedAgents } = await import('../agents/registry.js');
  const { TASKS } = await import('./tasks.js');
  const { markOf } = await import('./marks.js');
  setEgressPolicy(policy);
  setPlatformSetting('cost.budget', null); // whoever started this has looked at the limit
  await detectModels().catch(() => {}); // which models are remote: the policy needs to know
  config.ollama.embedModel = '';

  for (const model of models) for (const id of exercises) {
    const exercise = TASKS.find((t) => t.id === id);
    const root = path.join(home, `${id}-${models.indexOf(model)}`);
    for (const [rel, text] of Object.entries(exercise.files)) {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), text);
    }
    const git = (...args) => execFileSync('git', ['-c', 'user.name=ISL', '-c', 'user.email=isl@localhost', '-c', 'core.autocrlf=false', ...args], { cwd: root, stdio: 'ignore' });
    git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'exercise');
    openProjectDb(path.join(home, `${path.basename(root)}.db`));
    initCoreSchema();
    seedAgents();
    for (const [k, v] of Object.entries(isolation)) setSetting(k, v);
    config.setActiveProjectConfig(config.resolveProjectConfig({ id: 'exercise', codePath: root, baseBranch: 'main' }));

    process.send({ type: 'started', model, task: id });
    const from = Date.now();
    const since = pdb.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM egress_ledger').get().n;
    const usedSince = pdb.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM model_usage').get().n;
    let result;
    try {
      const r = await runTask(root, exercise.task, { model, iterationId: null, signal: AbortSignal.timeout(minutes * 60_000) });
      result = { ...(await markOf(exercise, root, await changedFiles(root))), steps: r.steps, tokens: (r.tokensIn || 0) + (r.tokensOut || 0) };
    } catch (err) {
      // Not being able to say is not a bad mark: only the model's own silence is.
      const late = err.name === 'TimeoutError' || /timeout|interrupted/i.test(err.message);
      result = late ? { mark: 0, note: `it did not finish in ${minutes} minutes` } : { mark: null, note: err.message.slice(0, 300) };
    }
    process.send({
      type: 'done', model, task: id, ms: Date.now() - from, ...result,
      calls: pdb.prepare('SELECT * FROM egress_ledger WHERE id > ? ORDER BY id').all(since),
      usage: pdb.prepare('SELECT * FROM model_usage WHERE id > ? ORDER BY id').all(usedSince),
    });
    if (result.mark === null && /egress denied/.test(result.note)) break; // the other exercises would be refused too
  }
}

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The exercises run in a process and a database of their own. An agent that works on them must not know the project ISL is
 * working on, nor leave there what it learned here: with the memory of a project two marks would not be comparable.
 *
 * What may leave this machine is decided by the same policy and what may be spent by what is left of the same limits. The
 * calls are written here and copied by who started this: their record and their cost belong to the installation.
 */
process.once('message', (job) => { work(job).then(() => process.exit(0), (err) => { process.send({ type: 'error', message: err.message }, () => process.exit(1)); }); });

async function work({ models, exercises, home, policy, isolation, budget, rates, minutes }) {
  await import('../db_iteration.js');
  const { initCoreSchema, openProjectDb, setSetting } = await import('../db.js');
  const config = await import('../config.js');
  const { setPlatformSetting } = await import('../platform/platformDb.js');
  await import('../core/costMeter.js');
  const { setEgressPolicy } = await import('../core/egress.js');
  const { detectModels } = await import('../core/models.js');
  const { runTask } = await import('../iteration/implementer.js');
  const { changedFiles } = await import('../sandbox/worktree.js');
  const { seedAgents } = await import('../agents/registry.js');
  const { TASKS } = await import('./tasks.js');
  const { markOf } = await import('./marks.js');
  setEgressPolicy(policy);
  setPlatformSetting('cost.budget', budget); // what is left of the limits: past it no call is made
  setPlatformSetting('cost.rates', rates);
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
    let result;
    try {
      const r = await runTask(root, exercise.task, { model, iterationId: null, signal: AbortSignal.timeout(minutes * 60_000) });
      result = { ...(await markOf(exercise, root, await changedFiles(root))), steps: r.steps, tokens: (r.tokensIn || 0) + (r.tokensOut || 0) };
    } catch (err) {
      // Not being able to say is not a bad mark: only the model's own silence is.
      const late = err.name === 'TimeoutError' || /timeout|interrupted/i.test(err.message);
      result = late ? { mark: 0, note: `it did not finish in ${minutes} minutes` } : { mark: null, note: err.message.slice(0, 300) };
    }
    if (/budget stop/.test(result.note)) throw new Error('the limit on spending is reached');
    process.send({ type: 'done', model, task: id, ms: Date.now() - from, ...result });
    if (result.mark === null && /egress denied/.test(result.note)) break; // the other exercises would be refused too
  }
}

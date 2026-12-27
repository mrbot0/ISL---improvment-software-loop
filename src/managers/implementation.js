import { countFeaturesByStatus, countFunctionsByStatus, getIteration, listIterations, listRestartable } from '../db_iteration.js';
import { controller } from '../core/controller.js';
import { BaseManager } from './baseManager.js';
import { bestSize, runsBySize, usualMinutes } from './measures.js';
import { open } from './signals.js';

const LOST = new Set(['error', 'rejected', 'rolled_back']);
const SILENT_MS = 6 * 60_000; // no sign of life for this long is not slowness

/** The runs: what they are doing, how long they should take, how much each one should try. */
export class ImplementationManager extends BaseManager {
  constructor() {
    super('Implementation', { icon: 'branch', accent: 'teal', role: 'Iteration pipeline & backlog flow' });
    this.phase = null;
    this.heardAt = 0;
    this.on('iteration.started', () => { this.phase = 'catalog'; this.heardAt = Date.now(); this.analyze(); });
    this.on('iteration.phase', (e) => {
      if (e?.status === 'running') this.phase = e.phase;
      this.analyze();
    });
    this.on('iteration.finished', () => { this.phase = null; this.analyze(); });
    this.on('control.loop', () => this.analyze());
    // Any piece of an answer of the model is a sign of life, also when nothing is ready to be shown.
    this.on('event', (e) => { if (/^(?:iteration|impl|agent|verify|workbench)\./.test(e?.type || '')) this.heardAt = Date.now(); });
    this.every(60_000, () => { if (controller.running) this.analyze(); });
    this.answers.is_it_stuck = () => {
      const t = this.timing(controller.state());
      if (!t) return { summary: 'no run is going on' };
      if (t.stuck) return { ...t, summary: `it looks stuck: no sign of life for ${t.silent} minute(s)` };
      return { ...t, summary: t.usual ? `it is working: ${t.elapsed} minute(s) so far, runs like this take about ${t.usual}` : `it is working: ${t.elapsed} minute(s) so far, and there is nothing yet to compare it with` };
    };
    this.answers.which_size_works = () => {
      const sizes = runsBySize().filter((s) => s.runs >= 3);
      if (!sizes.length) return null;
      const best = [...sizes].sort((a, b) => b.perHour - a.perHour)[0];
      return { sizes, summary: `runs of ${best.size} thing(s) bring home the most: ${best.perHour} changes an hour, ${best.landRate}% of them land` };
    };
  }

  /** How long the run has been going, against the ones that tried as many things. */
  timing(ctrl) {
    if (!ctrl.running) return null;
    const run = ctrl.current != null ? getIteration(ctrl.current) : null;
    if (!run) return null;
    const minutes = (since) => Math.max(0, Math.round((Date.now() - since) / 60_000));
    const silence = Date.now() - Math.max(this.heardAt, run.startedAt);
    return { elapsed: minutes(run.startedAt), usual: usualMinutes(ctrl.batch.improvements + ctrl.batch.features), silent: Math.round(silence / 60_000), stuck: silence > SILENT_MS };
  }

  analyze() {
    const ctrl = controller.state();
    const fn = countFunctionsByStatus();
    const feat = countFeaturesByStatus();
    const iters = listIterations(20);
    const committed = iters.filter((i) => i.status === 'committed' && !i.rolledBack).length;
    const restartable = listRestartable(10);
    const now = this.timing(ctrl);
    const stats = {
      loopRunning: ctrl.looping,
      iterating: ctrl.running,
      phase: this.phase || '—',
      today: ctrl.todayCount,
      committed,
      backlogFeatures: feat.pending,
      hotspots: fn.pending,
      improved: fn.improved,
      parallel: ctrl.parallel.maxTasks,
      batch: `${ctrl.batch.improvements} impr + ${ctrl.batch.features} feat`,
      restartable: restartable.length,
      timeSavedMin: Math.round(iters.reduce((a, i) => a + (i.parallelSavedMs || 0), 0) / 60_000),
      elapsedMin: now?.elapsed ?? null,
      usualMin: now?.usual ?? null,
    };
    let status = ctrl.running ? 'acting' : ctrl.looping ? 'watching' : 'idle';
    let headline = ctrl.running
      ? `Iteration in progress — phase: ${this.phase || 'starting'}. ${ctrl.parallel.maxTasks} task(s) running in parallel.`
      : ctrl.looping
        ? `Loop armed (${ctrl.todayCount}/${ctrl.maxPerDay} today). ${committed} iteration(s) committed.`
        : `Loop idle. ${feat.pending} features + ${fn.pending} hotspots waiting.`;
    const recommendations = [];
    const decided = [];
    if (now?.stuck) {
      status = 'alert';
      headline = `The run looks stuck: no sign of life for ${now.silent} minute(s).`;
      recommendations.push({ topic: 'stuck', text: 'If the model does not answer, cancel the run: what it has already changed is kept, and it can be restarted from there.', action: open('flow') });
    } else if (now?.usual && now.elapsed > now.usual * 2) {
      headline = `The run is slow, not stuck: ${now.elapsed} minute(s) so far, and one like this takes about ${now.usual}.`;
    } else if (now?.usual) {
      headline = `Iteration in progress — phase: ${this.phase || 'starting'}. ${now.elapsed} of about ${now.usual} minute(s).`;
    }
    if (feat.pending === 0 && fn.pending === 0 && ctrl.looping) {
      recommendations.push({ text: 'Backlog is empty — the Surveyor will refill it from a codebase analysis on the next due run, or press “survey” in the Backlog tab.', action: open('backlog') });
    }
    if (restartable.length) recommendations.push({ text: `${restartable.length} failed run(s) are restartable from the changes they already produced.`, action: open('runs') });

    const { improvements, features } = ctrl.batch;
    const best = bestSize(improvements + features);
    const next = best && Math.min(8, Math.max(1, best.size - features));
    if (best && next !== improvements) {
      recommendations.push({
        topic: 'size', action: { do: 'set_batch', improvements: next, features },
        text: `Runs that try ${best.size} things bring home ${best.perHour} changes an hour, against ${best.now.perHour} of those that try ${best.now.size}. Try ${next} improvement(s) and ${features} new feature(s) in each run.`,
      });
    }
    // Where the work fails is asked to the one that keeps it: a smaller change there lands more often.
    const lost = iters.slice(0, 10).filter((i) => i.rolledBack || LOST.has(i.status)).length;
    if (lost >= 5) {
      const where = this.ask('Risk', 'fragile_areas', {}, { title: 'Where does the work fail most?' });
      const area = where.reply?.areas?.[0];
      if (area) recommendations.push({ topic: `fragile:${area.area}`, text: `${lost} of the last 10 runs came to nothing, and ${area.area} is where they fail most. Ask for smaller changes there, or leave it out for a while.`, action: open('scope') });
    } else this.withdraw('Risk', 'fragile_areas');

    // What the network of the outcomes has learnt: who should work on what.
    const net = this.decisions();
    if (net.weak?.length) {
      const w = net.weak[0];
      decided.push(`Work on ${w.area} goes to other agents before ${w.agent}, which lands only ${Math.round(w.landRate * 100)}% of it (${w.landed} of ${w.attempts}).`);
      stats.weakestPairing = `${w.agent}/${w.area} ${Math.round(w.landRate * 100)}%`;
    }
    if (net.strong?.length) stats.strongestPairing = `${net.strong[0].agent}/${net.strong[0].area} ${Math.round(net.strong[0].landRate * 100)}%`;
    this.setBrief({ status, headline, stats, recommendations, decided });
  }
}

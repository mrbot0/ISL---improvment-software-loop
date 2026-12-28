import { controller } from '../core/controller.js';
import { machineState } from '../core/machine.js';
import { BaseManager } from './baseManager.js';
import { freedomOf, threshold } from './policy.js';
import { open, stoppedOnPurpose } from './signals.js';

const LOOKS = 5; //        one a minute: a peak is not a load
const MOST_TASKS = 6;
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/** Does the machine that does the work run well: the loop, the failures in a row, the load, the disk. */
export class OperationsManager extends BaseManager {
  constructor() {
    super('Operations', { icon: 'sliders', accent: 'violet', role: 'Runtime health & control' });
    this.standingBy = null; // why the loop, although on, is not starting anything
    this.alerted = false; //   has this streak been announced already?
    this.readMachine = machineState;
    this.machine = {};
    this.looks = [];
    this.on('agent.error', (e) => {
      if (stoppedOnPurpose(e) || e.willRetry) return;
      this.keep('failedPasses', this.recall('failedPasses', 0) + 1);
      this.analyze();
    });
    // A good pass ends the streak of the passes, not that of the runs.
    this.on('agent.finished', (e) => { if (e.status === 'done') this.keep('failedPasses', 0); });
    this.on('iteration.started', () => { this.standingBy = null; });
    this.on('iteration.finished', (e) => {
      if (e?.failure && !stoppedOnPurpose(e)) this.keep('failedRuns', this.recall('failedRuns', 0) + 1);
      else if (e?.status === 'committed') this.keep('failedRuns', 0);
      this._stopIfAsked();
      this.analyze();
    });
    this.on('control.tick', (e) => {
      if (e.skipped === 'daily_cap') this.standingBy = `the limit of ${e.maxPerDay} run(s) a day is reached, so nothing starts until midnight`;
      else if (e.skipped === 'not_leader') this.standingBy = `another ISL process is driving it (${e.leader})`;
      else if (e.skipped === 'budget') this.standingBy = 'the limit on spending is reached, so nothing starts until the next period or a higher limit';
      else if (e.skipped === 'model') this.standingBy = 'the company has not approved the model in use, so nothing starts until there is another one';
      this.analyze();
    });
    this.on('control.loop', (e) => {
      this.alerted = false;
      this.standingBy = null;
      // Whoever starts it again after it stopped by itself gives it a new chance, not one failure.
      if (e?.running && this.recall('stoppedAfter')) { this.keep('stoppedAfter', null); this.keep('failedRuns', 0); this.keep('failedPasses', 0); }
      this.analyze();
    });
    this.every(60_000, () => this.look());
    this.answers.why_nothing_runs = () => {
      const s = controller.state();
      const stopped = this.recall('stoppedAfter');
      if (!s.looping) return { summary: stopped ? `the improvement cycle stopped by itself after ${stopped} failures in a row` : 'the improvement cycle is off' };
      if (this.standingBy) return { summary: this.standingBy };
      return s.running ? { summary: `run #${s.current} is going on` } : { summary: `the next run starts within ${Math.ceil(s.intervalSeconds / 60)} minute(s)` };
    };
    this.answers.is_the_machine_full = () => {
      const m = this.look();
      if (m.freeDiskGb == null) return { ...m, summary: `${m.freeMemoryPct}% of the memory is free` };
      return { ...m, summary: `${m.freeDiskGb} GB of disk and ${m.freeMemoryPct}% of the memory are free` };
    };
  }

  /** Kept in the project: a restart of ISL is not a success. */
  get errorStreak() { return this.recall('failedRuns', 0) + this.recall('failedPasses', 0); }

  look() {
    this.machine = this.readMachine();
    const s = controller.state();
    if (s.running) this.looks = [...this.looks, { cpu: this.machine.cpuPct, queued: s.parallel.llmQueued, memory: this.machine.freeMemoryPct }].slice(-LOOKS);
    else this.looks = [];
    this.analyze();
    return this.machine;
  }

  /** A person asked for this, with a number: it is not a decision of the manager. Only one that may not touch anything leaves it. */
  _stopIfAsked() {
    const most = threshold('stopAfterFailures');
    const streak = this.recall('failedRuns', 0);
    if (!most || streak < most || !controller.looping || freedomOf(this.name) === 'observes') return;
    this.keep('stoppedAfter', streak);
    controller.stop();
    this.did(`Stopped the improvement cycle after ${streak} failures in a row, as you asked it to.`);
    this.send('broadcast', 'decision', { action: 'stopped', streak }, { severity: 'error', title: `Operations stopped the improvement cycle after ${streak} failures in a row` });
  }

  /** More tasks together than the model can take only wait in line; fewer than it can take leave it idle. */
  _betterParallel(now) {
    if (this.looks.length < LOOKS) return null;
    const queued = median(this.looks.map((l) => l.queued));
    const cpu = median(this.looks.map((l) => l.cpu ?? 0));
    const memory = median(this.looks.map((l) => l.memory));
    if (now > 1 && (queued >= now || memory < threshold('freeMemoryPct'))) return { value: now - 1, queued, memory, less: true };
    if (now < MOST_TASKS && queued === 0 && cpu < 60 && memory > 30) return { value: now + 1, queued, memory, less: false };
    return null;
  }

  analyze() {
    const s = controller.state();
    const { freeDiskGb, freeMemoryPct, cpuPct } = this.machine;
    const stats = {
      loopRunning: s.looping,
      iterating: s.running,
      pending: s.fleet.pending,
      maxPending: s.fleet.maxPending,
      errorStreak: this.errorStreak,
      backpressure: s.fleet.pending >= s.fleet.maxPending,
      parallel: s.parallel.maxTasks,
      llmQueued: s.parallel.llmQueued,
      restartable: s.restartable.length,
      freeDiskGb: freeDiskGb == null ? null : Math.round(freeDiskGb),
      freeMemoryPct,
      cpuPct,
    };
    let status = s.looping ? 'watching' : 'idle';
    let headline = s.looping
      ? `Loop running · ${s.parallel.maxTasks} task(s) in parallel · ${s.fleet.pending}/${s.fleet.maxPending} pending review.`
      : 'Loop stopped.';
    if (s.looping && this.standingBy) headline = `Loop on, but ${this.standingBy}.`;
    const stoppedAfter = this.recall('stoppedAfter');
    if (!s.looping && stoppedAfter) {
      status = 'alert';
      headline = `The improvement cycle stopped by itself after ${stoppedAfter} failures in a row.`;
    }
    const decided = [];
    let why = null;
    const many = threshold('failuresInARow');
    const failing = this.errorStreak >= many;
    const full = freeDiskGb != null && freeDiskGb < threshold('freeDiskGb');
    const tight = this.looks.length >= LOOKS && median(this.looks.map((l) => l.memory)) < threshold('freeMemoryPct');
    if (failing && s.looping) {
      status = 'alert';
      headline = `${this.errorStreak} failures in a row — the loop is STILL running and will keep trying. Investigate if it persists.`;
      const stopAt = threshold('stopAfterFailures');
      decided.push(stopAt ? `The loop goes on: it stops by itself at ${stopAt} failed runs in a row.` : 'The loop keeps running: only you stop it.');
      why = this.ask('Reliability', 'what_is_failing', { streak: this.errorStreak }, { title: 'What keeps failing?', severity: 'error' });
      if (why.reply) headline = `${this.errorStreak} failures in a row, the loop is still running. ${why.reply.summary}.`;
      if (!this.alerted) {
        this.alerted = true;
        this.send('broadcast', 'decision', { action: 'error_streak', reason: 'error_streak', streak: this.errorStreak }, { severity: 'error', title: 'Operations: repeated failures (loop kept running)' });
        this.log.error(`${this.errorStreak} consecutive failures — alerting, but the loop keeps running`);
      }
    } else if (full) {
      status = 'alert';
      headline = `Only ${freeDiskGb} GB of disk are free: when it is full, runs fail and nothing says why.`;
    } else if (stats.backpressure) {
      status = 'alert';
      headline = `Backpressure: ${s.fleet.pending} proposals awaiting review (cap ${s.fleet.maxPending}). The loop keeps producing (it commits to the work branch).`;
    } else if (tight) {
      status = 'alert';
      headline = `Only ${freeMemoryPct}% of the memory is free: the model and the checks are slowing each other down.`;
    }
    if (!failing) this.alerted = false;
    if (!why) this.withdraw('Reliability', 'what_is_failing');

    const recommendations = [];
    if (failing) recommendations.push({ text: why?.reply?.advice || 'Repeated failures: look at the last runs and at the logs.', topic: 'failures', action: open('runs') });
    if (full) recommendations.push({ text: 'Free some space: old working copies and models nobody uses take the most.', action: open('system') });
    if (stats.backpressure) recommendations.push({ text: 'Review or clear the pending queue when you can — the loop is not blocked by it.', action: open('proposals') });
    const better = this._betterParallel(s.parallel.maxTasks);
    if (better) {
      recommendations.push({
        topic: better.less ? 'parallel:less' : 'parallel:more', action: { do: 'set_parallel', value: better.value },
        text: better.less
          ? `${s.parallel.maxTasks} tasks together are too many for this computer: ${better.queued} calls wait in line and ${better.memory}% of the memory is free. Try ${better.value}.`
          : `The computer can do more: nothing waits in line with ${s.parallel.maxTasks} task(s) together. Try ${better.value}.`,
      });
    }
    if (stats.restartable > 0) recommendations.push({ text: `${stats.restartable} failed run(s) can be restarted from the changes they already made.`, action: open('runs') });
    this.setBrief({ status, headline, stats, recommendations, decided });
  }
}

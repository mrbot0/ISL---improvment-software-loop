import { listIterations } from '../db_iteration.js';
import { bootTimes, bootTrend, noteBoot } from '../workbench/bootTimes.js';
import { BaseManager } from './baseManager.js';
import { threshold } from './policy.js';
import { open } from './signals.js';

const seconds = (ms) => Math.round(ms / 100) / 10;

/** Does the program still start, and as fast as it used to? */
export class WorkbenchManager extends BaseManager {
  constructor() {
    super('Workbench', { icon: 'wrench', accent: 'orange', role: 'Local execution & boot health' });
    this.justHealed = false; // the start check of the CURRENT run was repaired
    this.on('workbench.finished', (e) => {
      const { iterationId = null, ok, checked, score = null, summary = '', bootMs = null } = e || {};
      this.keep('lastBoot', { iterationId, ok: !!ok, checked: !!checked, score, summary: String(summary).slice(0, 400), at: Date.now() });
      this.justHealed = false;
      if (!ok) this.keep('bootFailures', this.recall('bootFailures', 0) + 1);
      else if (bootMs) noteBoot(iterationId, bootMs);
      this.analyze();
    });
    this.on('workbench.healed', (e) => {
      this.keep('healed', this.recall('healed', 0) + 1);
      this.justHealed = true;
      this.did(`Repaired the start of the app in run #${e.iterationId}, with ${e.fixes} fix(es).`);
      this.analyze();
    });
    this.on('iteration.started', () => { this.justHealed = false; });
    this.on('iteration.finished', () => this.analyze());
    this.answers.does_it_start = () => {
      const { lastBoot } = this;
      if (!lastBoot) return null;
      return { ...lastBoot, summary: !lastBoot.checked ? lastBoot.summary : lastBoot.ok ? `it started in run #${lastBoot.iterationId}` : `it did not start in run #${lastBoot.iterationId}: ${lastBoot.summary}` };
    };
    this.answers.is_it_slower_to_start = () => {
      const { last, usual, factor } = bootTrend();
      if (last == null) return null;
      return { last, usual, factor, summary: usual ? `it takes ${seconds(last)} seconds to start, it used to take ${seconds(usual)}` : `it takes ${seconds(last)} seconds to start: a few more runs are needed to compare` };
    };
  }

  get lastBoot() { return this.recall('lastBoot'); }

  analyze() {
    const { lastBoot } = this;
    const healed = this.recall('healed', 0);
    const scored = listIterations(20).filter((i) => i.scores.workbench != null);
    const avgBoot = scored.length ? Math.round(scored.reduce((a, b) => a + b.scores.workbench, 0) / scored.length) : null;
    const brokeBoot = scored.filter((i) => i.scores.workbench < 100).length;
    const { last, usual, factor } = bootTrend(bootTimes());
    const stats = {
      lastBootOk: lastBoot?.checked ? lastBoot.ok : null,
      lastBootChecked: lastBoot ? lastBoot.checked : null, // false: there was nothing to start
      lastBootScore: lastBoot?.score ?? null,
      avgBootScore: avgBoot,
      bootFailures: this.recall('bootFailures', 0),
      autoHealed: healed,
      iterationsThatBrokeBoot: brokeBoot,
      bootSeconds: last == null ? null : seconds(last),
      usualBootSeconds: usual == null ? null : seconds(usual),
    };
    let status = 'watching';
    const average = avgBoot != null ? ` Boot health ${avgBoot}/100 across recent iterations.` : '';
    let headline = lastBoot && !lastBoot.checked
      ? lastBoot.summary
      : lastBoot
        ? lastBoot.ok
          ? `Last start check passed. ${lastBoot.summary || ''}${average}`
          : `The app does NOT boot — ${lastBoot.summary}`
        : scored.length
          ? `Last start check: ${scored[0].scores.workbench}/100, in run #${scored[0].id}.${average}`
          : 'No iteration has been booted yet.';
    if (lastBoot && !lastBoot.ok) {
      status = 'alert';
      // The others read this as "wait": it is said once for each reason, and forgotten when it starts again.
      if (this.changed('boot', lastBoot.summary || 'failed')) {
        this.shareFinding('blocker', 'The application does not start', lastBoot.summary, { severity: 'critical', lasting: false });
      }
    } else if (this.justHealed) {
      status = 'acting';
      headline = `The app boots. The workbench agent repaired ${healed} boot failure(s) that would otherwise have shipped.`;
    } else if (!lastBoot) {
      status = 'idle';
    }
    if (lastBoot?.ok) this.changed('boot', null);

    const recommendations = [];
    if (lastBoot && !lastBoot.ok) recommendations.push({ text: 'Look at what it writes while it starts, and let ISL try to repair it.', action: open('repair') });
    if (brokeBoot >= 2) recommendations.push({ text: `${brokeBoot} recent iteration(s) broke startup — the model is producing changes that pass tests but do not run.`, action: open('workbench') });
    if (factor && factor >= threshold('bootSlowdown')) {
      recommendations.push({ topic: 'slower', text: `The app takes ${seconds(last)} seconds to start, ${factor} times what it used to (${seconds(usual)}). Something added lately does too much at the start.`, action: open('workbench') });
    }
    this.setBrief({ status, headline, stats, recommendations, quiet: true });
  }
}

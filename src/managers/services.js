import { inventoryServices } from '../services/inventory.js';
import { readContracts } from '../services/contracts.js';
import { BaseManager } from './baseManager.js';
import { debounced, open } from './signals.js';

/** Do the services of the project hold together: is there code behind each one, and do they understand each other? */
export class ServicesManager extends BaseManager {
  constructor() {
    super('Services', { icon: 'link', accent: 'cyan', role: 'Microservice integration & contracts' });
    this.answers.do_services_agree = () => {
      const { calls, missing, broken, triedAt } = readContracts();
      if (!calls.length) return null;
      return { missing, broken, triedAt, summary: missing || broken ? `${missing} call(s) ask for something the other does not declare, ${broken} got no good answer when tried` : `the ${calls.length} call(s) between services find what they ask for` };
    };
    const recompute = debounced(() => this.analyze(), 800);
    for (const e of ['iteration.finished', 'proposal.applied', 'deploy.promoted', 'control.loop', 'services.tried']) this.on(e, recompute);
  }

  analyze() {
    let inv;
    try {
      inv = inventoryServices();
    } catch (err) {
      this.setBrief({ status: 'idle', headline: `Could not scan services/: ${err.message}`, stats: {} });
      return;
    }
    const { totals, health, services } = inv;
    if (!totals.services) {
      this.changed('unsafe_retry', null);
      this.setBrief({ status: 'idle', headline: 'This project is not split into services, so there are no seams to watch.', stats: { services: 0 } });
      return;
    }
    const implemented = services.filter((s) => s.state === 'implemented');
    const scaffolds = services.filter((s) => s.state !== 'implemented');
    const scored = implemented.filter((s) => s.health != null); // the others are in a language nobody could check
    const worst = [...scored].sort((a, b) => a.health - b.health)[0];
    const contracts = readContracts();
    const deaf = contracts.calls.filter((c) => c.state === 'missing' || (c.tried && !c.tried.ok));
    const stats = {
      services: totals.services,
      implemented: totals.implemented,
      scaffolds: totals.scaffolds,
      health,
      critical: totals.critical,
      high: totals.high,
      noTimeout: totals.noTimeout,
      unsafeRetry: totals.unsafeRetry,
      serviceCalls: contracts.calls.length,
      missingContracts: contracts.missing,
      brokenContracts: contracts.broken,
      weakest: worst ? { name: worst.name, health: worst.health } : null,
      graph: services.map((s) => ({ name: s.name, dependsOn: s.dependsOn, health: s.health, state: s.state })),
    };
    let status = 'watching';
    let headline = health == null
      ? `${totals.services} services. ISL cannot check how they call each other: it does not know their language well enough.`
      : `${totals.services} services · integration health ${health}/100 · ${totals.findings} finding(s).`;
    const recommendations = [];
    if (this.changed('unsafe_retry', totals.unsafeRetry)) {
      this.broadcast('alert', { reason: 'unsafe_retry', count: totals.unsafeRetry }, { severity: 'critical', title: 'Retry around an operation that is not safe to repeat' });
    }
    if (scaffolds.length) {
      status = 'alert';
      const names = scaffolds.map((s) => s.name).join(', ');
      headline =
        `${scaffolds.length} of ${totals.services} services are EMPTY — ` +
        `${names}: a directory, and no source code at all.`;
      recommendations.push({
        topic: 'empty', action: open('services'),
        text: `${names}: declared and not built. Implement them, or give what they were meant for ` +
          `to the code that does it today and delete the directories.`,
      });
    } else if (deaf.length) {
      status = 'alert';
      headline = `${deaf.length} call(s) between services find nobody to answer.`;
    } else if (totals.unsafeRetry > 0) {
      status = 'alert';
      headline = `${totals.unsafeRetry} retry loop(s) sit on operations that are not safe to repeat — a retry can do the same thing twice.`;
      recommendations.push({ text: 'Give those operations an idempotency key, or stop retrying them.', action: open('services') });
    } else if (totals.noTimeout >= 3) {
      status = 'alert';
      headline = `${totals.noTimeout} cross-service call(s) have no timeout — one hung dependency can take the whole request down.`;
    } else if (worst && worst.health < 60) {
      headline = `${worst.name} is the weakest seam (${worst.health}/100). ${totals.findings} integration finding(s) overall.`;
    } else if (totals.findings === 0 && scored.length) {
      status = 'idle';
      headline = scored.length < implemented.length
        ? `No integration defects in the ${scored.length} of ${implemented.length} services ISL can check.`
        : `${totals.implemented} implemented service(s), no integration defects detected.`;
    }
    for (const c of deaf.slice(0, 2)) {
      recommendations.push({
        topic: `call:${c.from}>${c.to} ${c.method} ${c.path}`, action: open('services'),
        text: c.state === 'missing'
          ? `${c.from} asks ${c.to} for ${c.method} ${c.path}, which ${c.to} does not declare (${c.file}:${c.line}).`
          : `${c.to} does not answer well to ${c.method} ${c.path}, which ${c.from} asks for (${c.file}:${c.line}).`,
      });
    }
    // The defects the scan can prove become work for the backlog. Which ones is decided when it is done.
    if (totals.critical || totals.high) {
      recommendations.push({ topic: 'integration-debt', text: `Put the ${Math.min(3, totals.critical + totals.high)} worst integration defects in the backlog.`, action: { do: 'queue_integration' } });
    }
    if (totals.noTimeout) recommendations.push({ text: `${totals.noTimeout} outbound call(s) need an explicit timeout and a defined failure path.`, action: open('services') });
    if (worst && worst.health < 60) recommendations.push({ topic: `weak:${worst.name}`, text: `Give ${worst.name} a focused pass — it is the weakest seam in the mesh.`, action: open('services') });
    this.setBrief({ status, headline, stats, recommendations });
  }
}

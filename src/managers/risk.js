import { listProposals } from '../db.js';
import { BaseManager } from './baseManager.js';
import { fragileAreas, reachOf } from './measures.js';
import { threshold } from './policy.js';
import { debounced, open, short } from './signals.js';

const WEIGHT = { critical: 8, high: 4, medium: 2, low: 1 };
const DAY = 86_400_000;

/** Which open changes can do the most damage, and what the security gate stopped. */
export class RiskManager extends BaseManager {
  constructor() {
    super('Risk', { icon: 'lock', accent: 'rose', role: 'Severity & security exposure' });
    this.answers.fragile_areas = () => {
      const areas = fragileAreas().filter((a) => a.failed >= 2).slice(0, 3);
      return areas.length ? { areas, summary: `the work fails most in ${areas.map((a) => `${a.area} (${a.failed} of ${a.tries})`).join(', ')}` } : null;
    };
    this.answers.riskiest_change = () => {
      const p = this.riskiest();
      return p ? { ...p, summary: p.file ? `“${short(p.title, 90)}”, ${p.severity} severity, on a file that ${p.dependents} others use` : `“${short(p.title, 90)}”, ${p.severity} severity` } : null;
    };
    const recompute = debounced(() => this.analyze());
    for (const e of ['proposal.created', 'proposal.apply_failed', 'verify.finished', 'proposal.approved']) this.on(e, recompute);
    this.on('iteration.finished', (e) => {
      const vetoed = e?.failure?.code === 'security-veto';
      const found = vetoed
        ? [{ kind: 'security-veto', severity: 'critical', message: String(e.error || e.failure.explanation || '').replace(/^security veto — /, '') }]
        : e?.securityFindings || [];
      if (!found.length) return;
      const at = Date.now();
      this.keep('findings', [...found.map(({ kind, severity, message, file }) => ({ kind, severity, message: short(message, 300), file, at })), ...this.recall('findings', [])].slice(0, 12));
      if (vetoed) {
        this.keep('vetoes', [at, ...this.recall('vetoes', [])].slice(0, 200));
        this.did(`The gate blocked a change: ${short(found[0].message)}`);
        this.shareFinding('risk', 'The security gate blocked a change', found[0].message, { severity: 'critical' });
      }
      this.analyze();
    });
  }

  /** Both survive a restart, and both get old: a block of three months ago is not a danger of today. */
  get gateVetoes() { return this.recall('vetoes', []).filter((at) => Date.now() - at < threshold('judgeDays') * DAY).length; }
  get recentFindings() { return this.recall('findings', []).filter((f) => Date.now() - f.at < threshold('judgeDays') * DAY); }

  /** Severity says how bad it would be, the files that use it say for how many. */
  riskiest(proposals = listProposals({ status: ['verified', 'failed', 'verifying'], limit: 40 })) {
    return proposals.map((p) => {
      const { file, dependents } = reachOf(p.paths || []);
      return { id: p.id, title: p.title, severity: p.severity, file, dependents, weight: (WEIGHT[p.severity] || 1) * Math.log2(2 + dependents) };
    }).sort((a, b) => b.weight - a.weight)[0] ?? null;
  }

  analyze() {
    const waiting = listProposals({ status: ['verified', 'failed', 'verifying'], limit: 200 });
    const sev = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const p of waiting) sev[p.severity] = (sev[p.severity] || 0) + 1;
    const failedApplies = listProposals({ status: 'apply_failed', limit: 50 }).length;
    const { recentFindings, gateVetoes } = this;
    const stats = {
      ...sev, openSecurity: waiting.filter((p) => p.agentId === 'security').length, failedApplies, openTotal: waiting.length,
      gateVetoes, recentGateFindings: recentFindings.length,
    };
    let status = 'watching';
    let headline = `${waiting.length} open · ${sev.critical} critical, ${sev.high} high.`;
    if (sev.critical > 0) {
      status = 'alert';
      headline = `${sev.critical} CRITICAL proposal(s) awaiting review — triage these first.`;
    } else if (recentFindings.length) {
      headline = `Security/safety gate active — blocked ${gateVetoes} unsafe change(s). Latest of ${recentFindings.length} finding(s): ${short(recentFindings[0].message)}`;
    } else if (sev.high >= 3) {
      headline = `${sev.high} high-severity proposals queued — review load is building.`;
    } else if (waiting.length === 0) {
      status = 'idle';
      headline = 'No open proposals. The security/safety gate is guarding every change.';
    }
    if (this.changed('critical_open', sev.critical)) {
      this.broadcast('alert', { reason: 'critical_open', count: sev.critical }, { severity: 'critical', title: `${sev.critical} critical proposal(s) need review` });
    }
    const recommendations = [];
    if (sev.critical > 0) recommendations.push({ text: `Review the ${sev.critical} critical proposal(s).`, action: open('proposals') });
    const first = waiting.length > 1 ? this.riskiest(waiting.slice(0, 40)) : null;
    if (first?.dependents >= 5) {
      stats.widestReach = first.dependents;
      recommendations.push({ text: `Start the review from “${short(first.title, 90)}”: ${first.dependents} files use ${first.file}.`, topic: `reach:${first.id}`, action: open('proposals') });
    }
    if (failedApplies > 0) recommendations.push({ text: `${failedApplies} approved change(s) failed to apply — likely a moved base commit; re-verify them.`, action: open('proposals') });
    this.setBrief({
      status, headline, stats, recommendations, gateFindings: recentFindings, gateVetoes, gateDays: threshold('judgeDays'),
      summary: gateVetoes ? `The gate has blocked ${gateVetoes} secret/destructive/weakening change(s) in the last ${threshold('judgeDays')} days.` : '',
    });
  }
}

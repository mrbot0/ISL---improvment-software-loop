import { ACTIVE_PROJECT_ID, REPO_ROOT } from '../config.js';
import { scanRepoSecretsQuietly } from '../core/governance.js';
import { licenceInventory } from '../core/licences.js';
import { getLastDependencyScan, isDependencyScanRunning } from '../deploy/depScan.js';
import { leftThisMachine } from '../platform/platformDb.js';
import { BaseManager } from './baseManager.js';
import { threshold } from './policy.js';
import { debounced, open } from './signals.js';

const DAY = 86_400_000;

/**
 * Everything that is exposed, in one place: known vulnerabilities, secrets in the code, licences that bind, data that
 * leaves this machine. Risk looks at the changes being made; this one at the project as it is.
 */
export class SecurityManager extends BaseManager {
  constructor() {
    super('Security', { icon: 'shield', accent: 'rose', role: 'Vulnerabilities, secrets, licences & outgoing data' });
    this.looked = null; // { secrets, licences }: reading the whole tree is not for every event
    this.answers.what_is_exposed = () => (this.looked ? { summary: this.inWords() } : null);
    this.answers.what_left_this_machine = () => {
      const out = this.out();
      return { ...out, summary: out.calls ? `${out.calls} request(s) to ${out.hosts.join(', ')} in ${threshold('judgeDays')} days, and ${out.refused} refused` : 'nothing has left this machine' };
    };
    const recompute = debounced(() => this.analyze(), 1000);
    const look = debounced(() => this.look(), 3000);
    for (const e of ['iteration.finished', 'project.source_changed']) this.on(e, look);
    for (const e of ['dependencies.checked', 'config.changed']) this.on(e, recompute);
    this.every(60 * 60_000, look);
  }

  start() {
    super.start();
    this._first = setTimeout(() => this.look(), 5000); // not while ISL is starting
    this._first.unref?.();
  }

  stop() { clearTimeout(this._first); super.stop(); }

  async look() {
    const root = REPO_ROOT;
    try {
      const secrets = await scanRepoSecretsQuietly({ root, maxFindings: 50 });
      if (this._stopped || root !== REPO_ROOT) return;
      const { flaggedCount, flagged } = licenceInventory({ root });
      this.looked = { secrets, licences: flaggedCount, licence: flagged[0] ?? null };
      this.analyze();
    } catch (err) { this.reportError('look for what is exposed', err); }
  }

  out() { return leftThisMachine({ days: threshold('judgeDays'), projectId: ACTIVE_PROJECT_ID }); }

  inWords({ secrets, licences } = this.looked) {
    const v = getLastDependencyScan()?.totals;
    return [
      v ? `${v.critical} critical and ${v.high} high vulnerabilities in the libraries` : 'the libraries have not been checked since ISL was started',
      `${secrets.total} possible secret(s) in the code`,
      licences ? `${licences} licence(s) to look at` : null,
    ].filter(Boolean).join(', ');
  }

  analyze() {
    if (!this.looked) {
      this.setBrief({ status: 'idle', headline: 'It is reading the project for the first time.', stats: {}, recommendations: [] });
      return;
    }
    const { secrets, licences, licence } = this.looked;
    const scan = getLastDependencyScan();
    const v = scan?.totals;
    const out = this.out();
    const grave = secrets.findings.filter((f) => ['critical', 'high'].includes(f.severity));
    const age = scan ? Math.floor((Date.now() - scan.scannedAt) / DAY) : null;
    const stats = {
      criticalVulns: v?.critical ?? null, highVulns: v?.high ?? null, secretsInCode: secrets.total, licencesToCheck: licences,
      requestsOut: out.calls, requestsRefused: out.refused, scanAgeDays: age,
    };
    const recommendations = [];
    let status = 'watching';
    let headline = `Nothing serious: ${this.inWords()}.`;
    if (grave.length) {
      status = 'alert';
      headline = `${grave.length} secret(s) that look real are written in the code.`;
      // The file and the line, never what is written there.
      recommendations.push({ topic: 'secrets', text: `Replace the secret in ${grave[0].file}, line ${grave[0].line}, and change it where it is used: whoever has a copy of the code has it.`, action: open('security') });
    }
    if (v?.critical) {
      if (status !== 'alert') headline = `${v.critical} critical vulnerability(ies) in the libraries of this project.`;
      status = 'alert';
      recommendations.push({ topic: 'vulnerabilities', text: `Update the libraries with a critical vulnerability first (${v.critical}), then those with a high one (${v.high}).`, action: open('security') });
    }
    if (!isDependencyScanRunning() && (age === null || age >= threshold('scanDays'))) {
      recommendations.push({ topic: 'scan', text: age === null ? 'Check the libraries for known vulnerabilities: it has not been done since ISL was started.' : `The libraries were last checked ${age} days ago. New vulnerabilities are published every day.`, action: { do: 'scan_dependencies' } });
    }
    if (licences) recommendations.push({ topic: 'licences', text: `Look at the licence of ${licence.name} (${licence.license})${licences > 1 ? ` and of ${licences - 1} more` : ''} before you distribute the program.`, action: open('governance') });
    if (out.refused && this.changed('refused', out.refused)) this.broadcast('risk', { refused: out.refused }, { severity: 'warn', title: `${out.refused} request(s) that would have taken data outside were refused` });
    const found = { secrets: secrets.findings.slice(0, 20).map(({ file, line, kind, severity }) => ({ file, line, kind, severity })) };
    this.setBrief({ status, headline, stats, recommendations, found, summary: out.calls ? `${out.calls} request(s) left this machine in ${threshold('judgeDays')} days.` : '' });
  }
}

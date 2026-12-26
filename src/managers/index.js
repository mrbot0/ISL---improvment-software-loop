import { ContextManager } from '../context/contextManager.js';
import { ReliabilityManager } from '../reliability/reliabilityManager.js';
import { ComplianceManager } from '../bestpractices/complianceManager.js';
import { DeploymentManager } from '../deploy/deployManager.js';
import { bus } from '../bus.js';
import { log } from '../logger.js';
import { CostsManager } from './costs.js';
import { DataManager } from './data.js';
import { DirectorManager } from './director.js';
import { ImplementationManager } from './implementation.js';
import { InsightsManager } from './insights.js';
import { KnowledgeManager } from './knowledge.js';
import { OperationsManager } from './operations.js';
import { QualityManager } from './quality.js';
import { ReviewsManager } from './reviews.js';
import { RiskManager } from './risk.js';
import { SecurityManager } from './security.js';
import { ServicesManager } from './services.js';
import { ThroughputManager } from './throughput.js';
import { WorkbenchManager } from './workbench.js';

export { bootBlocker, failureStreak } from './signals.js';

let managers = null;
let priming = null;
let watching = null; // the project the running managers are about

/**
 * Everything a manager remembers (streaks, last boot, inbox, questions) is about ONE project. Without
 * new ones, the project just opened would inherit the alarms of the previous one, and have them written
 * in its memory. Opening the same project again is not a reason to forget.
 */
function onProjectActivated({ projectId, repoRoot }) {
  const key = `${projectId}|${repoRoot}`;
  if (!managers || key === watching) return;
  watching = key;
  try {
    managers.all.forEach((m) => m.stop());
    hire();
  } catch (err) {
    log.error('managers', `could not restart on the new project: ${err.message}`);
  }
}

/** The ones at work now, or null before they start. */
export const runningManagers = () => managers;

export function startManagers() {
  if (managers) return managers;
  managers = {};
  hire();
  bus.on('project.activated', onProjectActivated);
  return managers;
}

/** Fill `managers` in place: the server keeps a reference to that object across projects. */
function hire() {
  const all = [
    new DirectorManager(),
    new QualityManager(),
    new ThroughputManager(),
    new ImplementationManager(),
    new ServicesManager(),
    new WorkbenchManager(),
    new ContextManager(),
    new ReliabilityManager(),
    new ComplianceManager(),
    new DeploymentManager(),
    new RiskManager(),
    new InsightsManager(),
    new OperationsManager(),
    new CostsManager(),
    new SecurityManager(),
    new ReviewsManager(),
    new KnowledgeManager(),
    new DataManager(),
  ];
  const names = all.map((m) => m.name);
  for (const m of all) {
    m.setPeers(names);
    m.start();
  }
  // Prime each brief once so the dashboard has content immediately.
  clearTimeout(priming);
  priming = setTimeout(() => all.forEach((m) => m.analyze?.()), 300);

  Object.assign(managers, { all, names, byName: Object.fromEntries(all.map((m) => [m.name, m])) });
}

export function stopManagers() {
  bus.off('project.activated', onProjectActivated);
  clearTimeout(priming);
  managers?.all.forEach((m) => m.stop());
  managers = null;
  watching = null;
}

/** Enable/disable a manager by name (used by Reliability to fix a misbehaving one). */
export function setManagerEnabled(name, on) {
  const m = managers && Object.hasOwn(managers.byName, name) ? managers.byName[name] : null;
  if (!m) return null;
  return { name, enabled: m.setEnabled(on) };
}

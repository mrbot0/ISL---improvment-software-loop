import { createAgent } from '../agents/custom.js';
import { emit } from '../bus.js';
import { ownAutoPromote, setAutoPromoteEnabled } from '../deploy/autoPromote.js';
import { autoRevertMode, getBakeWindowMinutes, setAutoRevert, setBakeWindowMinutes } from '../deploy/dora.js';
import { getAgent, getSetting, inOneWrite, listAgents, setSetting, updateAgent } from '../db.js';
import { getChangeBudget, setChangeBudget } from '../iteration/changeBudget.js';
import { ownCoverageFloor, ownCoverageMode, setCoverageGateFloor, setCoverageGateMode } from '../iteration/changedLineCoverage.js';
import { getFlakyRetries, quarantineOn, setFlakyRetries, setQuarantine } from '../iteration/flaky.js';
import { mutationMode, setMutationMode } from '../iteration/mutationCheck.js';
import { scopeGateMode, setScopeGateMode } from '../iteration/scopeGate.js';
import { copiedMode, setCopiedMode } from '../iteration/copiedCode.js';
import { attacksMode, setAttacksMode } from '../workbench/attacks.js';
import { changePolicy, policySnapshot } from '../managers/policy.js';
import { getHealthGuard, setHealthGuard } from './autonomy.js';
import { getProtectedPaths, ownQualityGates, protectedPathsSaved, setProtectedPaths, setQualityGates } from './governance.js';
import { getSchedule, setSchedule } from './improvementWindows.js';
import { chosenLanguage, setWritingLanguage } from './language.js';
import { managerNames } from './modelAssignments.js';
import { getRoutingConfig, setRoutingConfig } from './modelRouting.js';
import { inFront, setInFront } from '../handbook/use.js';
import { getPolicy, setPolicy } from './policy.js';
import { getScope, setScope } from './scope.js';

/**
 * THE SETTINGS OF A PROJECT IN ONE FILE.
 *
 * To begin a new project from the rules of another, to keep them under version control, to compare two of them. Every
 * part goes back in through the same function the page uses, so a file cannot write what a person could not.
 *
 * What is NOT in it: people and their roles, passwords, addresses of other tools, folders, and which model each agent
 * uses — those belong to a computer or to an organisation, not to the way of working.
 */
const FORMAT = 'isl-settings';
const bad = (message) => Object.assign(new Error(message), { status: 400 });
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

const OF_AN_ADDED_ONE = ['theme', 'owner', 'role', 'calledFor'];
export const agentAsSaved = (a) => ({
  enabled: a.enabled, maxProposals: a.maxProposals, maxTokens: a.maxTokens ?? null, scope: a.scope, objective: a.objective, instructions: a.systemPrompt,
  // Not the folder it was read from: that belongs to this computer.
  ...(a.custom ? { custom: { name: a.name, description: a.description, ...pick(a.custom, OF_AN_ADDED_ONE) } } : {}),
});

/** `[part, how it is read, how it is written]`. The order is the one in which they are written. */
const PARTS = {
  checks: [
    () => ({ gates: ownQualityGates(), coverage: { mode: ownCoverageMode(), least: ownCoverageFloor() }, scopeGate: scopeGateMode(), mutationCheck: mutationMode(), copiedCode: copiedMode(), attacks: attacksMode(), flaky: { retries: getFlakyRetries(), quarantine: quarantineOn() }, changeSize: getChangeBudget() }),
    (v) => {
      if (v.gates) setQualityGates(v.gates);
      if (v.coverage?.mode) setCoverageGateMode(v.coverage.mode);
      if (v.coverage?.least !== undefined) setCoverageGateFloor(v.coverage.least);
      if (v.scopeGate) setScopeGateMode(v.scopeGate);
      if (v.mutationCheck) setMutationMode(v.mutationCheck);
      if (v.copiedCode) setCopiedMode(v.copiedCode);
      if (v.attacks) setAttacksMode(v.attacks);
      if (v.flaky?.retries !== undefined) setFlakyRetries(v.flaky.retries);
      if (v.flaky?.quarantine !== undefined) setQuarantine(v.flaky.quarantine);
      if (v.changeSize) setChangeBudget(v.changeSize);
    },
  ],
  approvals: [() => pick(getPolicy(), ['enabled', 'rules']), (v, by) => setPolicy(v, by)],
  protectedPaths: [() => (protectedPathsSaved() ? getProtectedPaths() : null), (v) => setProtectedPaths(v)],
  autonomy: [
    () => ({ healthGuard: getHealthGuard(), releaseByItself: ownAutoPromote(), takeBackByItself: autoRevertMode(), watchMinutes: getBakeWindowMinutes(), applyMode: getSetting('applyMode', null), proposalsWaiting: getSetting('maxPendingProposals', null) }),
    (v) => {
      if (v.healthGuard !== undefined) setHealthGuard(v.healthGuard);
      if (v.releaseByItself !== undefined) setAutoPromoteEnabled(v.releaseByItself);
      if (v.takeBackByItself !== undefined) setAutoRevert(v.takeBackByItself);
      if (v.watchMinutes !== undefined) setBakeWindowMinutes(v.watchMinutes);
      if (v.applyMode != null) { if (!['branch', 'direct'].includes(v.applyMode)) throw bad("applyMode must be 'branch' or 'direct'"); setSetting('applyMode', v.applyMode); }
      if (v.proposalsWaiting != null) setSetting('maxPendingProposals', Math.min(500, Math.max(1, Math.round(Number(v.proposalsWaiting)) || 20)));
    },
  ],
  schedule: [() => getSchedule(), (v) => setSchedule(v)],
  work: [() => getScope(), (v) => setScope(v)],
  managers: [
    () => { const p = policySnapshot(); return { thresholds: Object.fromEntries(p.thresholds.map((t) => [t.key, t.value])), freedom: p.freedom, order: p.order, off: managerNames().filter((n) => getSetting(`manager.enabled.${n}`, true) === false) }; },
    (v) => {
      changePolicy(pick(v, ['thresholds', 'freedom', 'order']));
      if (Array.isArray(v.off)) for (const n of managerNames()) if ((getSetting(`manager.enabled.${n}`, true) !== false) === v.off.includes(n)) setSetting(`manager.enabled.${n}`, !v.off.includes(n));
    },
  ],
  agents: [
    () => Object.fromEntries(listAgents().map((a) => [a.id, agentAsSaved(a)])),
    (v, by) => {
      for (const [id, a] of Object.entries(v)) {
        let at = id;
        if (!getAgent(id)) {
          if (!a?.custom) continue; // an agent of another version of ISL
          at = createAgent({ ...pick(a.custom, ['name', 'description', ...OF_AN_ADDED_ONE]), instructions: a.instructions, include: a.scope?.include, exclude: a.scope?.exclude }).id;
        }
        updateAgent(at, { ...pick(a, ['enabled', 'maxProposals', 'maxTokens', 'objective']), scope: a.scope, systemPrompt: a.instructions }, { by, note: 'From a settings file' });
      }
    },
  ],
  models: [() => pick(getRoutingConfig(), ['enabled', 'minParamsB', 'minSavingRatio', 'maxFiles', 'maxSteps', 'maxTargetBytes', 'agents']), (v) => setRoutingConfig(v)],
  handbook: [() => inFront(), (v) => setInFront(v)],
  language: [() => chosenLanguage(), (v) => setWritingLanguage(v)],
};
export const PART_NAMES = Object.keys(PARTS);
/** Each part weighs as much as changing the same thing on its page: a file is not a way around a role. */
export const PART_NEEDS = Object.freeze({
  checks: ['governance.write'], approvals: ['governance.write'], protectedPaths: ['governance.write'], managers: ['governance.write'],
  autonomy: ['governance.write', 'deploy.promote', 'deploy.revert'], schedule: ['scope.write'], work: ['scope.write'], language: ['scope.write'],
  agents: ['agents.write'], handbook: ['agents.write'], models: ['models.write'],
});
const readAll = () => settingsNow();
/** What is in use, part by part. `but` are the parts to leave out. */
export const settingsNow = ({ but = [] } = {}) => Object.fromEntries(Object.entries(PARTS).filter(([k]) => !but.includes(k)).map(([k, [get]]) => [k, get()]));

export const exportSettings = ({ project = null, version = null } = {}) => ({ format: FORMAT, version: 1, isl: version, project, savedAt: new Date().toISOString(), settings: readAll() });

/** The file as an object that can be trusted to have this shape, whatever was sent. */
function opened(file) {
  let doc = file;
  if (typeof file === 'string') try { doc = JSON.parse(file); } catch { throw bad('This is not a settings file of ISL'); }
  if (doc?.format !== FORMAT || !doc.settings || typeof doc.settings !== 'object' || Array.isArray(doc.settings)) throw bad('This is not a settings file of ISL');
  if (doc.version !== 1) throw bad('This settings file was written by a newer version of ISL');
  return Object.fromEntries(PART_NAMES.filter((k) => Object.hasOwn(doc.settings, k)).map((k) => [k, doc.settings[k]]));
}

const isTree = (v) => v && typeof v === 'object' && !Array.isArray(v);
const text = (v) => (v === undefined || v === null ? null : typeof v === 'string' ? v : JSON.stringify(v));
/** `gates.minScore: 70 → 80`, one for each value that would change. What the file does not name stays as it is. */
function differences(now, then, at = []) {
  if (isTree(then) && isTree(now)) return Object.keys(then).flatMap((k) => differences(now[k], then[k], [...at, k]));
  return text(now) === text(then) ? [] : [{ what: at.join('.'), from: text(now)?.slice(0, 400) ?? null, to: text(then)?.slice(0, 400) ?? null }];
}

/** What would change, part by part. Nothing is written. */
export function previewSettings(file) {
  const next = opened(file);
  const now = readAll();
  return { parts: Object.keys(next).map((name) => ({ name, needs: PART_NEEDS[name], changes: differences(now[name], next[name]) })) };
}

function write(next, by) {
  // All of it or nothing: a file with one wrong value must not leave half of its rules behind.
  inOneWrite(() => { for (const k of PART_NAMES) if (Object.hasOwn(next, k)) PARTS[k][1](next[k], by); });
  emit('config.changed', { what: 'settings-file' });
}

/**
 * @param {{parts?: string[], may?: (capability: string) => boolean}} options  `parts` to take, all of them when it is
 * not given; `may` answers for who asks
 */
export function importSettings(file, { parts = null, by = 'operator', may = () => true } = {}) {
  const next = opened(file);
  for (const k of Object.keys(next)) if (parts && !parts.includes(k)) delete next[k];
  const before = readAll();
  const changed = Object.keys(next).filter((k) => differences(before[k], next[k]).length);
  const refused = changed.filter((k) => !PART_NEEDS[k].every(may));
  if (refused.length) throw Object.assign(bad(`Your role in this project does not allow changing: ${refused.join(', ')}. Leave these parts out.`), { status: 403 });
  if (!changed.length) return { deleted: 0, changed, putBack: () => {} };
  write(pick(next, changed), by);
  return { deleted: changed.length, changed, putBack: () => write(pick(before, changed), by) };
}

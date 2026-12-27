import { getSignal } from './reliabilityDb.js';
import { getOutcome } from './outcomes.js';

/**
 * WHAT A CORRECTION MAY TOUCH, AND WHO MAY SAY YES TO IT.
 *
 * A correction carries a patch, and the patch decides what it really does: one changes how many tasks run together,
 * another switches a manager off. So the permission is the one of the thing being changed, not the one of "applying a
 * correction", whoever asks and from wherever: the page, the button of an advice, or Alfred.
 */

const whole = (v, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : undefined);

/** Only the settings a correction is allowed to change, within their limits. Some patches are written by a model. */
export function safePatch(applyTo, patch) {
  const p = patch && typeof patch === 'object' ? patch : {};
  const kept = applyTo === 'agent'
    ? {
      objective: typeof p.objective === 'string' && p.objective.trim() ? p.objective.trim().slice(0, 4000) : undefined,
      maxProposals: whole(p.maxProposals, 1, 3),
      enabled: typeof p.enabled === 'boolean' ? p.enabled : undefined,
    }
    : applyTo === 'control'
      ? { parallelism: whole(p.parallelism, 1, 4), improvements: whole(p.improvements, 0, 6), features: whole(p.features, 0, 4) }
      : applyTo === 'manager'
        ? { manager: typeof p.manager === 'string' ? p.manager : undefined, enabled: p.enabled !== false }
        : {};
  const said = Object.fromEntries(Object.entries(kept).filter(([, v]) => v !== undefined));
  return Object.keys(said).length && (applyTo !== 'manager' || said.manager) ? said : null;
}

const RIGHTS = { manager: { capability: 'governance.write', admin: true }, agent: { capability: 'agents.write' }, control: { capability: 'scope.write' } };

/** What is asked of who applies correction `id`, or puts it back. */
export function rightsFor(id, { undo = false } = {}) {
  const applyTo = undo ? getOutcome(id)?.undo?.applyTo : getSignal(id)?.applyTo;
  return RIGHTS[applyTo] ?? { capability: 'loop.run' };
}

/**
 * May a manager apply it without asking? Only one worked out from the figures, never one proposed by a model (it has
 * no topic), and only if all it changes is how much is done at a time.
 */
export function mayGoAlone(id) {
  const s = getSignal(id);
  if (!s?.topic) return false;
  const keys = Object.keys(safePatch(s.applyTo, s.patch) ?? {});
  return keys.length > 0 && (s.applyTo === 'control' || (s.applyTo === 'agent' && keys.every((k) => k === 'maxProposals')));
}

import os from 'node:os';
import { approver } from './modelCatalogue.js';
import { placeOf } from './modelPlace.js';

/** Which of the models that are there can do the work of an agent, and which one is the strongest. */
export const LIMITS = Object.freeze({
  minParamsB: 4, //        below this, local models stop emitting reliable tool calls
  maxMemoryShare: 0.7, //  a model bigger than this share of the machine's memory will not run well
});

export const norm = (id) => String(id || '').trim().toLowerCase().replace(/:latest$/, '');
export const same = (a, b) => norm(a) === norm(b);

/**
 * Installed, able to chat, able to call tools, big enough, and that fit.
 *
 * A model that runs REMOTELY is never offered, whatever its size: Ollama lists cloud models next to
 * the local ones, and choosing one sends the project's source to somebody else's computer. That is
 * the operator's decision, not a manager's — so `chosen`, the ids the operator named explicitly
 * (the configured model, a pin), is exempt from that rule and from the size limits. The egress policy
 * still has the last word when the call is made.
 */
export function usable(models, { memoryBytes = os.totalmem(), chosen = [] } = {}) {
  const limitGB = (memoryBytes / 1e9) * LIMITS.maxMemoryShare;
  const approved = approver();
  return (models ?? []).filter((m) =>
    m && m.chat !== false && !m.embedding &&
    approved(placeOf(m.id).name) && // whoever chose it
    m.tools !== false && //  unknown is allowed; a declared "no" is not
    (chosen.some((id) => same(id, m.id)) || (
      !m.remote &&
      (m.paramsB == null || m.paramsB >= LIMITS.minParamsB) &&
      (m.sizeGB == null || m.sizeGB <= limitGB))));
}

export const strongest = (models) => [...models].sort((a, b) => (b.paramsB ?? 0) - (a.paramsB ?? 0) || Number(!!b.loaded) - Number(!!a.loaded))[0] ?? null;

/** What works when the model somebody wrote is not there: the strongest that can do everything or, with none like that, the strongest that talks. */
export function bestOf(models, { last = null } = {}) {
  const here = (models ?? []).filter((m) => m && !m.remote && m.chat !== false && !m.embedding);
  const able = usable(here);
  const approved = approver();
  const from = able.length ? able : here.filter((m) => approved(placeOf(m.id).name));
  const best = strongest(from);
  // Between two of the same size it does not go back and forth: a change of model is a load from the disk.
  const still = last && from.find((m) => same(m.id, last));
  return still && (still.paramsB ?? 0) === (best.paramsB ?? 0) ? still : best;
}

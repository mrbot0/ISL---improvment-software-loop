import { audit, getPlatformSetting, setPlatformSetting } from '../platform/platformDb.js';

/**
 * THE MODELS THE COMPANY APPROVED.
 *
 * Which servers may receive the code is decided in `egress.js`. This is about the models themselves: a legal office
 * reads the licence of one, a security office tries another, and from then on those are the ones, for every project and
 * for every agent. It is a list of names, where `*` stands for anything: `qwen3-coder:*`.
 *
 * It holds where the question is asked, not only where a model is chosen: a name written in an environment variable, or
 * chosen before the list was made, is refused all the same. Off until somebody turns it on.
 */
const KEY = 'models.approved';
const bad = (message) => Object.assign(new Error(message), { status: 400 });
const tidy = (name) => String(name ?? '').trim().toLowerCase().replace(/^(?:remote|local):/, '').replace(/:latest$/, '');

export class ModelNotApproved extends Error {
  name = 'ModelNotApproved';
  status = 409;
}

export function approvedModels() {
  const kept = getPlatformSetting(KEY, null) || {};
  return { on: !!kept.on, models: Array.isArray(kept.models) ? kept.models : [] };
}

const asRule = (name) => new RegExp(`^${tidy(name).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
/** One question to the settings, for as many models as there are to look at. @returns {(name:string) => boolean} */
export function approver() {
  const { on, models } = approvedModels();
  if (!on) return () => true;
  const rules = models.map(asRule);
  return (name) => { const n = tidy(name); return rules.some((r) => r.test(n)); };
}
export const isApproved = (name) => approver()(name);

export function mustBeApproved(name) {
  if (!isApproved(name)) throw new ModelNotApproved(`the company has not approved the model ${name}`);
}

export function setApprovedModels({ on, models } = {}, actor = 'system') {
  const now = approvedModels();
  const list = models === undefined ? now.models : [...new Set((Array.isArray(models) ? models : []).map(tidy).filter(Boolean))];
  if (list.length > 300) throw bad('At most 300 models.');
  // Two wildcards say everything a name needs, and a long row of them takes for ever to compare.
  for (const m of list) if (m.length > 200 || /\s/.test(m) || (m.match(/\*/g) || []).length > 2) throw bad(`This is not the name of a model: ${m.slice(0, 60)}`);
  const next = { on: on === undefined ? now.on : !!on, models: list };
  if (next.on && !list.length) throw bad('Approve at least one model: with none, no agent could work.');
  setPlatformSetting(KEY, next);
  audit('models.approved_changed', { actor, detail: next });
  return next;
}

/**
 * WHAT SOMEBODY MAY DO IN A PROJECT, ONE THING AT A TIME.
 *
 * The table of the routes (`accessPolicy.js`), the roles that come with ISL, the ones a company makes for itself and the
 * page where they are ticked all read this list. A word here is a promise: each one is asked for by at least one route,
 * and a test says so, because a box to tick that changes nothing is worse than no box.
 */
export const CAPABILITY_GROUPS = Object.freeze({
  see: ['project.read', 'code.read', 'audit.read', 'evidence.read'],
  work: ['loop.run', 'agents.run', 'research.run', 'services.run', 'chat.use', 'files.write'],
  steer: ['backlog.write', 'context.write', 'scope.write', 'agents.write', 'models.write'],
  decide: ['review.decide', 'deploy.promote', 'deploy.revert'],
  rules: ['governance.write', 'budget.write', 'connections.write', 'roles.write'],
});
export const CAPABILITIES = Object.freeze(Object.values(CAPABILITY_GROUPS).flat());

/**
 * What a capability cannot do without. Nothing works for who cannot see the project; the assistant answers with the
 * code, a file is opened before it is written, and nobody should approve a change they cannot read.
 */
export const NEEDS = Object.freeze({
  'files.write': 'code.read', 'chat.use': 'code.read', 'agents.run': 'code.read', 'agents.write': 'code.read', 'review.decide': 'code.read',
});

/** These and whatever they need, in the order of the list. What is not in the list is left out. */
export function withWhatTheyNeed(wanted) {
  const all = new Set(['project.read', ...wanted, ...wanted.map((c) => NEEDS[c]).filter(Boolean)]);
  return CAPABILITIES.filter((c) => all.has(c));
}

const { see, work, steer, decide } = CAPABILITY_GROUPS;
/**
 * The roles that come with ISL. They are lists and not steps of a ladder: an `auditor` is not a weaker `owner`, it
 * reads the whole record and none of the code. As a level, it would have been given the code without anybody noticing.
 */
export const ROLE_CAPS = Object.freeze({
  viewer: see,
  operator: [...see, ...work, ...steer],
  approver: [...see, ...work, ...steer, ...decide],
  owner: CAPABILITIES,
  auditor: ['project.read', 'audit.read', 'evidence.read'],
});

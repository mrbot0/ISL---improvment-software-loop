/**
 * WHICH EVENT MAKES WHICH DATA STALE (ISL_Frontend §3 P0, §7 P0).
 *
 * The dashboard had a shared cache with WebSocket-driven invalidation (F4) and — measured across the
 * views — used it nowhere. Eight views and three widgets each ran their own `setInterval`: the
 * iteration detail refetched every 3 seconds, the runtime every 4, four more every 5, forever,
 * whether or not anything had happened. That is a request every few hundred milliseconds across an
 * open dashboard, to learn "nothing changed" nearly every time, while the server was already
 * pushing the truth down a socket the page had open.
 *
 * The fix is not "poll less" — it is to let the event that CAUSED the change say what it invalidated.
 * This table is that mapping, kept in one file on purpose: an event type and the data it makes stale
 * are one fact, and splitting it across eight views is how the two drift apart.
 *
 * Keys ending in `*` are prefix wildcards (see `invalidateResource`), which is how a per-id resource
 * like `iteration:214` is refreshed without this table needing to know the ids.
 *
 * A slow interval REMAINS on each resource as a safety net, because a dropped socket must degrade
 * into a stale-but-eventually-correct page rather than a frozen one. It is measured in tens of
 * seconds instead of single digits, so the common case costs almost nothing.
 */
export const EVENT_KEYS = {
  // ── the iteration pipeline ────────────────────────────────────────────────
  'iteration.started': ['iterations*', 'iteration:*', 'runs:*', 'backlog', 'backlog-claims', 'inbox'],
  'iteration.phase': ['iteration:*'],
  'impl.task_started': ['iteration:*'],
  'impl.task_finished': ['iteration:*', 'conversations:*', 'conversation:*'],
  'impl.repair_started': ['iteration:*'],
  'impl.repair_finished': ['iteration:*'],
  'impl.left_out': ['iteration:*'],
  'iteration.replayed': ['iteration:*', 'runs:*'],
  'iteration.plan': ['iterations*', 'iteration:*', 'decisions', 'security:risk', 'backlog'],
  'iteration.finished': ['iterations*', 'iteration:*', 'runs:*', 'decisions', 'security:risk', 'backlog', 'health-index:*', 'context:situation', 'inbox', 'review:*', 'insight:*', 'governance-cost:*', 'summary:commits', 'memory', 'impact', 'backlog-claims', 'changelog', 'similar:*', 'digest:*', 'coverage', 'structural', 'governance-autonomy', 'unlanded', 'auto-promote', 'flaky', 'regression:*', 'project-map', 'dependency-graph', 'models-compare:*', 'projects-overview', 'economics:*', 'debt:*', 'skills'],
  'review.decided': ['review:*', 'insight:review', 'inbox', 'auto-promote'],
  'review.assigned': ['review:*', 'inbox'],
  'impl.answered': ['conversations:*'],
  'backlog.handed_over': ['backlog'],
  'backlog.taken_in': ['backlog', 'governance-trackers'],
  'agent.started': ['conversations:*'],
  'agent.finished': ['conversations:*', 'conversation:*', 'prompts:*', 'agent-reads:*', 'skills', 'handbook'],
  'impl.duel': ['iteration:*', 'model-assignments'],
  'survey.finished': ['backlog', 'scope'],
  'research.finished': ['backlog', 'inbox'],
  'research.asked': ['research'],
  'research.step': ['research'],
  'research.done': ['research', 'knowledge', 'agent-reads:*'],

  // ── the control plane ─────────────────────────────────────────────────────
  'control.loop': ['runs:*', 'health'],
  'control.tick': ['runs:*'],
  'control.stuck': ['runs:*', 'inbox', 'health'],
  'control.restart_all_done': ['runs:*', 'iterations*', 'inbox'],
  'languages.changed': ['languages'],
  'config.changed': ['history:*', 'agent-reads:*', 'timeline:*', 'backlog', 'backlog-claims', 'goal', 'scope', 'schedule', 'model-routing', 'models', 'models-installed', 'model-assignments', 'memory', 'health', 'inbox', 'governance-*', 'auto-promote', 'prompts:*', 'writing-language', 'manager-settings', 'manager:*', 'today', 'looks', 'review:*', 'admin:company-rules', 'admin:approved-models', 'admin:limits', 'economics:*', 'debt:*', 'research', 'skills', 'handbook'],
  'coverage.measured': ['coverage-measured', 'coverage', 'impact', 'project-map', 'debt:*'],

  // ── models ────────────────────────────────────────────────────────────────
  'models.assigned': ['models', 'model-assignments', 'timeline:*'],
  'models.detected': ['models', 'models-installed', 'model-assignments', 'health'],
  'model.adopted': ['models', 'models-installed', 'model-assignments', 'model-pulls', 'health'],
  'model.pull': ['model-pulls'],
  'bench.progress': ['models-bench'],
  'bench.finished': ['models-bench'],

  // ── everything else that changes data a view is showing ───────────────────
  'deploy.promoted': ['request', 'timeline:*', 'dora:*', 'health-index:*', 'inbox', 'health', 'unlanded', 'auto-promote', 'files:*', 'services'],
  'deploy.change_request': ['request', 'auto-promote', 'governance-trackers'],
  'preview.changed': ['previews'],
  'attacks.started': ['attacks'],
  'attacks.finished': ['attacks'],
  'request.seen': ['request', 'inbox'],
  'request.changed': ['request', 'inbox', 'unlanded', 'auto-promote', 'governance-trackers', 'health'],
  'deploy.parked': ['inbox', 'health', 'unlanded'],
  'deploy.strategy': ['cloud'],
  'deploy.tf_checked': ['cloud'],
  'dora.deployed': ['dora:*'],
  'dora.breach': ['dora:*', 'reliability:*', 'inbox'],
  'runtime.state': ['runtime', 'runtime-schema'],
  'runtime.service': ['runtime'],
  'repair.diagnosed': ['repair'],
  'repair.finished': ['repair'],
  'context.pages': ['knowledge', 'governance-trackers'],
  'context.built': ['context:*', 'inbox', 'services'],
  'context.answered': ['context:*', 'inbox'],
  'context.glossary': ['context:glossary'],
  'services.tried': ['services'],
  'docs.verified': ['context:*'],
  'compliance.checked': ['compliance'],
  'reliability.distilled': ['reliability:*', 'memory'],
  'reliability.applied': ['reliability:*', 'inbox'],
  'file.saved': ['files:*', 'services', 'health'],
  'proposal.created': ['proposals:*', 'inbox'],
  'proposal.approved': ['prompts:*', 'proposals:*', 'calibration', 'decisions', 'inbox', 'proposal:*'],
  'proposal.rejected': ['prompts:*', 'proposals:*', 'calibration', 'decisions', 'inbox', 'proposal:*'],
  'proposal.applied': ['prompts:*', 'proposals:*', 'health', 'proposal:*'],
  'proposal.apply_failed': ['proposals:*', 'inbox', 'proposal:*'],
  'verify.finished': ['proposals:*', 'proposal:*', 'inbox'],
  // A different codebase, or the same one from another folder: nothing cached is about it any more.
  'project.activated': ['*'],
  'project.source_changed': ['*'],
  'project.changed': ['projects', 'projects-overview', 'history:*'],
  // ── more than one person at the same work ─────────────────────────────────
  'comment.changed': ['comments:*', 'comment-counts:*'],
  'inbox.changed': ['inbox', 'inbox-people:*'],
  'company.notice': ['company-notices', 'admin:notices'],
  'company.look': ['look'],
  'access.changed': ['access-requests', 'projects', 'governance-roles'],
  'team.changed': ['projects', 'projects-overview', 'campaigns'],
  'campaign.changed': ['campaigns', 'campaign:*', 'projects-overview'],
};

/**
 * A manager brief is a single event type carrying many different subjects, so it needs the manager's
 * name to say what it touched. Kept apart from the table above rather than folded in, because the
 * lookup is on a different field and pretending otherwise would make both harder to read.
 */
export const MANAGER_KEYS = {
  Risk: ['security:risk', 'inbox'],
  Reliability: ['reliability:*', 'inbox'],
  Deployment: ['dora:*'],
  Context: ['context:status', 'context:situation', 'inbox'],
  Operations: ['runtime', 'services'],
  Insights: ['health-index:*'],
};

/** Whatever a manager says changes its own page, and the page of the day. */
const ANY_MANAGER_KEYS = (name) => [`manager:${name}`, 'today'];

/** Every resource key an event invalidates. Unknown events invalidate nothing — deliberately. */
export function keysForEvent(ev) {
  if (!ev?.type) return [];
  if (ev.type === 'manager.brief') return !ev.manager ? [] : [...ANY_MANAGER_KEYS(ev.manager), ...(MANAGER_KEYS[ev.manager] || [])];
  return EVENT_KEYS[ev.type] || [];
}

/**
 * The safety-net refresh for a resource, in ms.
 *
 * Only for the case where the socket is down or an event we do not model happened. Long by design:
 * the events above are the real update path, and a short interval here would quietly restore the
 * polling this replaced.
 */
export const SAFETY_NET_MS = 60_000;

/** Faster net for the two things an operator watches live and would notice lagging. */
export const SAFETY_NET_LIVE_MS = 20_000;

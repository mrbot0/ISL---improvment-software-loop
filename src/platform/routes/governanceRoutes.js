import {
  ownQualityGates, scoreBar, setQualityGates,
  getProtectedPaths, setProtectedPaths, protectedPathsSaved, protectedViolations,
  scanRepoSecrets,
} from '../../core/governance.js';
import { normalPath } from '../accessPolicy.js';
import { companyRules } from '../../core/companyRules.js';
import { allLimits, limitsOf, limitsIn, withUse } from '../../core/spendingLimits.js';
import { masker } from '../../core/mask.js';
import { licenceInventory } from '../../core/licences.js';
import { copiedInProject } from '../../iteration/copiedCode.js';
import { egressPolicy, setEgressPolicy, EGRESS_MODES, redactText, classifyHost } from '../../core/egress.js';
import { egressPage, egressSummary, verifyEgressChain, sealEgressSegment, listEgressCheckpoints,
  auditPage, verifyAuditChain, sealAuditSegment, audit } from '../platformDb.js';
import { evidenceable, buildEvidencePack, renderEvidenceHtml, verifyEvidencePack } from '../../core/evidencePack.js';
import { CAPABILITY_GROUPS } from '../capabilities.js';
import { accessOf, can, giveRole, listGroupRoles, listProjectRoles, listRoles, projectIsClosed, takeRole } from '../rbac.js';
import { hasRight } from '../rights.js';
import { getUser, listUsers } from '../users.js';
import { getPolicy, setPolicy, validatePolicy, simulate, OUTCOMES, CONDITIONS } from '../../core/policy.js';
import { budgetState, costOf, setBudget, getRates, setRates, usageBreakdown, usageDuring, efficiency } from '../../core/costMeter.js';
import { buildGoldenSet, getGoldenSet, scoreConfig, compareConfigs } from '../../core/evalHarness.js';
import { getChangeBudget } from '../../iteration/changeBudget.js';
import { healthReport } from '../../iteration/healthIndex.js';
import { listReviewQueue } from '../../core/reviewQueue.js';
import { projectAreas } from '../../context/contextAgent.js';
import { loopAgents } from '../../agents/specialists.js';
import { ACTIVE_PROJECT_ID, llm, ollama } from '../../config.js';
import { db } from '../../db.js';
import { getKpi } from '../../db_iteration.js';
import { emit } from '../../bus.js';
import { insideHosts, setInsideHosts } from '../../core/outbound.js';
import { KINDS, mailServer, setMailServer } from '../../connect/channels.js';
import { digestSending, setDigestSending } from '../../connect/digestSender.js';
import { WEBHOOK_EVENTS, addWebhook, changeWebhook, deliveriesOf, removeWebhook, sendAgain, tryWebhook, webhooksFor } from '../../connect/webhooks.js';
import { gone } from '../undo.js';
import { dismissInjection, listInjections } from '../../core/untrusted.js';
import { remoteByDefault } from '../../core/modelPlace.js';
import { sealToFile } from '../archive.js';
import { listLimit, pageAsked, periodAsked, periodBefore, upToNow } from '../limits.js';
import { requireRight } from '../authMiddleware.js';

/** A denominator that fails must not take the whole cost report with it. */
const safeCount = (fn) => { try { return fn() || 0; } catch { return 0; } };

const landedSince = (since) =>
  db.prepare("SELECT COUNT(*) AS n FROM iterations WHERE status = 'committed' AND COALESCE(finished_at, started_at) >= ?").get(since).n;

/** How much the health score moved since then: from the last snapshot before it, or the first one after. */
function healthMoveSince(since) {
  const from = db.prepare('SELECT score FROM health_snapshots WHERE ts < ? ORDER BY ts DESC, id DESC LIMIT 1').get(since)
    || db.prepare('SELECT score FROM health_snapshots WHERE ts >= ? ORDER BY id LIMIT 1').get(since);
  return from ? healthReport({ limit: 1 }).score - from.score : 0;
}

/** The row a seal stops at. Null is the newest one, so a value that is not a row must not become null. */
function sealUpTo({ upToId = null } = {}) {
  if (upToId === null || (Number.isInteger(upToId) && upToId > 0)) return upToId;
  throw Object.assign(new Error('upToId must be a positive number or null'), { status: 400 });
}

/** Whether nobody has touched the record. It reads it all, so it is said with the first page and not with each one. */
const stateOf = (req, verify) => (req.query.before ? {} : { chain: verify() });

const actorOf = (req) => req.user?.email || req.user?.id || 'system';

/**
 * GOVERNANCE ROUTES — the enterprise controls: quality gates, protected paths, a repo-wide secret
 * scan, the dependency licence inventory, and outbound webhooks.
 *
 * The two scans are slow-ish (they read the working tree / node_modules), so their results are
 * cached in-process and refreshed on demand rather than recomputed per request.
 */
const scans = new Map(); // project and kind → what was found: another project never sees it
const lastScan = (kind) => scans.get(`${ACTIVE_PROJECT_ID} ${kind}`);
const keepScan = (kind, found, project = ACTIVE_PROJECT_ID) => { scans.set(`${project} ${kind}`, found); return found; };

const RULE_ADDRESS = /^\/api\/(governance\/(gates|protected|settings-file|trackers|webhooks|egress|policy|roles|cost\/(budget|rates))|autonomy|coverage-gate|scope-gate|copied-code|change-budget)(\/[\w@.-]+)?$/;
const ONLY_ASKS = /\/(check|seal|preview|simulate)$/;

/** A rule that changes is announced: the other open pages show it, and what was worked out with the old one is dropped. */
export function announceRuleChanges(req, res, next) {
  const at = normalPath(req.path);
  if (req.method !== 'GET' && RULE_ADDRESS.test(at) && !ONLY_ASKS.test(at)) {
    // Before the answer leaves: whoever made the change asks again as soon as it arrives.
    const send = res.json.bind(res);
    res.json = (body) => { if (res.statusCode < 400) emit('config.changed', { what: 'rules' }); return send(body); };
  }
  next();
}

export function mountGovernanceRoutes(app, { wrap }) {
  // Quality gates — the organisation's bar for a change, independent of any model's opinion.
  const gatesNow = (own = ownQualityGates()) => ({ ...own, company: companyRules().gates, bar: scoreBar(getKpi().rollback_threshold ?? 60).min }); // `bar`: the score a run must reach, whoever asks for it
  app.get('/api/governance/gates', wrap((_req, res) => res.json(gatesNow())));
  app.post('/api/governance/gates', wrap((req, res) => {
    const gates = setQualityGates(req.body || {});
    audit('governance.gates_changed', { actor: actorOf(req), target: ACTIVE_PROJECT_ID, detail: gates });
    res.json(gatesNow(gates)); // the same answer as above, or the page thinks that what it shows is still to be saved
  }));

  // Protected paths — globs the fleet may never touch autonomously. `saved` tells which of the two it is: the
  // list of the operator, which refuses a change, or the built-in one, which makes it wait for a person.
  app.get('/api/governance/protected', wrap((_req, res) => res.json({ paths: getProtectedPaths(), saved: protectedPathsSaved(), company: companyRules().protectedPaths })));
  app.post('/api/governance/protected', wrap((req, res) => {
    const { paths } = req.body || {};
    if (paths !== null && !Array.isArray(paths)) return res.status(400).json({ error: 'paths must be a list, or null to go back to the built-in one' });
    const now = { paths: setProtectedPaths(paths), saved: protectedPathsSaved() };
    audit('governance.protected_paths_changed', { actor: actorOf(req), target: ACTIVE_PROJECT_ID, detail: now });
    res.json({ ...now, company: companyRules().protectedPaths });
  }));
  app.post('/api/governance/protected/check', wrap((req, res) => {
    res.json({ violations: protectedViolations(Array.isArray(req.body?.files) ? req.body.files : []), saved: protectedPathsSaved() });
  }));

  // Repo-wide secret scan — credentials committed BEFORE ISL arrived, not just in the current diff.
  app.get('/api/governance/secrets', wrap((_req, res) => res.json(lastScan('secrets') || { total: null, hint: 'not scanned yet' })));
  app.post('/api/governance/secrets/scan', wrap((_req, res) => res.json(keepScan('secrets', scanRepoSecrets()))));

  // Licence inventory — every dependency licence, flagged by policy for legal review.
  app.get('/api/governance/licences', wrap((_req, res) => res.json(lastScan('licences') || { flaggedCount: null, hint: 'not scanned yet' })));
  app.post('/api/governance/licences/scan', wrap((_req, res) => res.json(keepScan('licences', licenceInventory()))));

  // Code that is the same as in a library: what was there before ISL looked at each change.
  app.get('/api/governance/copied', wrap((_req, res) => res.json(lastScan('copied') || { total: null, hint: 'not scanned yet' })));
  app.post('/api/governance/copied/scan', wrap(async (_req, res) => { const project = ACTIVE_PROJECT_ID; res.json(keepScan('copied', await copiedInProject(), project)); }));

  // Webhooks — let ISL notify the existing ops stack instead of demanding a watched dashboard.
  app.get('/api/governance/webhooks', wrap((req, res) => {
    const mail = mailServer();
    res.json({
      hooks: webhooksFor({ writer: can(ACTIVE_PROJECT_ID, req.user, 'connections.write') }), events: WEBHOOK_EVENTS, kinds: Object.keys(KINDS),
      insideHosts: insideHosts(), digest: digestSending(), mailReady: !!mail.host, mail: hasRight(req.user, 'platform.settings') ? mail : null,
    });
  }));
  app.post('/api/governance/webhooks', wrap(async (req, res) => {
    const added = await addWebhook(req.body || {});
    audit('governance.webhook_added', { actor: actorOf(req), target: String(added.id), detail: { kind: req.body?.kind || 'webhook', name: req.body?.name || null } });
    res.json(added);
  }));
  // The server the emails are sent through. It belongs to who runs ISL, like the hosts inside the network.
  app.put('/api/governance/webhooks/mail', requireRight('platform.settings'), wrap((req, res) => res.json(setMailServer(req.body || {}, actorOf(req)))));
  app.put('/api/governance/webhooks/digest', wrap((req, res) => {
    const next = setDigestSending(req.body || {});
    audit('governance.digest_changed', { actor: actorOf(req), detail: { every: next.every, hour: next.hour, weekday: next.weekday } });
    res.json(next);
  }));
  // The computers of this network that may be called. It opens the network of whoever runs ISL, so it is for an administrator.
  app.put('/api/governance/webhooks/inside', requireRight('platform.settings'), wrap((req, res) => {
    const hosts = setInsideHosts(req.body?.hosts);
    audit('governance.inside_hosts_changed', { actor: actorOf(req), detail: { hosts } });
    res.json({ insideHosts: hosts });
  }));
  app.put('/api/governance/webhooks/:id', wrap(async (req, res) => {
    const { id, enabled } = await changeWebhook(req.params.id, req.body || {});
    audit('governance.webhook_changed', { actor: actorOf(req), target: String(id), detail: { changed: Object.keys(req.body || {}), enabled } });
    res.json({ id, enabled });
  }));
  app.delete('/api/governance/webhooks/:id', wrap((req, res) => {
    const answer = gone(req, removeWebhook(req.params.id));
    if (answer.deleted) audit('governance.webhook_removed', { actor: actorOf(req), target: String(req.params.id) });
    res.json(answer);
  }));
  app.post('/api/governance/webhooks/:id/test', wrap(async (req, res) => res.json(await tryWebhook(req.params.id))));
  app.get('/api/governance/webhooks/:id/deliveries', wrap((req, res) => res.json({ list: deliveriesOf(req.params.id) })));
  app.post('/api/governance/deliveries/:id/again', wrap(async (req, res) => res.json(await sendAgain(req.params.id))));

  // What the agents read that was written to give them orders, or hidden from who reads.
  app.get('/api/governance/injections', wrap((_req, res) => res.json({ list: listInjections() })));
  app.delete('/api/governance/injections/:id', wrap((req, res) => { dismissInjection(req.params.id); res.json({ list: listInjections() }); }));

  /* ------------------------------ egress firewall ------------------------------ */

  // The data boundary: which models ISL may talk to, and the immutable record of what it sent.
  // It is one for all the projects, so a role in one of them is not enough to change it. The names of the customers are
  // for whoever may write them: the others see how many there are.
  const ofTheCompany = (req) => !req.key && hasRight(req.user, 'company.rules');
  const policyFor = (req, policy) => ({ ...policy, alsoHide: ofTheCompany(req) ? policy.alsoHide : [], hiddenNames: policy.alsoHide.length });
  app.get('/api/governance/egress', wrap((req, res) => {
    const policy = egressPolicy();
    const active = remoteByDefault();
    const current = classifyHost(active ? llm.baseUrl : ollama.host);
    res.json({
      policy: policyFor(req, policy),
      mayChange: ofTheCompany(req),
      modes: EGRESS_MODES,
      // What the CURRENT configuration would do — an operator should not have to simulate a call
      // to discover that their provider is about to be refused.
      current: {
        provider: active ? 'openai-compatible' : 'ollama',
        host: current.host,
        destination: current.destination,
        wouldBeAllowed:
          current.destination === 'local' ||
          policy.mode === 'any' ||
          (policy.mode === 'approved-vendors' && policy.approvedHosts.includes(current.host)),
      },
      summary: egressSummary(),
      chain: verifyEgressChain(),
    });
  }));

  app.post('/api/governance/egress', requireRight('company.rules'), wrap((req, res) => {
    const actor = req.user?.email || req.user?.id || 'system';
    res.json(policyFor(req, setEgressPolicy(req.body || {}, actor)));
  }));

  app.get('/api/governance/egress/ledger', wrap((req, res) => {
    const { rows, total, next } = egressPage(pageAsked(req.query));
    res.json({ entries: rows, total, next, ...stateOf(req, verifyEgressChain), checkpoints: listEgressCheckpoints(10) });
  }));

  // Retention: seal the chain up to a point and archive it. The alternative — a ledger that can
  // never be truncated — is not operable, and deleting rows outright would break verification
  // permanently. Sealing keeps continuity provable across the gap.
  app.post('/api/governance/egress/seal', wrap((req, res) => {
    res.json(sealToFile('egress_ledger', sealEgressSegment, { upToId: sealUpTo(req.body), actor: actorOf(req), note: req.body?.note || null }));
  }));

  // Redaction preview — paste a prompt, see exactly what would leave. The only honest way for an
  // operator to trust a redactor is to watch it work on their own text.
  app.post('/api/governance/egress/preview', wrap((req, res) => {
    const { text = '' } = req.body || {};
    const r = redactText(String(text).slice(0, 100_000));
    const { maskPeople, alsoHide } = egressPolicy();
    // Who may not read the names of the customers could find them here, one try at a time.
    const hidden = masker(ofTheCompany(req) ? alsoHide : []);
    res.json({ redacted: maskPeople ? hidden.mask(r.text) : r.text, redactions: r.count, masked: hidden.count });
  }));

  /* ------------------------- audit trail & evidence packs ------------------------ */

  // The platform audit trail, with the state of its hash chain. Rows written before chaining was
  // introduced are reported separately rather than counted as verified.
  app.get('/api/governance/audit', wrap((req, res) => {
    const { rows, total, next } = auditPage(pageAsked(req.query));
    res.json({ entries: rows, total, next, ...stateOf(req, verifyAuditChain) });
  }));

  app.post('/api/governance/audit/seal', wrap((req, res) => {
    res.json(sealToFile('audit', sealAuditSegment, { upToId: sealUpTo(req.body), actor: actorOf(req), note: req.body?.note || null }));
  }));

  // Which landed changes can be evidenced.
  app.get('/api/governance/evidence', wrap((_req, res) => res.json({ changes: evidenceable({ limit: 50 }) })));

  /**
   * One change's evidence pack. `?format=html` returns the self-contained document an auditor can
   * read without ISL; the default JSON is what a recipient re-hashes to verify.
   *
   * Generating a pack is itself audited: producing compliance evidence is an act a reviewer may
   * legitimately want to see recorded.
   */
  app.get('/api/governance/evidence/:id', wrap((req, res) => {
    const pack = buildEvidencePack(req.params.id);
    if (!pack) return res.status(404).json({ error: 'no such iteration' });
    audit('evidence.generated', {
      actor: req.user?.email || req.user?.id || 'system',
      target: String(pack.subject.iterationId),
      detail: { digest: pack.digest, commit: pack.subject.commitSha },
    });
    if (req.query?.format === 'html') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.setHeader('content-disposition', `attachment; filename="evidence-iteration-${pack.subject.iterationId}.html"`);
      return res.send(renderEvidenceHtml(pack));
    }
    res.json(pack);
  }));

  // Verify a pack someone was handed — recomputes its digest from its own contents.
  app.post('/api/governance/evidence/verify', wrap((req, res) => res.json(verifyEvidencePack(req.body?.pack || req.body))));

  /* ------------------------------ self-evaluation harness ---------------------------- */

  app.get('/api/governance/eval', wrap((_req, res) => {
    const set = getGoldenSet();
    res.json({
      set: set ? { version: set.version, frozenAt: set.frozenAt, counts: set.counts } : null,
      baseline: set ? scoreConfig(getChangeBudget()) : null,
    });
  }));

  // Freeze a new golden set from current history. Explicit rather than automatic: a set that moved
  // under you would make two scorecards incomparable, which defeats the purpose.
  app.post('/api/governance/eval/freeze', wrap((req, res) => {
    if (!can(ACTIVE_PROJECT_ID, req.user, 'governance.write')) {
      return res.status(403).json({ error: 'your role in this project cannot freeze an evaluation set' });
    }
    res.json(buildGoldenSet({ limit: listLimit(req.body?.limit, 200) }));
  }));

  /**
   * Score a candidate configuration against the current one. The headline is whether it LOOSENS any
   * verdict — the direction in which a config change can hurt, and the only one that needs no
   * ground-truth labels to detect.
   */
  app.post('/api/governance/eval/compare', wrap((req, res) => {
    const baseline = req.body?.baseline || getChangeBudget();
    const candidate = req.body?.candidate || {};
    res.json(compareConfigs(baseline, candidate));
  }));

  /* ---------------------------- cost & capacity governance --------------------------- */

  // A limit in money is only as good as the prices: once the company set one, so are they the company's.
  const mayChangeRates = (req) => can(ACTIVE_PROJECT_ID, req.user, 'budget.write') && (ofTheCompany(req) || !allLimits().some((l) => l.cost != null));

  // What ISL has consumed this period, whether a budget threshold is breached, and the forecast.
  app.get('/api/governance/cost', wrap((req, res) => {
    const state = budgetState();
    // The limits count from the start of the day or of the month; the charts can look further back.
    const during = periodAsked(req.query) ?? { since: state.since, until: upToNow() };
    // The two numbers a sponsor asks for. Tokens, changes and health all count from the start of the period.
    const landed = safeCount(() => landedSince(state.since));
    const health = safeCount(() => healthMoveSince(state.since));
    res.json({
      state,
      used: usageDuring(during),
      before: usageDuring(periodBefore(during)),
      // The limits the company set for whoever asks, with their groups, and for this project.
      limits: { yours: limitsOf(req.user?.id).map((l) => withUse(l, costOf)), project: limitsIn(ACTIVE_PROJECT_ID).map((l) => withUse(l, costOf)) },
      rates: getRates(),
      mayChangeRates: mayChangeRates(req),
      breakdown: {
        byPurpose: usageBreakdown({ groupBy: 'purpose', ...during }),
        byModel: usageBreakdown({ groupBy: 'model', ...during }),
      },
      efficiency: efficiency({ landedChanges: landed, healthDelta: health }),
    });
  }));

  app.post('/api/governance/cost/budget', wrap((req, res) => {
    const actor = req.user?.email || req.user?.id || 'system';
    if (!can(ACTIVE_PROJECT_ID, req.user, 'budget.write')) {
      return res.status(403).json({ error: 'your role in this project cannot change the budget' });
    }
    try { res.json(setBudget(req.body || {}, actor)); }
    catch (err) { res.status(400).json({ error: err.message }); }
  }));

  app.post('/api/governance/cost/rates', wrap((req, res) => {
    const actor = req.user?.email || req.user?.id || 'system';
    if (!can(ACTIVE_PROJECT_ID, req.user, 'budget.write')) {
      return res.status(403).json({ error: 'your role in this project cannot change rates' });
    }
    if (!mayChangeRates(req)) return res.status(403).json({ error: 'The company set limits in money, and the prices decide when they are reached: only who sets the company rules can change them.' });
    res.json(setRates(req.body || {}, actor));
  }));

  /* --------------------------------- policy-as-code --------------------------------- */

  app.get('/api/governance/policy', wrap((_req, res) => {
    // The names a rule can use, so that nobody has to remember how ISL spells them.
    const known = { agents: loopAgents(), area: projectAreas().slice(0, 40) };
    res.json({ policy: getPolicy(), company: companyRules().rules, outcomes: OUTCOMES, conditions: CONDITIONS, known });
  }));

  app.post('/api/governance/policy', wrap((req, res) => {
    const actor = req.user?.email || req.user?.id || 'system';
    if (!can(ACTIVE_PROJECT_ID, req.user, 'governance.write')) {
      return res.status(403).json({ error: 'your role in this project cannot change policy' });
    }
    const errors = validatePolicy(req.body || {});
    if (errors.length) return res.status(400).json({ error: 'invalid policy', errors });
    res.json(setPolicy(req.body, actor));
  }));

  /**
   * Simulate a DRAFT against real past changes. A policy whose effect is unknown is not a control,
   * so this answers "how many of the recent changes would this have held?" before it holds any.
   */
  app.post('/api/governance/policy/simulate', wrap((req, res) => {
    const draft = req.body?.policy || req.body;
    // Replay against the real queue: each past item carries the facts the evaluator needs.
    const queue = listReviewQueue({ limit: listLimit(req.body?.limit, 200) });
    const past = queue.map((i) => ({
      id: i.id,
      title: i.title,
      status: i.status,
      decision: i.decision,
      risk: i.risk,
      sensitive: i.sensitive,
      area: i.area,
      agent: i.agent,
      agentTrust: i.trustLevel,
      filesChanged: i.filesChanged,
      additions: i.additions,
      files: i.files || [],
    }));
    // The changes from before the queue kept the file names: a path rule cannot match those, and the answer
    // says how many they are instead of reporting "no matches".
    const withoutFiles = queue.filter((i) => !i.files).length;
    res.json({ ...simulate(draft, past), withoutFiles, pathRulesSimulatable: withoutFiles < queue.length });
  }));

  /* -------------------------- roles & separation of duties -------------------------- */

  // Who holds which role in the open project, what each role allows, and what you may do here.
  app.get('/api/governance/roles', wrap((req, res) => {
    const { role, roleName, capabilities } = accessOf(ACTIVE_PROJECT_ID, req.user);
    const roles = listRoles();
    res.json({
      projectId: ACTIVE_PROJECT_ID,
      closed: projectIsClosed(ACTIVE_PROJECT_ID),
      roles: roles.map((r) => r.id),
      names: Object.fromEntries(roles.map((r) => [r.id, r.name])),
      capabilities: Object.fromEntries(roles.map((r) => [r.id, r.capabilities])),
      groups: CAPABILITY_GROUPS,
      grants: listProjectRoles(ACTIVE_PROJECT_ID),
      groupRoles: listGroupRoles(ACTIVE_PROJECT_ID),
      you: { role, roleName, capabilities, canDecide: capabilities.includes('review.decide') },
      // Who can be given one here. The accounts are managed elsewhere: this is only their names.
      people: capabilities.includes('roles.write') ? listUsers().filter((u) => u.role !== 'admin' && u.status !== 'disabled').map(({ id, name, email, role: kind }) => ({ id, name, email, kind })) : [],
    });
  }));

  // Giving roles is itself something that is given: see `giveRole` for what nobody may hand out.
  app.post('/api/governance/roles', wrap((req, res) => {
    const { userId, role, until } = req.body || {};
    if (!userId || !role) return res.status(400).json({ error: 'userId and role are required' });
    return res.json(giveRole(ACTIVE_PROJECT_ID, req.user, getUser(userId), role, { until }));
  }));

  app.delete('/api/governance/roles/:userId', wrap((req, res) => res.json(takeRole(ACTIVE_PROJECT_ID, req.user, getUser(req.params.userId)))));
}

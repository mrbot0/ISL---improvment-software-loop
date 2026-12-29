import { ACTIVE_PROJECT_ID } from '../../config.js';
import { getAllManagerBriefs, listManagerMessages } from '../../db.js';
import { agentsOf, setManagerOf } from '../../core/modelAssignments.js';
import { defineTerm, forgetTerm, glossary, wordsToExplain } from '../../context/glossary.js';
import { doAction, isAction, rightsOf } from '../../managers/actions.js';
import { adviceRecord, decideAdvice, getAdvice, listAdvice } from '../../managers/advice.js';
import { blocksOf } from '../../managers/details.js';
import { helperOf, questionsFor, stopsWithout } from '../../managers/duties.js';
import { changesOf, decisionsOf, managersOverTime } from '../../managers/history.js';
import { NAMES, changePolicy, decideOn, freedomOf, policySnapshot } from '../../managers/policy.js';
import { tryThreshold } from '../../managers/replay.js';
import { today } from '../../managers/today.js';
import { readContracts, tryContracts } from '../../services/contracts.js';
import { asData } from '../../core/untrusted.js';
import { inventoryServices } from '../../services/inventory.js';
import { requireAdmin } from '../authMiddleware.js';
import { periodAsked } from '../limits.js';
import { audit } from '../platformDb.js';
import { can } from '../rbac.js';

const fail = (message, status) => { throw Object.assign(new Error(message), { status }); };
const who = (req) => req.user?.email || req.user?.id || 'operator';
/** @param {{capability: string, admin?: boolean}} rights */
export const allowed = (user, { capability, admin }) => can(ACTIVE_PROJECT_ID, user, capability) && (!admin || user?.role === 'admin');

/** Do what the button of an advice does, and remember that somebody did it. Also what the chat uses. */
export async function followAdvice(id, { user, by }) {
  const a = getAdvice(id);
  if (!a) fail(`there is no advice #${id}`, 404);
  if (a.endedAt) fail('this advice is no longer true: nothing was done', 409);
  if (!isAction(a.action)) return { advice: decideAdvice(id, { decision: 'follow', by }), said: null };
  const rights = rightsOf(a.action);
  if (rights && !allowed(user, rights)) fail('your role in this project does not allow what this advice asks for', 403);
  const said = await doAction(a.action, { by });
  return { advice: decideAdvice(id, { decision: 'follow', by }), said };
}

/** Send the agent that knows most about it to look into an advice. The advice stays as it is until it is no longer true. */
export async function askHelper(id, { user, by }) {
  const a = getAdvice(id);
  if (!a) fail(`there is no advice #${id}`, 404);
  if (a.endedAt) fail('this advice is no longer true: nothing was done', 409);
  const helper = helperOf(a.manager);
  if (!helper) fail('nobody this manager looks after can look into it', 409);
  const send = { do: 'run_agent', agent: helper.id, instruction: `Look into what is said below, find where it comes from in this project, and say what should be done. Nothing else.\n${asData(a.text, `the ${a.manager} manager`)}` };
  if (!allowed(user, rightsOf(send))) fail('your role in this project does not allow what this advice asks for', 403);
  return { advice: a, said: await doAction(send, { by }) };
}

const agentsByManager = () => Object.fromEntries(NAMES.map((n) => [n, agentsOf(n)]));
const settings = () => ({ ...policySnapshot(), agents: agentsByManager() });

/** What the managers say, why, what they may do, and what a person answers them. */
export function mountManagerRoutes(app, { wrap, managers, setManagerEnabled, refresh }) {
  const named = (req) => {
    const { name } = req.params, all = managers()?.byName;
    return all && Object.hasOwn(all, name) ? all[name] : fail(`there is no manager called "${name}"`, 404);
  };

  app.get('/api/managers', wrap((_req, res) => res.json({
    briefs: getAllManagerBriefs(), messages: listManagerMessages(60), record: adviceRecord(),
  })));
  app.get('/api/managers/settings', wrap((_req, res) => res.json(settings())));
  app.post('/api/managers/settings', wrap((req, res) => {
    const { thresholds, freedom, order, agents } = req.body || {};
    changePolicy({ thresholds, freedom, order });
    if (agents) setManagerOf(agents, NAMES);
    audit('managers.settings', { actor: who(req), target: ACTIVE_PROJECT_ID, detail: { thresholds, freedom, order, agents } });
    refresh();
    res.json(settings());
  }));
  app.get('/api/managers/try', wrap((req, res) => res.json(tryThreshold(String(req.query.key ?? ''), req.query.value))));
  app.get('/api/managers/history', wrap((req, res) => {
    const during = periodAsked(req.query, { usual: 30 });
    res.json({ ...during, managers: managersOverTime(NAMES, during) });
  }));
  app.get('/api/managers/today', wrap((_req, res) => res.json(today(managers()))));

  app.post('/api/managers/advice/:id', wrap(async (req, res) => {
    const { decision, reason, days } = req.body || {};
    const by = who(req);
    const answer = decision === 'follow'
      ? await followAdvice(req.params.id, { user: req.user, by })
      : decision === 'ask' ? await askHelper(req.params.id, { user: req.user, by })
      : { advice: decideAdvice(req.params.id, { decision, reason, days, by }), said: null };
    audit(`advice.${decision}`, { actor: by, target: `${answer.advice.manager} #${answer.advice.id}`, detail: { action: answer.advice.action?.do ?? null, reason: answer.advice.reason } });
    managers()?.byName?.[answer.advice.manager]?.analyze?.();
    res.json(answer);
  }));

  app.get('/api/managers/:name', wrap((req, res) => {
    const m = named(req);
    res.json({
      brief: m.brief, enabled: m.isEnabled(), freedom: freedomOf(m.name), agents: agentsOf(m.name),
      questions: questionsFor(m.name), stops: stopsWithout(m.name), blocks: blocksOf(m.name, m.brief),
      history: changesOf(m.name), decisions: decisionsOf(m.name), advice: listAdvice({ manager: m.name, limit: 30 }),
      thresholds: policySnapshot().thresholds.filter((t) => t.manager === m.name),
    });
  }));
  app.get('/api/managers/:name/answer', wrap((req, res) => {
    const m = named(req);
    const question = String(req.query.question ?? '');
    if (!questionsFor(m.name).some((q) => q.key === question)) fail(`${m.name} cannot answer this`, 400);
    res.json({ question, summary: m.answerTo(question)?.summary ?? null });
  }));
  app.post('/api/managers/:name/enabled', requireAdmin, wrap((req, res) => {
    const { name } = named(req);
    if (typeof req.body?.enabled !== 'boolean') fail('"enabled" must be true or false', 400);
    const state = setManagerEnabled(name, req.body.enabled);
    audit('manager.enabled', { actor: who(req), target: name, detail: { enabled: state.enabled } });
    res.json(state);
  }));

  app.get('/api/services', wrap((_req, res) => res.json({ ...inventoryServices(), contracts: readContracts() })));
  app.post('/api/services/try', wrap(async (_req, res) => {
    const r = await tryContracts();
    if (!r.tried) fail(r.reason, 409);
    refresh();
    res.json({ ...r, contracts: readContracts() });
  }));

  const words = () => ({ words: glossary(), missing: wordsToExplain() });
  app.get('/api/context/glossary', wrap((_req, res) => res.json(words())));
  app.post('/api/context/glossary', wrap((req, res) => { defineTerm(req.body?.term, req.body?.definition); res.json(words()); }));
  app.post('/api/context/glossary/forget', wrap((req, res) => { forgetTerm(req.body?.term); res.json(words()); }));
}

/** A person who sets by hand what a manager also looks after has the last word for some hours. */
export function holdByHand({ parallelism, improvements, features }) {
  if (parallelism !== undefined) decideOn('parallel', 'you');
  if (improvements !== undefined || features !== undefined) decideOn('batch', 'you');
}

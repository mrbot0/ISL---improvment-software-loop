import crypto from 'node:crypto';
import { audit, getPlatformSetting, pdb, setPlatformSetting } from '../platform/platformDb.js';

/**
 * HOW MUCH ONE PERSON, ONE GROUP OR ONE PROJECT MAY USE.
 *
 * The budget in `costMeter.js` is one, for whatever ISL does. In a company somebody asks "who used it?" the first month
 * and "can it be shared out?" the second. A limit is a number of tokens or a sum of money, for a day or for a month:
 *
 *   - of a person: what they ask the assistant and the runs they start. Not the loop, which works for everybody;
 *   - of a group: all its people together;
 *   - of a project: everything done there, the loop included.
 *
 * Every limit that is about a call has to allow it. An administrator sets them, and they are not a rule of a project.
 */
const KEY = 'cost.limits';
const KINDS = ['person', 'group', 'project'];
const bad = (message) => Object.assign(new Error(message), { status: 400 });

export const allLimits = () => getPlatformSetting(KEY, null) || [];

const nameOf = {
  person: (id) => { const u = pdb.prepare('SELECT name, email FROM users WHERE id = ?').get(id); return u && (u.name?.trim() || u.email); },
  group: (id) => pdb.prepare('SELECT name FROM people_groups WHERE id = ?').get(id)?.name,
  project: (id) => pdb.prepare('SELECT name FROM projects WHERE id = ?').get(id)?.name,
};

export function periodStart(period, now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  if (period === 'month') d.setDate(1);
  return d.getTime();
}

const WHOSE = {
  person: 'person = ?',
  group: 'person IN (SELECT user_id FROM group_members WHERE group_id = ?)',
  project: 'project_id = ?',
};

/** What was used under a limit since its period began. `priceOf` gives the cost of one row, or null without a price. */
function usedUnder(limit, priceOf) {
  const rows = pdb.prepare(
    `SELECT model, COUNT(*) AS calls, SUM(prompt_tokens) AS prompt_tokens, SUM(eval_tokens) AS eval_tokens FROM model_usage
     WHERE ts >= ? AND ${WHOSE[limit.of]} GROUP BY model`,
  ).all(periodStart(limit.period), limit.who);
  const used = { tokens: 0, cost: 0, calls: 0, unpriced: 0 };
  for (const r of rows) {
    used.tokens += r.prompt_tokens + r.eval_tokens;
    used.calls += r.calls;
    const c = priceOf(r);
    if (c == null) used.unpriced += r.calls; else used.cost += c;
  }
  return used;
}
const cents = (n) => Math.round(n * 100) / 100;

const isOver = (limit, used) => (limit.tokens != null && used.tokens >= limit.tokens) || (limit.cost != null && used.cost >= limit.cost);
export function withUse(limit, priceOf) {
  const used = usedUnder(limit, priceOf);
  return { ...limit, name: nameOf[limit.of](limit.who) ?? null, used: { ...used, cost: cents(used.cost) }, reached: isOver(limit, used) };
}

/** The limits a person is under, by themselves or with their groups. */
export function limitsOf(person) {
  const all = allLimits();
  if (!person || !all.length) return [];
  const groups = new Set(pdb.prepare('SELECT group_id FROM group_members WHERE user_id = ?').all(person).map((r) => r.group_id));
  return all.filter((l) => (l.of === 'person' && l.who === person) || (l.of === 'group' && groups.has(l.who)));
}

/** The first of these limits that is used up, or null. @returns {{of:string, who:string, reason:string}|null} */
function firstReached(limits, priceOf) {
  for (const limit of limits) {
    if (!isOver(limit, usedUnder(limit, priceOf))) continue;
    const name = nameOf[limit.of](limit.who) ?? limit.who;
    return { of: limit.of, who: limit.who, reason: limit.period === 'month' ? `the limit of ${name} for this month is reached` : `the limit of ${name} for today is reached` };
  }
  return null;
}
export const reachedBy = (person, priceOf) => firstReached(limitsOf(person), priceOf);
export const limitsIn = (projectId) => allLimits().filter((l) => l.of === 'project' && l.who === projectId);
export const reachedIn = (projectId, priceOf) => firstReached(limitsIn(projectId), priceOf);

const amount = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!(n > 0) || !Number.isFinite(n)) throw bad('A limit must be a positive number, or empty.');
  return n;
};

/** The whole list at once: what is not in it is no longer a limit. */
export function setLimits(list, actor = 'system') {
  if (!Array.isArray(list)) throw bad('limits must be a list');
  if (list.length > 500) throw bad('At most 500 limits.');
  const seen = new Set();
  const next = list.map((l) => {
    if (!KINDS.includes(l?.of)) throw bad('A limit is for a person, a group or a project.');
    if (!['day', 'month'].includes(l.period)) throw bad('A limit counts for a day or for a month.');
    const who = String(l.who ?? '');
    if (!nameOf[l.of](who)) throw bad('Whoever this limit is for is no longer there.');
    const [tokens, cost] = [amount(l.tokens), amount(l.cost)];
    if (tokens == null && cost == null) throw bad('Write how many tokens, or how much money.');
    const same = `${l.of} ${who} ${l.period}`;
    if (seen.has(same)) throw bad(`There are two limits for ${nameOf[l.of](who)} for the same period.`);
    seen.add(same);
    return { id: String(l.id || crypto.randomUUID()), of: l.of, who, period: l.period, tokens, cost };
  });
  setPlatformSetting(KEY, next);
  audit('cost.limits_changed', { actor, detail: { limits: next.length } });
  return next;
}

/** Who used what in this period, for whoever sets the limits. */
export function usedByPerson(period, priceOf, most = 50) {
  const people = new Map();
  for (const r of pdb.prepare(
    `SELECT person, model, COUNT(*) AS calls, SUM(prompt_tokens) AS prompt_tokens, SUM(eval_tokens) AS eval_tokens FROM model_usage
     WHERE ts >= ? GROUP BY person, model`,
  ).all(periodStart(period))) {
    const e = people.get(r.person) || { person: r.person, name: r.person ? nameOf.person(r.person) ?? null : null, tokens: 0, cost: 0, calls: 0, unpriced: 0 };
    e.tokens += r.prompt_tokens + r.eval_tokens;
    e.calls += r.calls;
    const c = priceOf(r);
    if (c == null) e.unpriced += r.calls; else e.cost += c;
    people.set(r.person, e);
  }
  return [...people.values()].map((e) => ({ ...e, cost: cents(e.cost) })).sort((a, b) => b.tokens - a.tokens).slice(0, most);
}

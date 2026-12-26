import path from 'node:path';
import { computeMetrics, db, getAgent, whileUnchanged } from '../db.js';
import { inferArea, recordedArea } from '../core/decisionNetwork.js';
import { languageName, languageOf } from '../languages.js';
import { blastRadius } from '../iteration/blastRadius.js';
import { usageOverTime } from '../core/costMeter.js';
import { threshold } from './policy.js';

/**
 * WHAT THE MANAGERS COUNT.
 *
 * Every figure is over the last days, never over the whole history: work judged by what it was a year ago cannot be
 * seen getting better. Each function answers one question and reads the records; none of them decides anything.
 */
const DAY = 86_400_000;
const ago = (days) => Date.now() - days * DAY;
const pct = (n, of) => (of ? Math.round((n / of) * 100) : null);
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const parse = (s, otherwise) => { try { return JSON.parse(s) ?? otherwise; } catch { return otherwise; } };
const LANDED = new Set(['committed', 'promoted']);
const landed = (r) => LANDED.has(r.status) && !r.rolled_back;
const PASSED = new Set(['verified', 'approved', 'applied']);

/** The numbers of the days that count now. */
export const recentMetrics = () => computeMetrics({ days: threshold('judgeDays') });

/** The proposals of the last days, without their code. */
const failedCheck = (verification) => parse(verification, {}).checks?.find((c) => c && c.ok === false && !c.skipped)?.name ?? null;
const proposalsOf = (days) => whileUnchanged(`proposals:${days}`, () => db.prepare(
  `SELECT id, agent_id, status, severity, created_at, updated_at, CASE WHEN status = 'failed' THEN verification END AS verification,
          (SELECT json_group_array(json_extract(f.value, '$.path')) FROM json_each(proposals.files) f) AS paths
     FROM proposals WHERE updated_at >= ? ORDER BY updated_at`,
).all(ago(days)).map(({ verification, ...r }) => ({ ...r, check: failedCheck(verification), paths: parse(r.paths, []).filter(Boolean) })));

/* ------------------------------- quality ---------------------------------- */

/** Where the checks fail: by part of the project and by language, worst first. */
export function passRateBy(days = threshold('judgeDays')) {
  const areas = new Map();
  const languages = new Map();
  const count = (map, name, ok) => { const e = map.get(name) || { name, passed: 0, failed: 0 }; e[ok ? 'passed' : 'failed']++; map.set(name, e); };
  for (const p of proposalsOf(days)) {
    const ok = PASSED.has(p.status);
    if (!ok && p.status !== 'failed') continue;
    count(areas, inferArea(p.paths), ok);
    for (const key of new Set(p.paths.map((f) => languageOf(path.posix.basename(f))).filter(Boolean))) count(languages, languageName(key), ok);
  }
  const worst = (map) => [...map.values()].map((e) => ({ ...e, rate: pct(e.passed, e.passed + e.failed) })).sort((a, b) => a.rate - b.rate || b.failed - a.failed);
  return { areas: worst(areas), languages: worst(languages) };
}

/** Which check stops the proposals. Only the first one that failed: those after it often fail because of it. */
export function failingChecks(days = threshold('judgeDays'), agentId = null) {
  const by = new Map();
  let of = 0;
  for (const p of proposalsOf(days)) {
    if (p.status !== 'failed' || (agentId && p.agent_id !== agentId)) continue;
    if (!p.check) continue;
    of++;
    by.set(p.check, (by.get(p.check) || 0) + 1);
  }
  return [...by].map(([name, failed]) => ({ name, failed, share: pct(failed, of) })).sort((a, b) => b.failed - a.failed);
}

/** Day by day: how many proposals passed, and how the runs scored. A day without work has no point. */
export function qualityCurve(days = 60) {
  const by = new Map();
  const on = (ts) => { const t = Math.floor(ts / DAY) * DAY; if (!by.has(t)) by.set(t, { t, passed: 0, failed: 0, scores: [] }); return by.get(t); };
  for (const p of proposalsOf(days)) {
    if (PASSED.has(p.status)) on(p.updated_at).passed++;
    else if (p.status === 'failed') on(p.updated_at).failed++;
  }
  for (const r of db.prepare('SELECT started_at, total_score FROM iterations WHERE started_at >= ? AND total_score IS NOT NULL').all(ago(days))) on(r.started_at).scores.push(r.total_score);
  return [...by.values()].sort((a, b) => a.t - b.t).map((d) => ({
    t: d.t, passRate: pct(d.passed, d.passed + d.failed), score: d.scores.length ? Math.round(d.scores.reduce((a, b) => a + b, 0) / d.scores.length) : null,
  }));
}

/** What was changed in the way the agents work, so that a step in a curve can be told from chance. */
export function changesMade(days = 60, limit = 40) {
  const since = ago(days);
  const prompts = db.prepare("SELECT agent_id, by, created_at FROM agent_prompts WHERE version > 1 AND by <> 'isl' AND created_at >= ?").all(since)
    .map((r) => ({ t: r.created_at, what: 'instructions', agent: r.agent_id, by: r.by }));
  const models = db.prepare('SELECT agent, model, decided_by, ts FROM model_assignment_log WHERE ts >= ?').all(since)
    .map((r) => ({ t: r.ts, what: 'model', agent: r.agent, model: r.model, by: r.decided_by }));
  return [...prompts, ...models].sort((a, b) => b.t - a.t).slice(0, limit);
}

/* --------------------------------- pace ----------------------------------- */

/** When the backlog ends at this pace. It never does when more comes in than goes out, and that is the answer. */
export function backlogForecast(days = threshold('judgeDays')) {
  const since = ago(days);
  const one = (sql, ...args) => db.prepare(sql).get(...args).n;
  const open = one("SELECT COUNT(*) n FROM features WHERE status IN ('pending', 'in_progress')");
  const done = one("SELECT COUNT(*) n FROM features WHERE status = 'done' AND updated_at >= ?", since);
  const added = one('SELECT COUNT(*) n FROM features WHERE created_at >= ?', since);
  const first = db.prepare('SELECT MIN(created_at) t FROM features').get().t;
  const over = Math.max(1, Math.min(days, (Date.now() - (first ?? Date.now())) / DAY)); // a project of three days has no two weeks of pace
  const perDay = (n) => Math.round((n / over) * 10) / 10;
  const net = (done - added) / over;
  return { open, done, added, over: Math.round(over), donePerDay: perDay(done), addedPerDay: perDay(added), days: open === 0 ? 0 : net > 0 ? Math.ceil(open / net) : null, atThisPace: open && done ? Math.ceil(open / (done / over)) : null };
}

/** What a change that landed costs, week by week. All that was used counts, also by the runs that came to nothing. */
export function costPerChange(weeks = 8) {
  const step = 7 * DAY;
  const since = ago(weeks * 7);
  const usage = usageOverTime(since, step);
  const runs = db.prepare('SELECT status, rolled_back, started_at FROM iterations WHERE started_at >= ?').all(since).filter(landed);
  const steps = usage.steps.map((s) => {
    const n = runs.filter((r) => r.started_at >= s.t && r.started_at < s.t + step).length;
    return { t: s.t, landed: n, tokens: s.tokens, tokensEach: n ? Math.round(s.tokens / n) : null, costEach: n && s.priced ? Math.round((s.cost / n) * 100) / 100 : null };
  });
  const total = (key) => steps.reduce((a, s) => a + (s[key] || 0), 0);
  return { currency: usage.currency, steps, tokensEach: total('landed') ? Math.round(total('tokens') / total('landed')) : null, landed: total('landed') };
}

/* --------------------------------- risk ----------------------------------- */

/** How many files use what a proposal changes: the most used of them. */
export function reachOf(paths) {
  let most = { file: null, dependents: 0 };
  for (const f of paths.slice(0, 8)) {
    const { dependentCount } = blastRadius(f);
    if (dependentCount > most.dependents) most = { file: f, dependents: dependentCount };
  }
  return most;
}

/**
 * Where a change is most likely to do damage: the files on which work failed, weighed by how much depends on them and
 * by whether a test would notice. A file nobody has worked on yet is not here: nothing is known of it.
 */
export function fragileFiles(days = 90, limit = 12) {
  const rows = db.prepare(
    `SELECT t.files, t.area, t.status AS task, i.status, i.rolled_back FROM tasks t JOIN iterations i ON i.id = t.iteration_id
      WHERE i.started_at >= ? AND i.status NOT IN ('running', 'interrupted')`,
  ).all(ago(days));
  const by = new Map();
  for (const r of rows) {
    const failed = r.task === 'failed' || !landed(r);
    for (const file of new Set(parse(r.files, []))) {
      const e = by.get(file) || { file, area: recordedArea(r.area, r.files), tries: 0, failed: 0 };
      e.tries++;
      if (failed) e.failed++;
      by.set(file, e);
    }
  }
  return [...by.values()].filter((e) => e.failed).sort((a, b) => b.failed - a.failed).slice(0, 60).map((e) => {
    const { dependentCount, testCount, exists } = blastRadius(e.file);
    return { ...e, dependents: dependentCount, tests: testCount, exists, weight: (e.failed / e.tries) * Math.log2(2 + dependentCount) * (testCount ? 1 : 1.5) * Math.min(1, e.failed / 2) };
  }).filter((e) => e.exists).sort((a, b) => b.weight - a.weight).slice(0, limit);
}

/** The same, by part of the project. */
export function fragileAreas(files = fragileFiles(90, 60)) {
  const by = new Map();
  for (const f of files) {
    const e = by.get(f.area) || { area: f.area, files: 0, tries: 0, failed: 0, untested: 0 };
    e.files++; e.tries += f.tries; e.failed += f.failed; e.untested += f.tests ? 0 : 1;
    by.set(f.area, e);
  }
  return [...by.values()].sort((a, b) => b.failed / b.tries - a.failed / a.tries || b.failed - a.failed);
}

/* -------------------------------- the runs -------------------------------- */

/** How the runs went, by how many things each one tried to do. */
export function runsBySize(days = 90) {
  const rows = db.prepare(
    `SELECT i.status, i.rolled_back, i.started_at, i.finished_at, COUNT(t.id) AS size, SUM(t.status = 'done') AS done
       FROM iterations i JOIN tasks t ON t.iteration_id = i.id
      WHERE i.started_at >= ? AND i.finished_at IS NOT NULL AND i.status <> 'interrupted' GROUP BY i.id`,
  ).all(ago(days));
  const by = new Map();
  for (const r of rows) {
    const e = by.get(r.size) || { size: r.size, runs: 0, landed: 0, done: 0, ms: 0, times: [] };
    const ms = r.finished_at - r.started_at;
    e.runs++; e.ms += ms; e.times.push(ms);
    if (landed(r)) { e.landed++; e.done += r.done; }
    by.set(r.size, e);
  }
  return [...by.values()].sort((a, b) => a.size - b.size).map(({ times, ms, ...e }) => ({
    ...e, landRate: pct(e.landed, e.runs), minutes: Math.max(1, Math.round(median(times) / 60_000)), perHour: ms ? Math.round((e.done / (ms / 3_600_000)) * 100) / 100 : 0,
  }));
}

/** How long a run of this size usually takes, or null when none has been seen. */
export const usualMinutes = (size, sizes = runsBySize()) => sizes.find((s) => s.size === size && s.runs >= 2)?.minutes ?? null;

/**
 * The size that brings the most changes home in an hour. Only sizes tried enough times are compared, and a small
 * advantage is chance: it has to be a fifth better than the one in use.
 */
export function bestSize(current, sizes = runsBySize(), minRuns = 5) {
  const tried = sizes.filter((s) => s.runs >= minRuns);
  const now = tried.find((s) => s.size === current);
  const best = [...tried].sort((a, b) => b.perHour - a.perHour)[0];
  return now && best && best.size !== current && best.perHour > now.perHour * 1.2 ? { ...best, now } : null;
}

/* ------------------------------- the agents ------------------------------- */

/** What an agent does well and what it does not, from its own proposals: the words of a better objective. */
export function objectiveFor(agentId, days = 90) {
  const areas = new Map();
  for (const p of proposalsOf(days)) {
    if (p.agent_id !== agentId || !['applied', 'rejected', 'failed'].includes(p.status)) continue;
    const area = inferArea(p.paths);
    const e = areas.get(area) || { area, tries: 0, good: 0 };
    e.tries++;
    if (p.status === 'applied') e.good++;
    areas.set(area, e);
  }
  const all = [...areas.values()];
  const good = all.filter((a) => a.good >= 2 && a.good / a.tries >= 0.5).sort((a, b) => b.good - a.good).slice(0, 2).map((a) => a.area);
  const bad = all.filter((a) => a.tries >= 3 && a.good / a.tries <= 0.2 && !good.includes(a.area)).sort((a, b) => b.tries - a.tries).slice(0, 2).map((a) => a.area);
  const [check] = failingChecks(days, agentId);
  const lines = [
    good.length ? `Work mostly on ${good.join(' and ')}: that is where your changes land.` : '',
    bad.length ? `Leave ${bad.join(' and ')} alone: your changes there are almost never accepted.` : '',
    check && check.failed >= 2 ? `Before you propose anything, make sure that “${check.name}” passes: it is what most often stops your proposals.` : '',
  ].filter(Boolean);
  if (!lines.length) return null;
  // Said once: the lines of the last time go away with the ones of today.
  const objective = String(getAgent(agentId)?.objective || '').split(LEARNED)[0].trim();
  return { added: lines.join(' '), objective: `${objective}\n\n${LEARNED}\n${lines.join('\n')}` };
}
const LEARNED = 'Learned from your last proposals:';

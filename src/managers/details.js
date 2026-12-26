import { failingChecks, changesMade, costPerChange, backlogForecast, fragileAreas, fragileFiles, passRateBy, qualityCurve, runsBySize } from './measures.js';
import { bootTimes } from '../workbench/bootTimes.js';
import { listOutcomes } from '../reliability/outcomes.js';
import { readContracts } from '../services/contracts.js';
import { releaseState } from '../deploy/releases.js';
import { glossary, wordsToExplain } from '../context/glossary.js';
import { complianceByLanguage } from '../bestpractices/complianceDb.js';
import { goalProgress } from '../iteration/goal.js';
import { languageName } from '../languages.js';
import { historyOf } from './history.js';
import { threshold } from './policy.js';

/**
 * WHAT IS BEHIND WHAT A MANAGER SAYS.
 *
 * A card has a sentence and some figures. Whoever wants to know why opens it, and finds blocks of four kinds, so that
 * a page can draw them without knowing which manager they come from:
 *
 *   curve   { series: [{ key, label }], points: [{ t, … }], marks: [{ t, … }] }
 *   table   { columns: [label], rows: [[…]] }
 *   facts   { items: [{ label, value }] }
 */
const curve = (title, series, points, { unit = '', marks = [], hint = '' } = {}) => ({ kind: 'curve', title, series, points, unit, marks, hint });
const table = (title, columns, rows, hint = '') => ({ kind: 'table', title, columns, rows, hint });
const facts = (title, items, hint = '') => ({ kind: 'facts', title, items: items.filter((i) => i.value !== null && i.value !== undefined), hint });
const percent = (n) => (n == null ? null : `${n}%`);
const day = (t) => (t ? new Date(t).toISOString().slice(0, 10) : null);

/** A figure of a brief, along its history. */
const along = (name, key) => historyOf(name, { limit: 400 }).filter((h) => Number.isFinite(h.figures[key])).map((h) => ({ t: h.ts, value: h.figures[key] })).reverse();

const VERDICTS = { trial: 'on trial', helped: 'it helped', same: 'it changed nothing', worse: 'it made things worse', unknown: 'too little work to say', undone: 'put back' };
const STATES = { declared: 'it exists', missing: 'nobody answers there', unknown: 'cannot tell from the code' };
const RELEASES = { watching: 'being watched', clean: 'it went well', breached: 'it went wrong', unobserved: 'too little use to say' };

const BLOCKS = {
  Quality() {
    const { areas, languages } = passRateBy();
    const rows = (list) => list.map((a) => [a.name, a.passed, a.failed, percent(a.rate)]);
    return [
      curve('Day by day', [{ key: 'passRate', label: 'checks passed (%)' }, { key: 'score', label: 'average score' }], qualityCurve(), { marks: changesMade(), hint: 'A line marks the day in which the instructions or the model of an agent changed.' }),
      table('By part of the project', ['part', 'checks passed', 'checks failed', 'rate'], rows(areas)),
      table('By language', ['language', 'checks passed', 'checks failed', 'rate'], rows(languages)),
      table('Which check stops them', ['check', 'failed', 'share'], failingChecks().map((c) => [c.name, c.failed, percent(c.share)]), 'Only the first check that failed counts: those after it often fail because of it.'),
    ];
  },
  Throughput() {
    const f = backlogForecast();
    const c = costPerChange();
    return [
      facts('The backlog', [
        { label: 'entries left', value: f.open }, { label: 'done a day', value: f.donePerDay }, { label: 'new ones a day', value: f.addedPerDay },
        { label: 'days left', value: f.days ?? (f.open ? 'it never ends at this pace' : 0) }, { label: 'days left if nothing new came in', value: f.atThisPace },
      ], `At the pace of the last ${f.over} day(s).`),
      curve('Tokens for each change that landed', [{ key: 'tokensEach', label: 'tokens' }], c.steps.filter((s) => s.tokensEach), { hint: 'Week by week. The runs that came to nothing are paid too, so they count.' }),
      ...(c.steps.some((s) => s.costEach) ? [curve('What each change cost', [{ key: 'costEach', label: 'cost' }], c.steps.filter((s) => s.costEach), { unit: c.currency })] : []),
    ];
  },
  Risk() {
    const files = fragileFiles();
    return [
      table('Where the work fails most', ['file', 'failed', 'tried', 'used by', 'tests'], files.map((f) => [f.file, f.failed, f.tries, f.dependents, f.tests]), 'The last 90 days. A file used by many and without tests counts more.'),
      table('By part of the project', ['part', 'failed', 'tried', 'files without tests'], fragileAreas(files).map((a) => [a.area, a.failed, a.tries, a.untested])),
    ];
  },
  Insights: (brief) => [table('The agents, from the best', ['agent', 'proposals', 'changes applied', 'rate'], (brief.stats?.ranked || []).map((a) => [a.id, a.proposals, a.applied, percent(a.effectiveness)]), `The last ${threshold('judgeDays')} days. An agent is judged from ${threshold('minCases')} decided proposals.`)],
  Operations: () => [
    curve('Free disk', [{ key: 'value', label: 'GB' }], along('Operations', 'freeDiskGb'), { unit: 'GB' }),
    curve('Free memory', [{ key: 'value', label: '%' }], along('Operations', 'freeMemoryPct'), { unit: '%' }),
    curve('Failures in a row', [{ key: 'value', label: 'failures' }], along('Operations', 'errorStreak')),
  ],
  Implementation: () => [table('How the runs went, by how many things they tried', ['things', 'runs', 'changes applied', 'minutes', 'changes an hour'], runsBySize().map((s) => [s.size, s.runs, percent(s.landRate), s.minutes, s.perHour]), 'The last 90 days. A size is compared from 5 runs.')],
  Workbench: () => [curve('How long the app takes to start', [{ key: 'seconds', label: 'seconds' }], bootTimes().map((b) => ({ t: b.t, seconds: Math.round(b.ms / 100) / 10 })), { unit: 's' })],
  Reliability: () => [table('Did the corrections help?', ['correction', 'applied', 'before', 'after', 'verdict'], listOutcomes().map((o) => [o.what, day(o.appliedAt), percent(o.before), percent(o.after), VERDICTS[o.verdict]]), 'What did not help can be put back with the button of its advice.')],
  Services() {
    const { calls } = readContracts();
    return [table('What the services ask each other', ['who', 'asks', 'for', 'answer'], calls.slice(0, 60).map((c) => [c.from, c.to, `${c.method} ${c.path}`, c.tried ? (c.tried.ok ? 'it answers' : c.tried.error || `error ${c.tried.status}`) : STATES[c.state]]))];
  },
  Deployment() {
    const r = releaseState();
    return [
      facts('Now', [{ label: 'changes to release', value: r.waiting }, { label: 'releases a week', value: r.perWeek }, { label: 'last release', value: day(r.lastAt) }, { label: 'watched until', value: r.watched && new Date(r.watched.until).toISOString().slice(0, 16).replace('T', ' ') }]),
      table('The last releases', ['day', 'changes', 'how it went'], r.past.map((p) => [day(p.t), p.commits, RELEASES[p.how] ?? p.how])),
    ];
  },
  Compliance: () => [table('By language', ['language', 'rules broken'], complianceByLanguage().map((l) => [languageName(l.language), l.violations])), curve('Score', [{ key: 'value', label: 'points' }], along('Compliance', 'score'))],
  Context: () => [
    facts('What it knows', [{ label: 'words explained', value: glossary().length }]),
    table('Words nobody has explained', ['word', 'files'], wordsToExplain().map((w) => [w.word, w.files]), 'Names used all over the code of this project. Explain them on the Context page.'),
  ],
  Director() {
    const g = goalProgress();
    return g ? [facts('The objective', [{ label: 'it started from', value: g.start }, { label: 'now', value: g.now }, { label: 'to reach', value: g.target }, { label: 'done', value: percent(g.pct) }])] : [];
  },
};

/** Never fails: a block that cannot be read is left out, and the others are shown. */
export function blocksOf(name, brief = {}) {
  try { return (BLOCKS[name]?.(brief) || []).filter((b) => (b.points || b.rows || b.items).length); } catch { return []; }
}

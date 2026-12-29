import { PHASES, phaseLabel, phaseWhat } from './phases.js';
import { stage } from './flowEvents.js';
import { t as tr } from '../../i18n.js';

/**
 * A run as a sequence of moments, each with the state of things at that point.
 *
 * The events of a run are thrown away after a while. What the run itself remembers (its steps and its tasks, with
 * their times) is enough to tell the same story with less detail.
 */
export function eventsFrom(it) {
  const out = [{ type: 'iteration.started', iterationId: it.id, ts: it.startedAt, trigger: it.trigger }];
  for (const p of it.phases || []) {
    out.push({ type: 'iteration.phase', iterationId: it.id, phase: p.phase, status: 'running', ts: p.startedAt });
    if (p.finishedAt) out.push({ type: 'iteration.phase', iterationId: it.id, phase: p.phase, status: p.status, summary: p.summary, score: p.score, ts: p.finishedAt });
  }
  (it.tasks || []).forEach((t, i) => {
    const about = { iterationId: it.id, index: i + 1, total: it.tasks.length, title: t.title, agent: t.agent };
    if (t.startedAt && t.status !== 'pending') out.push({ type: 'impl.task_started', ...about, ts: t.startedAt });
    if (t.finishedAt) out.push({ type: 'impl.task_finished', ...about, ok: t.status === 'done', files: t.filesChanged?.length ?? 0, reason: t.error, ts: t.finishedAt });
  });
  if (it.finishedAt) out.push({ type: 'iteration.finished', iterationId: it.id, status: it.status, total: it.scores?.total, ts: it.finishedAt });
  return out.sort((a, b) => a.ts - b.ts);
}

const begins = (e) => e.type === 'iteration.phase' && e.status === 'running';
/** As in the list of what is happening, and the steps also when they begin, and when they end with nothing to say. */
function told(e) {
  if (begins(e)) return { icon: 'play', tint: 'info', text: tr('{step}: it begins', { step: phaseLabel(e.phase) }), sub: phaseWhat(e.phase) };
  return stage(e) ?? (e.type === 'iteration.phase' ? { icon: 'check', tint: 'slate', text: tr('{step}: done', { step: phaseLabel(e.phase) }) } : null);
}

/** @returns {{ e, s }[]} what happened, one thing at a time; `s` is how it is said */
export function momentsOf(it, events) {
  const kept = events?.some((e) => e.type === 'iteration.phase') ? events : eventsFrom(it);
  return kept.map((e) => ({ e, s: told(e) })).filter((m) => m.s);
}

/** How things stood when the moment `at` had just happened. */
export function sceneAt(it, moments, at) {
  const phases = new Map();
  const tasks = (it.tasks || []).map((t) => ({ title: t.title, agent: t.agent, status: 'pending', last: null }));
  const find = (e) => tasks[e.index - 1] ?? tasks.find((t) => t.title === (e.taskTitle ?? e.title));
  for (const { e } of moments.slice(0, at + 1)) {
    if (e.type === 'iteration.phase' && PHASES.includes(e.phase)) phases.set(e.phase, { phase: e.phase, status: e.status, score: begins(e) ? null : e.score, summary: e.summary });
    const task = e.type.startsWith('impl.') ? find(e) : null;
    if (!task) continue;
    if (e.type === 'impl.task_started') Object.assign(task, { status: 'running', last: null });
    if (e.type === 'impl.task_finished') task.status = e.ok ? 'done' : 'failed';
    if (e.type === 'impl.tool') Object.assign(task, { last: `${e.tool}${e.path ? ` ${e.path}` : ''}` });
  }
  return { phases: [...phases.values()], tasks };
}

import { db, getAllManagerBriefs } from '../db.js';
import { listRestartable, pickFeatures } from '../db_iteration.js';
import { controller } from '../core/controller.js';
import { goalAnswer } from '../iteration/goal.js';
import { collectInbox } from '../platform/inbox.js';
import { listAdvice } from './advice.js';
import { withHelper } from './duties.js';
import { NAMES, freedomOf } from './policy.js';

/** One page for the morning: what happened since yesterday, what is stuck, what comes next. */
const DAY = 86_400_000;
const LANDED = ['committed', 'promoted'];

export function today(managers = null, now = Date.now()) {
  const since = now - DAY;
  const runs = db.prepare('SELECT id, status, rolled_back, plan_title, files_changed, started_at, finished_at FROM iterations WHERE started_at >= ? ORDER BY id DESC').all(since);
  const landed = runs.filter((r) => LANDED.includes(r.status) && !r.rolled_back);
  const lost = runs.filter((r) => r.rolled_back || ['error', 'rejected', 'rolled_back'].includes(r.status));
  const count = (sql) => db.prepare(sql).get(since).n;
  const state = controller.state();
  const inbox = collectInbox();
  const next = managers?.byName?.Director?.isEnabled() ? managers.byName.Director.critical() : null;
  return {
    since,
    happened: {
      runs: runs.length, landed: landed.length, lost: lost.length,
      changes: landed.slice(0, 6).map((r) => ({ id: r.id, title: r.plan_title, files: r.files_changed, at: r.finished_at })),
      done: count("SELECT COUNT(*) n FROM features WHERE status = 'done' AND updated_at >= ?"),
      added: count('SELECT COUNT(*) n FROM features WHERE created_at >= ?'),
      proposals: count('SELECT COUNT(*) n FROM proposals WHERE created_at >= ?'),
      byManagers: getAllManagerBriefs().flatMap((b) => (b.decided || []).filter((d) => d.at >= since).map((d) => ({ by: b.name, what: d.what, at: d.at }))).sort((a, b) => b.at - a.at).slice(0, 6),
    },
    stuck: {
      urgent: inbox.counts.urgent, soon: inbox.counts.soon,
      items: inbox.items.filter((i) => i.level !== 'whenever' && i.kind !== 'manager').slice(0, 6),
      advice: listAdvice({ current: true }).filter((a) => a.status === 'open').sort((a, b) => a.since - b.since).slice(0, 6).map(withHelper),
      restartable: listRestartable(10).length,
    },
    next: {
      looping: state.looping, running: state.running, current: state.current,
      first: next && { headline: next.headline, why: next.why ?? null, owner: next.owner, kind: next.kind },
      queue: pickFeatures(3).map((f) => ({ id: f.id, title: f.title, area: f.area })),
      goal: (({ text, progress }) => ({ text, progress }))(goalAnswer()),
    },
    acting: NAMES.filter((n) => freedomOf(n) === 'acts'),
  };
}

/**
 * WHAT HAS ALREADY BEEN TRIED HERE, AND HOW IT WENT.
 *
 * Whoever writes the backlog used to look at the code alone: real files, real lines, real gaps, and nothing
 * of the past. So nothing stopped it from proposing for the fourth time a change that had been undone three
 * times. This module answers what an engineer would ask before opening a ticket:
 *
 *   where have we already hit a wall    files on which the attempts end undone
 *   which kind of work gets through     which sources of proposals reach a commit and which do not
 *   what has been put aside             deferred entries, not to be proposed again as new
 *
 * They are numbers from the database of the iterations, not impressions: a model told to "avoid fragile
 * files" ignores it, one told "4 attempts, 4 undone" has a fact to reason on.
 */
import { db } from '../db.js';

/** The rows of a query, or none: missing this context must not stop a run. */
function rows(sql, params = []) {
  try {
    return db.prepare(sql).all(...params);
  } catch {
    return [];
  }
}

/**
 * Files on which at least two attempts ended badly.
 *
 * Not a list of prohibitions: a fragile file may hold the most important defect of the product. It is
 * information on the COST: if a file refused four attempts, the fifth has to be different, or not made.
 */
export function fragileFiles({ limit = 12, scan = 800 } = {}) {
  // The files of a task are JSON text in `tasks.files`, not a table of their own, so they are counted here.
  const tasks = rows(
    `SELECT t.files AS files, i.status AS status
       FROM tasks t
       JOIN iterations i ON i.id = t.iteration_id
      WHERE t.files IS NOT NULL AND t.files != ''
      ORDER BY t.id DESC
      LIMIT ?`,
    [scan],
  );

  const per = new Map();
  for (const t of tasks) {
    let files = [];
    try {
      const p = JSON.parse(t.files);
      files = Array.isArray(p) ? p : [];
    } catch {
      // Some older rows hold a list separated by commas instead of JSON.
      files = String(t.files).split(',').map((s) => s.trim()).filter(Boolean);
    }
    const failed = t.status === 'rolled_back' || t.status === 'error';
    for (const f of files.slice(0, 20)) {
      const k = String(f).replace(/\\/g, '/');
      if (!k || k.length > 200) continue;
      const v = per.get(k) || { path: k, attempts: 0, failed: 0 };
      v.attempts++;
      if (failed) v.failed++;
      per.set(k, v);
    }
  }

  return [...per.values()]
    .filter((v) => v.attempts >= 2 && v.failed >= 2)
    .map((v) => ({ ...v, rate: Math.round((100 * v.failed) / v.attempts) }))
    .sort((a, b) => b.failed - a.failed || b.attempts - a.attempts)
    .slice(0, limit);
}

/** Which sources of proposals really get to the end, to move the backlog towards what works. */
export function kindOutcomes() {
  const r = rows(
    `SELECT COALESCE(NULLIF(f.source,''),'unknown') AS kind,
            COUNT(*) AS total,
            SUM(CASE WHEN f.status = 'done' THEN 1 ELSE 0 END) AS landed
       FROM features f
      GROUP BY kind
     HAVING total >= 3
      ORDER BY total DESC`,
  );
  return r.map((x) => ({ ...x, landedPct: x.total ? Math.round((100 * x.landed) / x.total) : 0 }));
}

/** Entries put aside: proposing them again as new is the quickest way to waste an iteration. */
export function deferredTitles({ limit = 25 } = {}) {
  return rows(
    "SELECT title, COALESCE(failures,0) AS failures FROM features WHERE status = 'deferred' ORDER BY id DESC LIMIT ?",
    [limit],
  );
}

/** The block ready for the prompt. Empty without a history: a new project is not told made-up statistics. */
export function evidenceFromHistory() {
  const fragile = fragileFiles();
  const kinds = kindOutcomes();
  const deferred = deferredTitles();
  if (!fragile.length && !kinds.length && !deferred.length) return '';

  const parts = ['HISTORY OF THIS PROJECT — measured facts, not impressions.'];

  if (fragile.length) {
    parts.push(
      '',
      'FILES THAT HAVE ALREADY REFUSED ATTEMPTS:',
      ...fragile.map((f) => `  ${f.path}: ${f.attempts} attempts, ${f.failed} undone (${f.rate}%)`),
      'They are not forbidden. But proposing on them the same change that was undone is the surest way',
      'to waste an iteration: either change the approach, or choose other work.',
    );
  }

  if (kinds.length) {
    parts.push(
      '',
      'WHICH KIND OF WORK GETS TO THE END, by where the idea came from:',
      ...kinds.map((k) => `  ${k.kind}: ${k.landed} of ${k.total} completed (${k.landedPct}%)`),
      'Move the weight towards what gets through. A backlog of proposals that are undone does not',
      'improve the product, it only uses up computing time.',
    );
  }

  if (deferred.length) {
    parts.push(
      '',
      'ALREADY PUT ASIDE — do not propose them again in other words:',
      ...deferred.slice(0, 15).map((d) => `  ${d.title}${d.failures ? ` (${d.failures === 1 ? '1 failure' : `${d.failures} failures`})` : ''}`),
    );
  }

  return parts.join('\n');
}

import { db } from '../db.js';
import { pdb } from './platformDb.js';

/**
 * One word looked for in everything ISL has written down: runs of any age, proposals, entries of the backlog,
 * notifications, the log and the record of who did what. The code and the lessons have an index of their own
 * (`context/knowledgeIndex.js`), which looks for the meaning; this one looks for the exact words, because a name,
 * a number or a piece of an error message is what people remember of a thing they have already seen.
 */
const EACH = 6;
const has = (...columns) => `instr(lower(${columns.map((c) => `COALESCE(${c}, '')`).join(" || ' ' || ")}), ?) > 0`;

/** @param {{ log?: boolean }} may  the lines of the log can quote code, so not everybody reads them */
export function searchRecords(text, { log = false } = {}) {
  const q = String(text || '').trim().toLowerCase().slice(0, 200);
  if (q.length < 2) return [];
  const number = /^#?(\d{1,12})$/.exec(q)?.[1];
  const byNumber = number ? Number(number) : -1;
  const find = (from, sql, ...more) => from.prepare(sql).all(byNumber, q, ...more, EACH);

  return [
    ...find(db, `SELECT id, plan_title AS title, status, started_at AS at FROM iterations WHERE id = ? OR ${has('plan_title')} ORDER BY id DESC LIMIT ?`)
      .map((r) => ({ kind: 'run', ...r })),
    ...find(db, `SELECT id, title, status, created_at AS at FROM proposals WHERE id = ? OR ${has('title')} ORDER BY id DESC LIMIT ?`)
      .map((r) => ({ kind: 'proposal', ...r })),
    ...find(db, `SELECT id, title, status, updated_at AS at FROM features WHERE id = ? OR ${has('title', 'description')} ORDER BY id DESC LIMIT ?`)
      .map((r) => ({ kind: 'backlog', ...r })),
    ...find(db, `SELECT id, title, kind AS about, link, ts AS at FROM notifications WHERE for_user IS NULL AND (id = ? OR ${has('title', 'body')}) ORDER BY id DESC LIMIT ?`)
      .map((r) => ({ kind: 'notification', ...r })),
    ...(log ? find(db, `SELECT id, message AS title, source, level, ts AS at FROM logs WHERE id = ? OR ${has('source', 'message')} ORDER BY id DESC LIMIT ?`)
      .map((r) => ({ kind: 'log', ...r, title: r.title.slice(0, 300) })) : []),
    ...find(pdb, `SELECT id, action AS title, actor, target, ts AS at FROM audit WHERE id = ? OR ${has('action', 'actor', 'target')} ORDER BY id DESC LIMIT ?`)
      .map((r) => ({ kind: 'record', ...r })),
  ];
}

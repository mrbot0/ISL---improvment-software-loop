import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '../config.js';
import { documentStats } from '../context/contextDb.js';
import { likeness, wordsOf } from '../core/similar.js';
import { db } from '../db.js';
import { listMemory } from '../memory/memoryDb.js';
import { takeOut } from '../platform/undo.js';
import { BaseManager } from './baseManager.js';
import { threshold } from './policy.js';
import { debounced, open, short } from './signals.js';

const DAY = 86_400_000;
const SAYS_NO = /\b(never|not|don't|do not|avoid|without|stop|must not|cannot|instead of)\b/i;
const NO = /\b(never|always|not|don't|do|avoid|without|stop|must|should|cannot|instead|of)\b/gi;
const NAMES_A_FILE = /[\w@.-]+(?:\/[\w@.-]+)+\.[A-Za-z]{1,5}\b/g;
const theirs = (m) => m.pinned || m.source === 'operator'; // a person wrote it, or chose to keep it

/**
 * What ISL has learned, seen as a whole: the same lesson twice, two that say the opposite, one about a file that is gone,
 * one nobody has needed for months. Each lesson was right when it was written; together they can still confuse who reads.
 */
export function lookAtMemory(all = listMemory({ limit: 400 }), { forgottenDays = 120, exists = (rel) => fs.existsSync(path.join(REPO_ROOT, rel)), now = Date.now() } = {}) {
  const read = all.filter((m) => !String(m.source || '').startsWith('alarm:')).map((m) => {
    const whole = `${m.title} ${m.content}`;
    return { ...m, words: wordsOf(whole), about: wordsOf(whole.replace(NO, ' ')), no: SAYS_NO.test(m.title), files: [...new Set(whole.match(NAMES_A_FILE) || [])] };
  });
  const doubled = [];
  const opposite = [];
  const taken = new Set();
  for (let i = 0; i < read.length; i++) {
    for (let j = i + 1; j < read.length; j++) {
      const [a, b] = [read[i], read[j]];
      if (a.files.length && b.files.length && !a.files.some((f) => b.files.includes(f))) continue; // the same words about two places
      const same = likeness(a.about, b.about);
      if (same < 0.6) continue;
      if (a.no !== b.no) { opposite.push([a, b]); continue; }
      if (same < 0.75 || taken.has(b.id) || taken.has(a.id)) continue;
      // Two of the same readers, or one for all and one for somebody: who reads both reads it twice.
      if (a.scope !== b.scope && a.scope !== 'global' && b.scope !== 'global') continue;
      const [keep, drop] = [a, b].sort((x, y) => theirs(y) - theirs(x) || (y.scope === 'global') - (x.scope === 'global') || y.uses - x.uses || x.id - y.id);
      if (theirs(drop)) continue;
      doubled.push([keep, drop]);
      taken.add(drop.id);
    }
  }
  const lost = read.filter((m) => m.files.length && m.files.every((f) => !exists(f)));
  const forgotten = read.filter((m) => !theirs(m) && m.uses <= 1 && now - m.updatedAt > forgottenDays * DAY);
  return { total: read.length, doubled, opposite, lost, forgotten };
}

/** Put the lessons said twice together: the one that stays counts for both. Only what the agents wrote is taken away. */
export function joinDoubled(found = lookAtMemory()) {
  const puts = found.doubled.map(([keep, drop]) => {
    db.prepare('UPDATE memory SET uses = uses + ? WHERE id = ?').run(drop.uses, keep.id);
    return takeOut(db, 'memory', 'id = ? AND pinned = 0', drop.id);
  });
  return { joined: puts.length, putBack: () => puts.forEach((p) => p.putBack()) };
}

export class KnowledgeManager extends BaseManager {
  constructor() {
    super('Knowledge', { icon: 'book', accent: 'violet', role: 'Lessons, rules & documents' });
    this.answers.what_is_doubled = () => {
      const { doubled, opposite } = this.look();
      return { doubled: doubled.length, opposite: opposite.length, summary: doubled.length || opposite.length ? `${doubled.length} lesson(s) said twice, ${opposite.length} pair(s) that may say the opposite` : 'no lesson is said twice, and none says the opposite of another' };
    };
    this.answers.what_is_out_of_date = () => {
      const { lost, forgotten } = this.look();
      const docs = documentStats();
      return { summary: `${lost.length} lesson(s) about files that are gone, ${forgotten.length} not needed for ${threshold('forgottenDays')} days, ${docs.stale ?? 0} document(s) to read again` };
    };
    const recompute = debounced(() => this.analyze(), 3000);
    this.on('iteration.finished', recompute);
    this.on('config.changed', (e) => { if (e?.what === 'memory') recompute(); });
    this.every(60 * 60_000, () => this.analyze());
  }

  look() { return lookAtMemory(undefined, { forgottenDays: threshold('forgottenDays') }); }

  analyze() {
    const { total, doubled, opposite, lost, forgotten } = this.look();
    const docs = documentStats();
    const stats = { lessons: total, saidTwice: doubled.length, mayDisagree: opposite.length, aboutLostFiles: lost.length, notNeeded: forgotten.length, staleDocs: docs.stale ?? 0 };
    const recommendations = [];
    if (opposite.length) {
      const [a, b] = opposite[0];
      recommendations.push({ topic: `opposite:${a.id}:${b.id}`, text: `Two lessons may say the opposite: “${short(a.title, 70)}” and “${short(b.title, 70)}”. Keep the right one.`, action: open('memory') });
    }
    if (doubled.length) recommendations.push({ topic: 'doubled', text: `${doubled.length} lesson(s) are said twice. Together they take the place of others in what the agents read.`, action: { do: 'join_lessons' } });
    if (lost.length) recommendations.push({ topic: `lost:${lost[0].id}`, text: `“${short(lost[0].title, 80)}” speaks of a file that is no longer there${lost.length > 1 ? `, and so do ${lost.length - 1} more` : ''}. Correct it or delete it.`, action: open('memory') });
    if (forgotten.length >= 10) recommendations.push({ topic: 'forgotten', text: `${forgotten.length} lessons have not been needed for ${threshold('forgottenDays')} days. Look at whether they are still true.`, action: open('memory') });
    const wrong = opposite.length + doubled.length + lost.length;
    this.setBrief({
      status: total ? 'watching' : 'idle', stats, recommendations,
      headline: !total ? 'Nothing has been learned yet.' : wrong ? `${total} lessons, ${wrong} of them to put in order.` : `${total} lessons, and none contradicts another.`,
    });
  }
}

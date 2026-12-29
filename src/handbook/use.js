import { db, getSetting, inOneWrite, registerSchema, setSetting, whichDb } from '../db.js';

/** What of the handbook the agents of this project read, and how much of it is put in front of them. */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS handbook_use (
    section TEXT NOT NULL,             -- page/section
    agent   TEXT NOT NULL,
    given   INTEGER NOT NULL DEFAULT 0, -- in front of it when it started
    opened  INTEGER NOT NULL DEFAULT 0, -- it asked for it
    last_at INTEGER NOT NULL,
    PRIMARY KEY (section, agent)
  );
  `);
});

/** How much of what a model can read at once goes to the handbook: the rest is for the code. */
export const AMOUNTS = Object.freeze({ none: 0, little: 0.03, usual: 0.07, much: 0.14 });
const KEY = 'handbook.inFront';
export const inFront = () => { const v = getSetting(KEY, null); return Object.hasOwn(AMOUNTS, v) ? v : 'usual'; };
export function setInFront(amount) {
  if (!Object.hasOwn(AMOUNTS, String(amount))) throw Object.assign(new Error('Say how much of the handbook the agents read before they start.'), { status: 400 });
  return setSetting(KEY, amount);
}

/** @param {'given'|'opened'} how  @param {string} [project] the database the work began in: it may be another one now */
export function noteUse(agent, sections, how, project = whichDb()) {
  if (!sections.length || whichDb() !== project) return;
  const add = db.prepare(`INSERT INTO handbook_use (section, agent, ${how}, last_at) VALUES (?, ?, 1, ?) ON CONFLICT (section, agent) DO UPDATE SET ${how} = ${how} + 1, last_at = excluded.last_at`);
  inOneWrite(() => { for (const s of sections) add.run(s, agent, Date.now()); });
}

/** page → how often its sections were read, by whom, and when the last time */
export function usedPages() {
  const out = new Map();
  for (const r of db.prepare('SELECT section, agent, given, opened, last_at FROM handbook_use').all()) {
    const page = r.section.split('/')[0];
    const u = out.get(page) ?? { given: 0, opened: 0, last: 0, agents: new Set() };
    u.given += r.given; u.opened += r.opened; u.last = Math.max(u.last, r.last_at); u.agents.add(r.agent);
    out.set(page, u);
  }
  return new Map([...out].map(([page, u]) => [page, { ...u, agents: [...u.agents] }]));
}

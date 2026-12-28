import { emit } from '../bus.js';
import { invalidateKnowledgeIndex } from '../context/knowledgeIndex.js';
import { inspect } from '../core/untrusted.js';
import { db, inOneWrite, whichDb } from '../db.js';
import { log } from '../logger.js';
import './outsidePages.js';
import { clean } from './trackerTalk.js';

/**
 * Keeps the copy of the company's pages up to date: reads those that changed, forgets those that are no longer there.
 *
 * What is written there comes from many people, and it goes to the agents as information, never as an order. A page that
 * speaks to an AI agent waits for a person, every time it changes. Passwords and keys are taken out before it is kept.
 */
export const MOST_PAGES = 500;
const MOST_TEXT = 60_000;
const GIVE_UP = 10; // pages in a row that cannot be read: it is the service that does not answer
const lg = log.for('company-pages');
const bad = (message, status = 400) => Object.assign(new Error(message), { status });

/**
 * @param {object} t  the connection, with its token
 * @param {{pages: Function}} service  `pages(t, most)` answers `{ items: {key, version, title, url}[], whole, text(item) }`; `whole`: there are no others
 * @returns {Promise<{read:number, note:string|null, stopped?:boolean}>}  `stopped`: the connection is no longer the one it was
 */
export async function followPages(t, service) {
  const home = whichDb();
  // Reading hundreds of pages takes minutes. Meanwhile another project can be opened, or this connection taken away or sent
  // somewhere else: what comes from the old place is not kept under the new one.
  const same = () => home === whichDb() && !!db.prepare('SELECT 1 FROM trackers WHERE id = ? AND site = ? AND place = ? AND person IS ?').get(t.id, t.site, t.place, t.user ?? null);
  const { items, whole, text } = await service.pages(t, MOST_PAGES);
  if (!same()) return { read: 0, note: null, stopped: true };
  const known = new Map(db.prepare('SELECT key, version FROM outside_pages WHERE tracker_id = ?').all(t.id).map((r) => [r.key, r.version]));
  let read = 0;
  let missed = 0;
  let inARow = 0;
  let wrong = null;
  const unreadable = [];
  for (const it of items) {
    if (known.get(it.key) === it.version) continue;
    try {
      const said = await text(it);
      if (!same()) return { read, note: null, stopped: true };
      if (said?.unreadable) { unreadable.push(said.unreadable); lg.warn(`${t.kind} ${t.place}: ${it.title} cannot be read: ${said.unreadable}`); }
      keep(t, it, said?.unreadable ? '' : said);
      read++;
      inARow = 0;
    } catch (err) {
      if (!same()) return { read, note: null, stopped: true };
      wrong = err;
      missed++;
      if (++inARow >= GIVE_UP) break;
    }
  }
  // Only with the whole list in hand can a page be said to be gone.
  const there = new Set(items.map((i) => i.key));
  const gone = whole ? [...known.keys()].filter((k) => !there.has(k)) : [];
  inOneWrite(() => { for (const key of gone) db.prepare('DELETE FROM outside_pages WHERE tracker_id = ? AND key = ?').run(t.id, key); });
  if (read || gone.length) {
    invalidateKnowledgeIndex();
    emit('context.pages', { read, gone: gone.length });
    lg.info(`${t.kind} ${t.place}: ${read} page(s) read, ${gone.length} forgotten`);
  }
  if (wrong) throw new Error(`${missed} page(s) could not be read: ${wrong.message}`);
  if (unreadable.length) return { read, note: `${unreadable.length} document(s) cannot be read: ${unreadable[0]}` };
  return { read, note: whole ? null : `there are more pages than ISL reads: it has the first ${MOST_PAGES}` };
}

function keep(t, it, said) {
  const title = clean(String(it.title || '').replace(/\s+/g, ' ').trim() || 'Untitled').slice(0, 200);
  const text = String(said || '').replaceAll('\0', '').trim();
  const odd = inspect(`${it.title}\n${text}`, `page "${title}" · ${t.place || t.kind}`).length > 0;
  const safe = clean(text); // before it is cut: half a key is not recognised
  const short = safe.length > MOST_TEXT ? `${safe.slice(0, MOST_TEXT)}\n\n[The rest was left out.]` : safe;
  db.prepare(`INSERT INTO outside_pages (tracker_id, key, version, title, url, text, state, read_at) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(tracker_id, key) DO UPDATE SET version = excluded.version, title = excluded.title, url = excluded.url, text = excluded.text, state = excluded.state, read_at = excluded.read_at`)
    .run(t.id, it.key, it.version, title, it.url ?? null, short, odd ? 'held' : 'read', Date.now());
}

/** A person read a page that was put aside, and the agents can read it too: as it was when it was shown, and until it changes. */
export function letPage(id, version) {
  const page = db.prepare("SELECT version FROM outside_pages WHERE id = ? AND state = 'held'").get(Number(id));
  if (!page) throw bad('this one is no longer waiting', 409);
  if (page.version !== version) throw bad('this page has changed: read it again', 409);
  db.prepare("UPDATE outside_pages SET state = 'read' WHERE id = ?").run(Number(id));
  invalidateKnowledgeIndex();
}

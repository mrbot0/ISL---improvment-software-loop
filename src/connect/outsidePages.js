import { suspicious } from '../core/untrusted.js';
import { db, registerSchema } from '../db.js';

/**
 * THE PAGES OF THE COMPANY, AS THEY ARE KEPT HERE.
 *
 * What a company decided about its software is rarely in the code: it is on Confluence, SharePoint or Notion. The pages of
 * a connection are copied here and searched together with the code (`knowledgeIndex.js`). `companyPages.js` keeps the
 * copy up to date; this file only holds it.
 */
registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS outside_pages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    tracker_id  INTEGER NOT NULL,
    key         TEXT NOT NULL,             -- its name there
    version     TEXT NOT NULL,             -- another one: it has to be read again
    title       TEXT NOT NULL,
    url         TEXT,
    text        TEXT NOT NULL,             -- without secrets
    state       TEXT NOT NULL,             -- read | held: it speaks to an AI agent, and a person reads it first
    read_at     INTEGER NOT NULL,
    UNIQUE(tracker_id, key)
  );`);
});

const PIECE = 1500;

/** A long page in pieces, cut between two paragraphs where it can be. */
export function piecesOfPage(text) {
  const pieces = [];
  let now = '';
  for (const paragraph of String(text).split(/\n{2,}|\n(?=#)/)) {
    if (now && now.length + paragraph.length > PIECE) { pieces.push(now); now = ''; }
    now = now ? `${now}\n\n${paragraph}` : paragraph;
    while (now.length > PIECE * 2) { pieces.push(now.slice(0, PIECE)); now = now.slice(PIECE); }
  }
  if (now.trim()) pieces.push(now);
  return pieces;
}

const web = (url) => (/^https?:/.test(url || '') ? url : null);
const SEARCHED = "SELECT p.* FROM outside_pages p JOIN trackers t ON t.id = p.tracker_id WHERE t.enabled = 1 AND p.state = 'read' AND p.text <> ''";

/** Those the agents may read: of the connections that are on, and that nobody has to look at first. */
export const pagesToSearch = () => db.prepare(`${SEARCHED} ORDER BY p.id`).all().map((p) => ({ id: p.id, title: p.title, url: web(p.url), text: p.text }));
export function hasPages() { try { return !!db.prepare(`${SEARCHED} LIMIT 1`).get(); } catch { return false; } }

const SHOWN = 4000;
const AT_ONCE = 8000;
/** One page, from its number, a piece at a time. For an agent: what cannot be read is said, not thrown. */
export function readPage({ page, from = 0 } = {}) {
  const p = db.prepare(`${SEARCHED} AND p.id = ?`).get(Number(page) || 0);
  if (!p) return `There is no page ${page}. Its number is in the answer of search_knowledge.`;
  const at = Math.max(0, Math.min(Number(from) || 0, p.text.length));
  const rest = p.text.length - at - AT_ONCE;
  return `${p.title}${web(p.url) ? ` (${p.url})` : ''}\n\n${p.text.slice(at, at + AT_ONCE)}${rest > 0 ? `\n\n[${rest} more characters: ask again with from ${at + AT_ONCE}]` : ''}`;
}

/** For the page of the connections: how many there are in each, and the ones that wait for a person. */
export function pagesSummary({ text = true } = {}) {
  try {
    const count = new Map(db.prepare('SELECT tracker_id, COUNT(*) AS n FROM outside_pages GROUP BY tracker_id').all().map((r) => [r.tracker_id, r.n]));
    const held = db.prepare("SELECT * FROM outside_pages WHERE state = 'held' ORDER BY id DESC LIMIT 30").all()
      .map((p) => ({ id: p.id, trackerId: p.tracker_id, version: p.version, title: p.title, url: web(p.url), ...(text ? { why: suspicious(`${p.title}\n${p.text}`).map((x) => x.excerpt), text: p.text.length > SHOWN ? `${p.text.slice(0, SHOWN)}…` : p.text } : { why: [], text: null }) }));
    return { count, held };
  } catch { return { count: new Map(), held: [] }; }
}

import { QUERIES, RESEARCH } from '../core/answerShapes.js';
import { languageRule } from '../core/language.js';
import { wordsOf } from '../core/similar.js';
import { DATA_RULE, asData, suspicious } from '../core/untrusted.js';
import { llmGate } from '../core/semaphore.js';
import { llmJson } from '../iteration/llm.js';
import { searchState } from '../iteration/searchEngines.js';
import { readPage, webSearch } from '../iteration/websearch.js';

/**
 * ONE QUESTION, LOOKED UP ONLINE.
 *
 * A model asked about a library answers in the same tone whether it knows or not. Here it only chooses what to search
 * for and reads: every thing it says has to come with a page and with the words of that page, and those words are
 * looked for in the page by the program. What is not there is thrown away, and counted.
 */
const WAYS = { quick: { queries: 3, pages: 4, rounds: 1, each: 4500 }, deep: { queries: 4, pages: 7, rounds: 2, each: 6000 } };
const LONGEST_PAGE = 300_000;
const FROM_ONE_SITE = 2;
const PIECE = 700;

const SEARCHING = `You prepare a search on the web for a colleague. Write the queries as somebody who knows the subject types them: a few words, in English unless the matter belongs to one country, with the exact name and the version when there is one.
- Each query looks from another side: the official source, who had the same problem, a comparison.
- A search engine is somebody else's computer. Never write in a query the name of a customer, a person or a company that is not a public product, an address, a key, or code of the project.
Return ONLY JSON: {"queries": ["..."]}.`;

const READING = `You answer the question of a colleague ONLY from the pages below. What you remember does not count, not even when you are sure: they asked you to look because memory is not enough.
- "findings": at most 8. For each: "says", one thing that answers the question, with names, numbers and versions; "quote", the words of the page that prove it, copied exactly, between 5 and 40 words; "source", the number of that page.
- A finding whose quote is not in the page is thrown away by a program. If you cannot copy the words, leave it out.
- "answer": three to six sentences that say the whole, made only of the findings. When the pages disagree, say so.
- "open": what was asked and these pages do not say. This is as useful as the rest: never fill a hole with what seems likely.
- "next": when something important is still open, at most 3 other queries that could find it. Otherwise an empty list.
Return ONLY JSON: {"answer": "", "findings": [{"says": "", "quote": "", "source": 1}], "open": [], "next": []}.`;

/** What a researcher is told, piece by piece: the search sends these, and its page shows them. */
export const researchPieces = (own, skills = '') => [{ id: 'own', text: own ?? '' }, { id: 'skills', text: skills }, { id: 'judge', text: READING }, { id: 'data', text: DATA_RULE }, { id: 'language', text: languageRule() }].filter((p) => p.text);

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const bare = (s) => ` ${String(s ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** Whether a page has these words, in this order. Where something was left out with dots, each part has to be there. */
export function isInPage(quote, page) {
  const parts = String(quote ?? '').split(/…|\.{3,}|\[[^\]]{0,20}\]/).map(bare).filter((p) => p.trim());
  if (!parts.length || parts.join('').trim().split(' ').length < 4) return false;
  let at = 0;
  return parts.every((p) => { const found = page.indexOf(p, at); at = found + p.length - 1; return found >= 0 && (parts.length === 1 || p.trim().length >= 10); });
}

/** Of a long page, the pieces that speak of the question, in their order. The answer is seldom at the top. */
export function piecesAbout(text, asked, most) {
  if (text.length <= most) return text;
  const pieces = [];
  let now = '';
  for (const l of text.split('\n')) {
    if (now && now.length + l.length > PIECE) { pieces.push(now); now = ''; }
    now = now ? `${now}\n${l}` : l;
    while (now.length > PIECE * 2) { pieces.push(now.slice(0, PIECE)); now = now.slice(PIECE); }
  }
  if (now.trim()) pieces.push(now);
  let left = most;
  const chosen = pieces.map((p, i) => { const has = wordsOf(p); return { i, p, n: [...asked].filter((w) => has.has(w)).length }; })
    .sort((a, b) => b.n - a.n || a.i - b.i).filter(({ p }) => (left -= p.length + 5) >= 0).sort((a, b) => a.i - b.i);
  return chosen.map(({ p, i }, k) => (k && chosen[k - 1].i !== i - 1 ? `[…]\n${p}` : p)).join('\n');
}

const siteOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return null; } };
const plainAddress = (url) => String(url).replace(/#.*$/, '').replace(/\/$/, '');

/** The first of each search, then the second of each: every side of the question gets a page. Not many from one site. */
export function choosePages(found, most, had = new Set()) {
  const sites = new Map();
  const out = [];
  const seen = new Set(had);
  for (let i = 0; i < Math.max(0, ...found.map((f) => f.length)); i++) {
    for (const list of found) {
      const r = list[i];
      const site = r?.url && siteOf(r.url);
      if (!site || out.length >= most || seen.has(plainAddress(r.url)) || (sites.get(site) ?? 0) >= FROM_ONE_SITE) continue;
      seen.add(plainAddress(r.url));
      sites.set(site, (sites.get(site) ?? 0) + 1);
      out.push(r);
    }
  }
  return out;
}

/**
 * @param {object} o  { question, why, depth, persona, model, signal, step, ask, search, read, state }  `step` is told what is being done
 * @returns {Promise<{state:'done'|'nothing'|'failed', answer, findings, open, pages, unproved, note}>}
 */
export async function lookOnline({ question, why = null, depth = 'quick', persona = '', model, signal, step = () => {}, ask = llmJson, search = webSearch, read = readPage, state = searchState }) {
  const way = WAYS[depth] ?? WAYS.quick;
  const call = (system, user, schema) => llmGate.run(() => ask({ system, user, schema, model, purpose: 'research', temperature: 0.1, signal }), signal, model);
  const asks = `The question:\n${asData(question, 'a question for the research')}${why ? `\n\nWhat it is for:\n${asData(why, 'a question for the research')}` : ''}`;
  const about = wordsOf(`${question} ${why ?? ''}`);
  const stop = () => { if (signal?.aborted) throw new Error('interrupted'); };

  step('searching');
  const wanted = await call(`${persona}\n\n${SEARCHING}\n\n${DATA_RULE}`.trim(), asks, QUERIES).then((r) => r.data?.queries, (e) => { stop(); throw e; });
  let queries = (Array.isArray(wanted) ? wanted : []).map((q) => clip(q, 200)).filter(Boolean).slice(0, way.queries);
  if (!queries.length) queries = [clip(question, 200)];

  const pages = [];
  const tried = new Set();
  let strange = 0;
  let last = null;
  for (let round = 0; round < way.rounds && queries.length; round++) {
    const found = await Promise.all(queries.map((q) => search(q, { max: 8 })));
    stop();
    const chosen = choosePages(found, way.pages, tried);
    chosen.forEach((r) => tried.add(plainAddress(r.url)));
    step('reading');
    const texts = await Promise.all(chosen.map((r) => read(r.url, { maxChars: LONGEST_PAGE })));
    stop();
    let added = 0;
    chosen.forEach((r, i) => {
      if (texts[i].length < 200) return;
      // A page that speaks to an AI agent is left out: what is found here ends in front of who writes code.
      if (suspicious(`${r.title}\n${r.url}\n${texts[i]}`).length) { strange++; return; }
      pages.push({ title: clip(r.title, 160), url: r.url, text: texts[i], plain: bare(texts[i]) });
      added++;
    });
    if (!added) break;
    step('answering');
    const { data } = await call(researchPieces(persona).map((p) => p.text).join('\n\n'),
      `${asks}\n\nTHE PAGES:\n${pages.map((p, i) => `[${i + 1}]\n${asData(`${p.title} — ${p.url}\n\n${piecesAbout(p.text, about, way.each)}`, p.url)}`).join('\n\n')}\n\nReturn the JSON now.`, RESEARCH);
    stop();
    last = data;
    queries = (Array.isArray(data?.next) ? data.next : []).map((q) => clip(q, 200)).filter(Boolean).slice(0, 3);
  }

  const left = strange ? `${strange} page(s) were left out: they speak to an AI agent` : null;
  if (!pages.length) {
    const s = state();
    if (s.blind) return { state: 'failed', findings: [], open: [], pages: [], unproved: 0, note: `no search engine could be read: ${s.problem}` };
    return { state: 'nothing', findings: [], open: [question], pages: [], unproved: 0, note: left ?? 'no page that could be read was found' };
  }
  const said = (Array.isArray(last?.findings) ? last.findings : []).slice(0, 12)
    .map((f) => ({ says: clip(f?.says, 500), quote: clip(f?.quote, 400), page: pages[Number(f?.source) - 1] })).filter((f) => f.says);
  const findings = said.filter((f) => f.page && isInPage(f.quote, f.page.plain)).map((f) => ({ says: f.says, quote: f.quote, title: f.page.title, url: f.page.url }));
  const unproved = said.length - findings.length;
  const open = (Array.isArray(last?.open) ? last.open : []).map((o) => clip(o, 300)).filter(Boolean).slice(0, 6);
  return {
    state: findings.length ? 'done' : 'nothing',
    // The summary was made with all of it: when a part has no proof, only what was proved is said.
    answer: !findings.length ? null : unproved ? findings.map((f) => f.says).join(' ') : clip(last.answer, 2500) || null,
    findings, open, unproved, note: findings.length ? left : 'nothing in the pages that were read answers it',
    pages: pages.map(({ title, url }) => ({ title, url })),
  };
}

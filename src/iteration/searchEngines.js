import crypto from 'node:crypto';
import { ACTIVE_PROJECT_ID } from '../config.js';
import { emit } from '../bus.js';
import { log } from '../logger.js';
import { appendEgress } from '../platform/platformDb.js';

/**
 * WHERE A SEARCH IS ASKED, and in what order.
 *
 * A search engine of the operator comes first: a SearXNG of their own (ISL_SEARXNG_URL) or Brave Search with their
 * key (ISL_BRAVE_SEARCH_KEY). Both answer in a format made for programs. Without either there is DuckDuckGo, read
 * from its page for old browsers and, when that one cannot be read, from its text-only page. Those two are written
 * differently, so a new layout of one does not blind the research.
 *
 * An engine that finds nothing and an engine that cannot be read are two different answers. The second is said:
 * `searchState()` keeps it, and the research puts it in its report.
 */
const lg = log.for('search');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36';

export const decode = (s) =>
  String(s)
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();

/** DuckDuckGo hands out links that pass through it (`//duckduckgo.com/l/?uddg=<address>`): this is the address. */
export function unwrap(href) {
  if (!href) return null;
  try {
    const parsed = new URL(href.startsWith('//') ? `https:${href}` : href);
    const target = parsed.searchParams.get('uddg');
    if (target) return target;
    return /^https?:$/.test(parsed.protocol) ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const cannotRead = (why) => Object.assign(new Error(why), { unreadable: true });
const attr = (tag, name) => decode(new RegExp(`\\b${name}=["']([^"']+)["']`).exec(tag)?.[1] ?? '');

/** The results of a DuckDuckGo page, whichever of its two it is. A page with neither results nor "nothing found" is new to ISL. */
export function readDuck(html) {
  const out = [];
  const links = [...html.matchAll(/<a\b([^>]*\bclass=["']result(?:__a|-link)["'][^>]*)>([\s\S]*?)<\/a>/g)];
  links.forEach((m, i) => {
    const rest = html.slice(m.index + m[0].length, links[i + 1]?.index ?? html.length);
    const snippet = /class=["']result(?:__|-)snippet["'][^>]*>([\s\S]*?)<\/(?:a|td|div)>/.exec(rest)?.[1] ?? '';
    const title = decode(m[2]);
    if (title) out.push({ title, snippet: decode(snippet).replace(/\s+/g, ' '), url: unwrap(attr(m[1], 'href')) });
  });
  if (out.length) return out;
  if (/anomaly|captcha|unusual traffic|bots use duckduckgo/i.test(html)) throw cannotRead('it asks for proof that a person is searching');
  if (/no[- ]results|no more results/i.test(html)) return [];
  throw cannotRead('its page is written in a way ISL does not read');
}

async function ask(url, options, timeoutMs) {
  let res;
  try { res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) }); } catch (e) {
    throw cannotRead(e.name === 'TimeoutError' ? 'no answer in time' : 'it could not be reached');
  }
  if (!res.ok || res.status === 202) throw cannotRead(`it answered ${res.status}`);
  return res;
}

const duck = (name, address) => ({
  name,
  host: new URL(address).hostname,
  async search(q, { timeoutMs }) {
    const res = await ask(address, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA }, body: new URLSearchParams({ q }) }, timeoutMs);
    return readDuck(await res.text());
  },
});

const json = async (res, pick) => {
  let list;
  try { list = pick(await res.json()); } catch { list = null; }
  if (!Array.isArray(list)) throw cannotRead('its answer is not a list of results');
  return list.map((r) => ({ title: decode(r.title ?? ''), snippet: decode(r.snippet ?? ''), url: /^https?:\/\//.test(r.url) ? r.url : null })).filter((r) => r.title);
};

/** The engines there are now, the first being the one that is asked first. */
export function engines(env = process.env) {
  const out = [];
  const own = (env.ISL_SEARXNG_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//.test(own)) {
    out.push({
      name: 'SearXNG', host: new URL(own).hostname,
      search: async (q, { timeoutMs }) => json(await ask(`${own}/search?${new URLSearchParams({ q, format: 'json' })}`, { headers: { accept: 'application/json' } }, timeoutMs), (a) => a.results.map((r) => ({ ...r, snippet: r.content }))),
    });
  }
  if (env.ISL_BRAVE_SEARCH_KEY) {
    out.push({
      name: 'Brave', host: 'api.search.brave.com',
      search: async (q, { timeoutMs, max }) => json(await ask(`https://api.search.brave.com/res/v1/web/search?${new URLSearchParams({ q, count: String(Math.min(20, max)) })}`,
        { headers: { accept: 'application/json', 'x-subscription-token': env.ISL_BRAVE_SEARCH_KEY } }, timeoutMs), (a) => (a.web ? a.web.results : []).map((r) => ({ ...r, snippet: r.description }))),
    });
  }
  out.push(duck('DuckDuckGo', 'https://html.duckduckgo.com/html/'), duck('DuckDuckGo Lite', 'https://lite.duckduckgo.com/lite/'));
  return out;
}

const health = new Map(); // engine → { at, why }: why it could not be read the last time, null when it could
/** What became of the last search of each engine: `blind` when no engine could be read. */
export function searchState() {
  const list = [...health].map(([engine, s]) => ({ engine, ...s }));
  return { engines: list, blind: list.length > 0 && list.every((s) => s.why), problem: list.filter((s) => s.why).map((s) => `${s.engine}: ${s.why}`).join(' · ') || null };
}

/** Every search leaves this computer, so each has its line in the record of what was sent out. */
const note = (engine, q) => appendEgress({
  projectId: ACTIVE_PROJECT_ID, purpose: 'web-search', provider: engine.name, model: null, host: engine.host, destination: 'remote', decision: 'allow',
  reason: null, bytes: Buffer.byteLength(q), parts: 1, redactions: 0, tripwires: [], payloadSha: crypto.createHash('sha256').update(q).digest('hex'), payload: null,
});

/** Asks the engines in turn, until one can be read. An engine that answers "nothing" has answered. */
export async function askEngines(query, { max = 5, timeoutMs = 8000, among = engines(), record = note } = {}) {
  const q = String(query).slice(0, 300);
  for (const engine of among) {
    const before = health.get(engine.name)?.why ?? null;
    try {
      record(engine, q);
      const found = await engine.search(q, { max, timeoutMs });
      health.set(engine.name, { at: Date.now(), why: null });
      return found.slice(0, max);
    } catch (err) {
      const why = err.unreadable ? err.message : 'it could not be read';
      health.set(engine.name, { at: Date.now(), why });
      if (why !== before) {
        lg.warn(`${engine.name} cannot be used for the research: ${why}`);
        emit('search.unreadable', { engine: engine.name, why });
      }
    }
  }
  return [];
}

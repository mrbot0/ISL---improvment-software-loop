import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileMemo } from '../core/fileMemo.js';
import { projectCache } from '../core/projectCache.js';
import { REPO_ROOT, PRODUCT_DIRS, ollama } from '../config.js';
import { db, inOneWrite, registerSchema } from '../db.js';
import { unitsOf } from '../iteration/codeUnits.js';
import { scanFiles } from '../iteration/structuralScan.js';
import { extractSymbols } from '../iteration/refactorPlan.js';
import { pagesToSearch, piecesOfPage } from '../connect/outsidePages.js';
import { notesToSearch } from '../research/notes.js';
import { listMemory } from '../memory/memoryDb.js';
import { landedCommits } from '../summary.js';
import { listIterations } from '../db_iteration.js';
import { guardEgress, locateModel } from '../core/egress.js';
import { isApproved } from '../core/modelCatalogue.js';
import { languageOf } from '../languages.js';
import { log } from '../logger.js';

/**
 * KNOWLEDGE INDEX (ISL_IMPROVE "Deeper capability" — semantic code+docs RAG).
 *
 * A retrieval index the agents and Alfred query to ground a change in the WHOLE codebase, not a
 * single keyword grep. A file is cut where its functions start, and every piece is a document of its own: the answer
 * says which function and at which line, and what stands at line 900 is found like what stands at line 9. Every
 * shared-memory lesson, every past change and every piece of the company's pages is a document too. Two retrieval signals are blended:
 *
 *   - lexical  : BM25 over a camelCase-aware tokenizer, with an exact-symbol-match boost
 *   - vector   : cosine similarity of a `nomic-embed-text` embedding (768-dim), when available
 *
 * Embeddings are cached in `knowledge_embeddings` keyed by a content hash, so a rebuild only
 * re-embeds the documents that actually changed — the expensive part happens once, in the
 * background. If no embedding model is configured/reachable, the index degrades to pure lexical.
 */

const lg = log.for('knowledge');
const MAX_BYTES = 1_000_000;
const PIECE_LINES = 60; //      a piece longer than this is cut again, or its end would count for nothing
const MAX_PIECES = 20_000; //   beyond this the pieces nobody else can call stay out
const FROM_ONE_FILE = 2; //     answers from the same file, or a big one would fill the list
const EMBED_MAX_CHARS = 1600; // what we send to the embedder per doc
const EMBED_AT_ONCE = 16;
const HYBRID_ALPHA = 0.5; // blend weight: final = (1-α)·lexicalNorm + α·cosine

registerSchema(() => {
  db.exec(`
  CREATE TABLE IF NOT EXISTS knowledge_embeddings (
    id     TEXT PRIMARY KEY,
    hash   TEXT NOT NULL,
    vector TEXT NOT NULL
  );`);
});

// --- tokenizer: lowercase, split on non-alphanumerics, AND split camelCase / snake into parts ---
function tokenize(text) {
  const out = [];
  for (const raw of String(text).split(/[^\p{L}\p{N}]+/u)) {
    if (!raw) continue;
    const lower = raw.toLowerCase();
    out.push(lower);
    const parts = raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/\s+/);
    if (parts.length > 1) for (const p of parts) { const pl = p.toLowerCase(); if (pl && pl !== lower) out.push(pl); }
  }
  return out.filter((t) => t.length >= 2 && t.length <= 40);
}

const hashOf = (text) => crypto.createHash('sha1').update(text).digest('hex');

/** May this model be asked, and is it there? It is looked up first because a model that runs elsewhere is not told anything unseen. */
async function embedderThere() {
  if (!ollama.embedModel) return false;
  try {
    await locateModel(ollama.embedModel, async (body) => {
      const res = await fetch(`${ollama.host}/api/show`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    });
    return true;
  } catch {
    return false; // Ollama is not answering: no embeddings, and nothing was sent
  }
}

const unit = (numbers) => {
  if (!Array.isArray(numbers) || !numbers.length) return null;
  const v = Float32Array.from(numbers);
  let length = 0;
  for (const x of v) length += x * x;
  length = Math.sqrt(length);
  return length ? v.map((x) => x / length) : null;
};

let oneByOne = false; // an Ollama from before 2024 takes one text at a time

/**
 * The vectors of some texts, each of length one, or null where there is none. `timeoutMs` is short for interactive
 * queries (fall back to lexical fast when Ollama is busy) and long for the background build.
 */
export async function embedAll(texts, timeoutMs = 60_000) {
  if (!isApproved(ollama.embedModel) || !(await embedderThere())) return texts.map(() => null);
  const guarded = guardEgress({
    purpose: 'embed',
    provider: 'ollama',
    model: ollama.embedModel,
    url: ollama.host,
    parts: texts.map((t) => String(t).slice(0, EMBED_MAX_CHARS)),
  });
  const ask = async (address, body) => {
    const res = await fetch(`${ollama.host}${address}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: ollama.embedModel, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
    return res.json();
  };
  if (!oneByOne) {
    try {
      const { embeddings } = await ask('/api/embed', { input: guarded.parts });
      if (Array.isArray(embeddings)) return texts.map((_, i) => unit(embeddings[i]));
      oneByOne = true;
    } catch (err) {
      if (err.status !== 404 && err.status !== 405) return texts.map(() => null);
      oneByOne = true;
    }
  }
  const out = [];
  for (const prompt of guarded.parts) out.push(await ask('/api/embeddings', { prompt }).then((j) => unit(j.embedding), () => null));
  return out;
}

const dot = (a, b) => {
  if (a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

/* --------------------------------- the pieces of a file --------------------------------- */

const ABOVE = /^\s*(?:\/\/|\/\*|\*|#|--|@|"{3}|'{3}|$)/; // what stands just above a function speaks of that function

/** Where each piece of a file starts and ends (lines from 1), and the name it goes by. Together they are the whole file. */
export function piecesOf(src, language) {
  const lines = src.split('\n');
  const starts = [];
  for (const u of unitsOf(src, language)) {
    let at = u.startLine;
    while (at > 1 && u.startLine - at < 30 && ABOVE.test(lines[at - 2]) && at - 1 > (starts.at(-1)?.line ?? 0)) at--;
    if (at > (starts.at(-1)?.start ?? 0)) starts.push({ start: at, line: u.startLine, name: u.name, open: u.exported || u.kind === 'route' });
  }
  const whole = [{ start: 1, name: null, open: true }, ...starts];
  const out = [];
  whole.forEach((p, i) => {
    const end = (whole[i + 1]?.start ?? lines.length + 1) - 1;
    let from = p.start;
    let part = 0;
    do { // the first piece is there even when the file starts with a function: it stands for the file
      out.push({ name: p.name, open: p.open, part: part++, start: from, end: Math.min(end, from + PIECE_LINES - 1) });
      from += PIECE_LINES;
    } while (from <= end);
  });
  return { lines, pieces: out };
}

/** How many times each word is in a text, in a form that does not fill the memory with ten thousand maps. */
function wordsOf(text) {
  const count = new Map();
  let total = 0;
  for (const t of tokenize(text)) { count.set(t, (count.get(t) || 0) + 1); total++; }
  return { words: [...count.keys()].join(' '), counts: Uint16Array.from(count.values(), (n) => Math.min(n, 65_535)), len: total };
}

/** The text of one piece: where it is, what it is called, and all of it. */
const textOf = (rel, piece, names, lines) => {
  const body = lines.slice(piece.start - 1, piece.end).join('\n');
  return piece.name ? `${rel} ${piece.name}\n${body}` : `${rel} ${piece.part ? '' : names.join(' ')}\n${body}`;
};

const documentsOf = fileMemo((src, rel) => {
  const { lines, pieces } = piecesOf(src, languageOf(rel));
  const names = [...new Set([...pieces.map((p) => p.name), ...extractSymbols(src).filter((s) => s.exported).map((s) => s.name)].filter(Boolean))];
  const seen = new Map();
  return pieces.map((p) => {
    const text = textOf(rel, p, names, lines);
    // By name, not by line: what moves down because something was added above it is still the same piece.
    const called = p.name ? `#${p.name}` : '';
    const nth = seen.get(called) ?? 0;
    seen.set(called, nth + 1);
    return {
      id: `code:${rel}${called}${nth ? `~${nth + 1}` : ''}`,
      kind: 'code', title: rel, open: p.open, piece: p,
      symbol: p.name, line: p.start, endLine: p.end,
      symbols: p.name ? [p.name] : names,
      hash: hashOf(text.slice(0, EMBED_MAX_CHARS)),
      ...wordsOf(text),
    };
  }).filter((d) => d.len);
});

/** The text of a document again: a code one is read from its file, so that the index does not hold the project in memory. `root`: the project the index is of, which may not be the open one any more. */
function readText(d, root) {
  if (d.kind !== 'code') return d.text;
  try {
    const lines = fs.readFileSync(path.join(root, d.title), 'utf8').split('\n');
    return textOf(d.title, d.piece, d.symbols, lines);
  } catch { return d.title; }
}

// Project-STAMPED. This cache was the one nobody added to `activateProject`'s invalidation list, so
// a project switch served the PREVIOUS project's documents and vectors for up to five minutes. The
// stamp makes that impossible rather than merely remembered.
const _index = projectCache('knowledge-index', { ttlMs: 5 * 60_000 });

function loadVectors() {
  const map = new Map();
  try {
    for (const r of db.prepare('SELECT id, hash, vector FROM knowledge_embeddings').all()) {
      // The ones written as text are from before: as numbers they take a fifth of the space.
      const vec = typeof r.vector === 'string' ? unit(JSON.parse(r.vector)) : new Float32Array(r.vector.slice().buffer);
      if (vec) map.set(r.id, { hash: r.hash, vec });
    }
  } catch { /* table not ready */ }
  return map;
}

const NOT_LANDED = new Set(['rolled_back', 'rejected', 'error', 'interrupted', 'empty']);

async function buildIndex() {
  // Everything that asks the database comes first: while the files are read, another project may be opened.
  const others = [];
  const vectors = loadVectors();
  const root = REPO_ROOT;
  const dirs = PRODUCT_DIRS;
  try {
    for (const m of listMemory({ limit: 400 })) {
      const text = `${m.title} ${m.content || ''} ${m.scope}`;
      others.push({ id: `mem:${m.id}`, kind: 'memory', title: m.title, text, scope: m.scope, memKind: m.kind, hash: hashOf(text) });
    }
  } catch { /* memory not ready */ }

  // Landed CHANGES — so "find a similar past change" works: the implementer can retrieve a proven
  // approach for a recurring shape of work (its plan title, files, and the score it earned).
  try {
    for (const c of landedCommits({ limit: 150 }).commits) {
      const text = `${c.title} ${(c.filesChanged || 0)} files`;
      others.push({ id: `change:${c.id}`, kind: 'change', title: c.title, text, sha: c.sha, score: c.score, files: c.filesChanged, status: c.status, hash: hashOf(text + (c.sha || '')) });
    }
    // The ATTEMPTS that did not land. A kind of their own: the agents read a `change` as an approach that worked.
    for (const i of listIterations(150)) {
      if (!i.planTitle || !NOT_LANDED.has(i.status)) continue;
      const text = `${i.planTitle} ${i.filesChanged || 0} files`;
      others.push({ id: `attempt:${i.id}`, kind: 'attempt', title: i.planTitle, text, score: i.scores?.total ?? null, files: i.filesChanged, status: i.status, why: i.failure?.title || i.error || null, hash: hashOf(text) });
    }
  } catch { /* history not ready */ }

  // What the company wrote elsewhere about its software, a passage at a time.
  try {
    const passages = pagesToSearch().flatMap((p) => piecesOfPage(p.text).map((piece, n) => ({ id: `page:${p.id}#${n}`, kind: 'page', title: p.title, text: `${p.title}\n${piece}`, page: p.id, url: p.url })));
    others.push(...passages.slice(0, MAX_PIECES).map((d) => ({ ...d, hash: hashOf(d.text.slice(0, EMBED_MAX_CHARS)) })));
  } catch { /* nothing connected */ }

  // What was found online for this project, each answer with its sources.
  try {
    others.push(...notesToSearch().map((n) => ({ id: `research:${n.id}`, kind: 'research', title: n.title, text: n.text, url: n.url, hash: hashOf(n.text.slice(0, EMBED_MAX_CHARS)) })));
  } catch { /* nobody has asked anything yet */ }

  let docs = [];
  let rested = documentsOf.reads();
  for (const f of scanFiles({ root, dirs })) {
    if (f.isTest) continue;
    try {
      const abs = path.join(root, f.file);
      const stat = fs.statSync(abs);
      if (stat.size <= MAX_BYTES) docs.push(...documentsOf.of(abs, f.file, stat));
    } catch { continue; }
    if (documentsOf.reads() - rested >= 40) { rested = documentsOf.reads(); await breathe(); }
  }
  if (docs.length > MAX_PIECES) {
    lg.info(`the project has ${docs.length} pieces of code: the search keeps ${MAX_PIECES}, those other files can use first`);
    docs = [...docs.filter((d) => d.open), ...docs.filter((d) => !d.open)].slice(0, MAX_PIECES);
  }
  docs.push(...others.map((d) => ({ ...d, ...wordsOf(d.text) })));

  /** word → [document, times, document, times…]: a question looks only at the documents that have its words. */
  const places = new Map();
  let total = 0;
  for (let n = 0; n < docs.length; n++) {
    const d = docs[n];
    total += d.len;
    d.words.split(' ').forEach((w, i) => {
      const at = places.get(w);
      if (at) at.push(n, d.counts[i]);
      else places.set(w, [n, d.counts[i]]);
    });
    if (n % 2000 === 1999) await breathe();
  }
  return { docs, places, avgLen: total / (docs.length || 1), N: docs.length, vectors, root };
}

const breathe = () => new Promise((r) => { setImmediate(r); });

const index = () => _index.get(() => {
  const made = buildIndex();
  made.catch(() => _index.invalidate());
  return made;
});

export function invalidateKnowledgeIndex() {
  _index.invalidate();
}

/** BM25 of every document that has at least one of the words. */
function lexicalScores(idx, qTokens, wanted) {
  const k1 = 1.5, b = 0.75;
  const scores = new Map();
  for (const qt of qTokens) {
    const at = idx.places.get(qt);
    if (!at) continue;
    const n = at.length / 2;
    const idf = Math.log(1 + (idx.N - n + 0.5) / (n + 0.5));
    for (let i = 0; i < at.length; i += 2) {
      const d = idx.docs[at[i]];
      if (!wanted(d)) continue;
      const f = at[i + 1];
      const named = d.symbols?.some((s) => s.toLowerCase() === qt) ? 1.5 : 0;
      scores.set(at[i], (scores.get(at[i]) || 0) + idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (d.len / idx.avgLen)))) + named);
    }
  }
  return scores;
}

/**
 * Hybrid BM25 + vector query over the code+memory corpus. Attempts that did not land are left out
 * unless `kinds` names them.
 * @returns {{ query, results, corpus, mode }}
 */
export async function queryIndex(query, { k = 8, kinds = null } = {}) {
  const idx = await index();
  const qTokens = [...new Set(tokenize(query))];
  if (!qTokens.length || !idx.N) return { query, results: [], corpus: idx.N, mode: 'lexical' };
  // An attempt that did not land is an answer only for who asks for it: "how was this done before" must not
  // be answered with something that was thrown away.
  const kindSet = kinds ? new Set(kinds) : null;
  const wanted = (d) => (kindSet ? kindSet.has(d.kind) : d.kind !== 'attempt');

  const lexical = lexicalScores(idx, qTokens, wanted);
  let maxLex = 0;
  for (const score of lexical.values()) if (score > maxLex) maxLex = score;
  const found = new Map([...lexical].map(([n, score]) => [n, { d: idx.docs[n], lexical: score }]));

  // Hybrid rerank: only when the corpus has embeddings AND the query embeds. Short timeout, so a
  // busy Ollama degrades to lexical in seconds instead of hanging the caller.
  let mode = 'lexical';
  const [qvec] = idx.vectors.size ? await embedAll([query], 7_000) : [null];
  if (qvec) {
    mode = 'hybrid';
    // Bring in strong semantic matches that had zero lexical overlap — the whole point of vectors.
    idx.docs.forEach((d, n) => {
      const v = wanted(d) && idx.vectors.get(d.id);
      const cos = v ? dot(qvec, v.vec) : 0;
      if (cos <= 0) return;
      const had = found.get(n);
      if (had) had.cosine = cos;
      else if (cos > 0.4) found.set(n, { d, lexical: 0, cosine: cos });
    });
  }

  for (const x of found.values()) {
    x.final = mode === 'hybrid' ? (1 - HYBRID_ALPHA) * (maxLex ? x.lexical / maxLex : 0) + HYBRID_ALPHA * (x.cosine || 0) : x.lexical;
  }
  const best = [];
  const taken = new Map();
  for (const x of [...found.values()].sort((a, b) => b.final - a.final)) {
    if (best.length >= k) break;
    const from = x.d.kind === 'code' ? x.d.title : x.d.kind === 'page' ? x.d.page : null;
    const same = taken.get(from) ?? 0;
    if (from !== null && same >= FROM_ONE_FILE) continue;
    if (from !== null) taken.set(from, same + 1);
    best.push(x);
  }

  const results = best.map(({ d, lexical: lex, cosine: cos, final }) => ({
    id: d.id, kind: d.kind, title: d.title,
    score: Math.round(final * 1000) / 1000,
    lexical: Math.round(lex * 100) / 100,
    cosine: cos != null ? Math.round(cos * 1000) / 1000 : null,
    ...(d.kind === 'code' ? { symbol: d.symbol, line: d.line, endLine: d.endLine } : {}),
    symbols: d.symbols?.slice(0, 8), scope: d.scope, memKind: d.memKind,
    page: d.page, url: d.url,
    sha: d.sha, changeScore: d.score, files: d.files, status: d.status, why: d.why,
    snippet: snippetFor(d, qTokens, idx.root),
  }));
  return { query, results, corpus: idx.N, mode };
}

/**
 * Retrieve the most similar PAST landed changes for a task description — the implementer's "you've
 * solved this shape of problem before" lookup. Filters the hybrid results to landed changes; with
 * `attempts` it adds the runs that did not land, each with how it ended (`status`) and `why`.
 */
export async function similarChanges(query, { k = 5, attempts = false } = {}) {
  const { results, mode } = await queryIndex(query, { k, kinds: attempts ? ['change', 'attempt'] : ['change'] });
  const changes = results
    .slice(0, k)
    .map((r) => ({ id: r.id.replace(/^\w+:/, ''), title: r.title, sha: r.sha ?? null, status: r.status, why: r.why ?? null, score: r.changeScore, files: r.files, similarity: r.score }));
  return { query, mode, changes };
}

const PASSAGE = 600;
/** Of a page, what is around the first of the words: a sentence of a decision says little without the one before. */
function passageOf(text, qTokens) {
  const body = text.slice(text.indexOf('\n') + 1);
  const lower = body.toLowerCase();
  const at = Math.min(...qTokens.map((t) => lower.indexOf(t)).filter((n) => n >= 0), body.length);
  const from = at === body.length || at < PASSAGE / 3 ? 0 : body.lastIndexOf('\n', at - 100) + 1 || at - 100;
  return `${from ? '…' : ''}${body.slice(from, from + PASSAGE).trim()}${body.length > from + PASSAGE ? '…' : ''}`;
}

function snippetFor(doc, qTokens, root) {
  if (doc.kind === 'page' || doc.kind === 'research') return passageOf(doc.text, qTokens);
  const text = readText(doc, root);
  const lines = text.split('\n').slice(doc.kind === 'code' ? 1 : 0); // the first one of a piece is its own address
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (qTokens.some((t) => lower.includes(t))) return line.trim().slice(0, 160);
  }
  return (lines.join('\n').trim() || text).slice(0, 160).replace(/\s+/g, ' ').trim();
}

// --- background embedding build (incremental by content hash) ---
// The build in progress, stamped with its project: `peek()` answers null once another project is open, and
// that is how a build finds out that the table it was filling is not the one behind `db` any more.
const _build = projectCache('embedding-build');

export async function buildEmbeddings() {
  if (!ollama.embedModel) return { embedded: 0, skipped: 0, reason: 'no embed model configured' };
  const job = _build.set({ running: true, total: 0, done: 0, startedAt: Date.now() });
  try {
    _index.invalidate();
    const idx = await index(); // fresh doc set
    const stale = idx.docs.filter((d) => idx.vectors.get(d.id)?.hash !== d.hash);
    job.total = stale.length;
    return await fillVectors(job, idx, stale);
  } finally {
    job.running = false;
    job.finishedAt = Date.now();
  }
}

async function fillVectors(job, idx, stale) {
  let embedded = 0;
  const stopped = () => {
    if (_build.peek() === job) return null;
    lg.info(`embedding build stopped after ${job.done} of ${job.total}: another project was opened`);
    return { embedded, total: idx.N, stale: stale.length, reason: 'another project was opened' };
  };
  if (stopped()) return stopped();
  for (let i = 0; i < stale.length; i += EMBED_AT_ONCE) {
    const batch = stale.slice(i, i + EMBED_AT_ONCE);
    const texts = batch.map((d) => readText(d, idx.root).slice(0, EMBED_MAX_CHARS)); // the file may have changed since the index was made
    const vectors = await embedAll(texts);
    const over = stopped();
    if (over) return over;
    // Prepared for each write: a statement belongs to the database that was open when it was made.
    const put = db.prepare('INSERT INTO knowledge_embeddings (id, hash, vector) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET hash=excluded.hash, vector=excluded.vector');
    inOneWrite(() => vectors.forEach((vec, n) => {
      if (!vec) return;
      put.run(batch[n].id, hashOf(texts[n]), Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength));
      embedded++;
    }));
    job.done += batch.length;
  }
  // Drop embeddings for docs that no longer exist.
  try {
    const liveIds = new Set(idx.docs.map((d) => d.id));
    const drop = db.prepare('DELETE FROM knowledge_embeddings WHERE id = ?');
    const gone = db.prepare('SELECT id FROM knowledge_embeddings').all().filter((r) => !liveIds.has(r.id));
    if (gone.length) inOneWrite(() => gone.forEach((r) => drop.run(r.id)));
  } catch { /* best-effort */ }
  invalidateKnowledgeIndex();
  lg.info(`embedded ${embedded} document(s) (${stale.length} stale of ${idx.N})`);
  return { embedded, total: idx.N, stale: stale.length };
}

export function startEmbeddingBuild() {
  if (_build.peek()?.running) return false;
  if (!ollama.embedModel) return false;
  buildEmbeddings().catch((e) => lg.warn(`embedding build failed: ${e.message}`));
  return true;
}

/** Corpus stats for the dashboard. */
export async function knowledgeStats() {
  const idx = await index();
  const byKind = { page: 0, research: 0 };
  for (const d of idx.docs) byKind[d.kind] = (byKind[d.kind] || 0) + 1;
  return {
    documents: idx.N,
    byKind,
    avgTokens: Math.round(idx.avgLen),
    embedModel: ollama.embedModel || null,
    embedded: idx.vectors.size,
    building: _build.peek()?.running === true,
    buildProgress: _build.peek(),
  };
}

import os from 'node:os';
import { ollama } from '../config.js';

/**
 * HOW MUCH A MODEL CAN READ AT ONCE.
 *
 * One number for all of them was wrong in both directions. Asked for more than it was made for, a small model loses
 * the beginning of the prompt, which is where its instructions are, and nobody is told. Asked for the usual amount,
 * a large one never sees the long file it was chosen for.
 *
 * The size only ever grows while ISL runs: Ollama loads the whole model again when it changes.
 */
const CHARS_PER_TOKEN = 3.2; // code, measured low on purpose: an estimate that is too small loses text
const STEPS = [8192, 16384, 32768, 49152, 65536, 98304, 131072, 196608, 262144];
const MEMORY_SHARE = 0.7;
const MARGIN = 256;

const known = new Map(); //  model → { max, perToken (bytes of memory for each token it keeps in mind), weights (bytes) }
const grown = new Map(); //  model → the size it is being used with
let chosen = {}; //          model → the size somebody asked for

const norm = (id) => String(id || '').trim().toLowerCase().replace(/:latest$/, '');
export const tokensIn = (chars) => Math.ceil(chars / CHARS_PER_TOKEN);

/** What Ollama says about a model (`model_info` of /api/show), and how big it is. */
export function noteModel(id, info = {}, bytes = null) {
  const at = (suffix) => { const v = Object.entries(info || {}).find(([k]) => k.endsWith(suffix))?.[1]; return Array.isArray(v) ? Math.max(...v) : Number(v) || null; };
  const was = known.get(norm(id)) ?? {};
  const layers = at('.block_count'), heads = at('.attention.head_count');
  const width = at('.attention.key_length') ?? (heads ? at('.embedding_length') / heads : null);
  const kept = at('.attention.head_count_kv') ?? heads;
  known.set(norm(id), {
    max: at('.context_length') ?? was.max ?? null,
    perToken: layers && width && kept ? layers * kept * width * 2 * 2 : was.perToken ?? null, // a key and a value, two bytes each
    weights: bytes ?? was.weights ?? null,
  });
}

/** The sizes chosen by hand, one for each model: they are used as they are. */
export function setChosenContexts(sizes = {}) {
  chosen = Object.fromEntries(Object.entries(sizes || {}).filter(([, n]) => Number(n) > 0).map(([id, n]) => [norm(id), Number(n)]));
  grown.clear();
}

/** The largest size this machine can hold for that model, or null when it cannot be worked out. */
export function largestFor(id, memory = os.totalmem()) {
  const m = known.get(norm(id));
  if (!m?.max || !m.perToken || !m.weights) return null;
  const room = memory * MEMORY_SHARE - m.weights;
  return Math.min(m.max, Math.max(0, Math.floor(room / m.perToken)));
}

/** The size a model starts with: the one asked for, or the usual one if it can read that much. */
export function usualContext(id) {
  const key = norm(id);
  const max = known.get(key)?.max ?? Infinity;
  return Math.min(chosen[key] ?? ollama.numCtx, max);
}

/** The size for a prompt of `chars` characters. Larger than usual only if it is needed, the model can and it fits. */
export function contextFor(id, chars, answer = 0) {
  const key = norm(id);
  const size = Math.max(usualContext(id), grown.get(key) ?? 0);
  const need = tokensIn(chars) + Math.min(answer, size / 4) + MARGIN;
  if (need <= size || chosen[key]) return size;
  const most = largestFor(id);
  if (!most || most <= size) return size;
  const next = Math.min(most, STEPS.find((n) => n >= need) ?? most);
  if (next > size) grown.set(key, next);
  return Math.max(size, next);
}

/** What is known about a model, for the page that shows it. */
export function contextInfo(id) {
  const key = norm(id);
  return { max: known.get(key)?.max ?? null, uses: Math.max(usualContext(id), grown.get(key) ?? 0), chosen: chosen[key] ?? null, fits: largestFor(id) };
}

/** How many characters of the conversation fit, once the instructions and the answer have their place. */
export function roomForTalk(id, fixedChars, answer) {
  const reads = Math.max(usualContext(id), grown.get(norm(id)) ?? 0);
  const chars = (reads - Math.min(answer, reads / 4) - MARGIN) * CHARS_PER_TOKEN - fixedChars;
  return Math.round(Math.min(120_000, Math.max(12_000, chars)));
}

/**
 * What a model of the other service reads at once, when that is known. Under a name of its own: the same model may be
 * on both servers, with two different sizes.
 */
const there = (name) => `there:${norm(name)}`;
export const readsRemotely = (name) => known.get(there(name))?.max ?? null;
export const noteRemote = (name, tokens) => { if (tokens > 0) known.set(there(name), { max: Number(tokens) }); };

/**
 * What an answer shows about a service that does not say its size. A guess never takes the place of what the service
 * declares, is one of the sizes a server is started with, and goes when an answer shows that more was read.
 */
const USUAL_SIZES = [2048, 4096, 8192, 16_384];
const sizeNear = (read) => USUAL_SIZES.find((n) => read <= n && read > n * 0.95) ?? null;
export function readLess(name, read, sent) {
  const was = known.get(there(name));
  if (was?.guessed && read > was.max) known.delete(there(name));
  const size = sizeNear(read);
  const less = sent > 1500 && (read < sent * 0.4 || (read < sent * 0.85 && size != null));
  if (less && size && !was) known.set(there(name), { max: size, guessed: true });
  return less;
}

/** Characters of a text it can read whole, next to `fixedChars` of the rest: what it reads when it has grown as far as it may. */
export function roomForWhole(id, fixedChars = 0, answer = 16_384) {
  const key = norm(id);
  return roomIn(Math.max(usualContext(id), chosen[key] ? 0 : largestFor(id) ?? 0), fixedChars, answer);
}
export function roomIn(reads, fixedChars = 0, answer = 16_384) {
  return Math.floor((reads - Math.min(answer, reads / 4) - MARGIN) * CHARS_PER_TOKEN - fixedChars);
}

const PICTURE = 4000; // about what one weighs once the model has read it, in characters
const size = (m) => String(m.content || '').length + (m.images?.length || 0) * PICTURE;
/**
 * A prompt that does not fit loses its middle, never its beginning: the longest message that is not an instruction is
 * shortened, and says so. Left alone, Ollama would drop the instructions instead.
 */
export function squeeze(messages, contextTokens, answer, tooling = 0) {
  const most = Math.floor(Math.max(4000, (contextTokens - Math.min(answer, contextTokens / 4) - MARGIN) * CHARS_PER_TOKEN - tooling));
  let over = messages.reduce((n, m) => n + size(m), 0) - most;
  if (over <= 0) return messages;
  const out = messages.map((m) => ({ ...m }));
  for (const role of [(m) => m.role !== 'system', () => true]) {
    for (const m of out.filter(role).sort((a, b) => size(b) - size(a))) {
      if (over <= 0) return out;
      const text = String(m.content || '');
      const keep = Math.max(1000, text.length - over - 120);
      if (keep >= text.length) continue;
      const left = text.length - keep;
      m.content = `${text.slice(0, Math.ceil(keep * 0.7))}\n[… ${left} characters left out: this is all the model can read at once …]\n${text.slice(-Math.floor(keep * 0.3))}`;
      over -= text.length - m.content.length;
    }
  }
  return out;
}

/** What is left for the answer once the prompt has been read: past that, the beginning of the prompt would be lost. */
export function roomToAnswer(messages, contextTokens, answer, tooling = 0) {
  const read = tokensIn(messages.reduce((n, m) => n + size(m), tooling));
  return Math.max(512, Math.min(answer, Math.floor(contextTokens - read - MARGIN)));
}

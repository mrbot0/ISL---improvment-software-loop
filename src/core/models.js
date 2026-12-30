import { whyNoAnswer } from './unreachable.js';
import { chat } from '../ollama.js';
import { classifyHost, noteRemoteModels, remoteHostOf } from './egress.js';
import { contextInfo, noteModel, noteRemote, setChosenContexts } from './modelContext.js';
import { idFor, placeOf, remoteByDefault } from './modelPlace.js';
import { approver, isApproved, mustBeApproved } from './modelCatalogue.js';
import { emit } from '../bus.js';
import { getSetting, setSetting } from '../db.js';
import { ollama, llm, knowWhatIsThere, setModelOverrides, SUGGESTED_MODEL, writtenModel, ROLE_KEYS } from '../config.js';
import { bestOf, same } from './usableModels.js';
import { log } from '../logger.js';

/**
 * MODEL & LLM REGISTRY — pick the brain from the UI, not from env vars.
 *
 * Until now the model for each phase was fixed at boot by environment variables, so changing the
 * planner's model meant editing `.env` and restarting. This makes them first-class settings:
 *
 *   - `detectModels()` probes what is ACTUALLY available (Ollama's installed models, plus any
 *     OpenAI-compatible endpoint that is configured) and reports size, family and whether a model
 *     can embed — so the operator picks from reality instead of typing a name and hoping.
 *   - `getModelConfig()` / `setModelConfig()` persist the choice per ROLE (implement, review,
 *     security, plan, research) plus the chat and embedding models.
 *   - `applyModelConfig()` pushes the saved choice into `config.js`'s live bindings, so a change
 *     takes effect on the NEXT llm call — no restart.
 *
 * Precedence is explicit and shown in the UI: saved setting → environment variable → default. The one that wins must
 * also be installed: when it is not, the strongest that is takes its place until it comes back (`inForce`).
 */

const lg = log.for('models');

/** Names that are embedding-only models (they cannot chat). Used to keep the UI honest. */
const EMBED_HINT = /(embed|bge|gte|minilm|e5-|nomic-embed)/i;

/** "14B" → 14, "7.6B" → 7.6, "800M" → 0.8. Null when Ollama did not report one. */
function parseParams(s) {
  const m = /^([\d.]+)\s*([BbMm])/.exec(String(s || '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return /[Mm]/.test(m[2]) ? Math.round((n / 1000) * 100) / 100 : n;
}

/**
 * What a model can DO — call tools, reason, see images — and how much it can read. Ollama only says it
 * per model, so the answer is kept until the model is pulled again. Unknown stays null: a server too
 * old to report capabilities must not make every model look unable to work.
 */
const _caps = new Map();
async function capabilitiesOf(m) {
  const key = `${m.name}@${m.modified_at || ''}`;
  if (_caps.has(key)) return _caps.get(key);
  const unknown = { tools: null, thinking: null, vision: null, contextLength: null };
  try {
    const res = await fetch(`${ollama.host}/api/show`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: m.name }), signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return unknown;
    const j = await res.json();
    noteModel(m.name, j.model_info, m.size);
    const ctx = Object.entries(j.model_info || {}).find(([k]) => k.endsWith('.context_length'));
    const has = (c) => (Array.isArray(j.capabilities) ? j.capabilities.includes(c) : null);
    const caps = { tools: has('tools'), thinking: has('thinking'), vision: has('vision'), contextLength: Number(ctx?.[1]) || null };
    _caps.set(key, caps);
    return caps;
  } catch {
    return unknown;
  }
}

/** Ask Ollama what is installed. */
async function detectOllama() {
  const out = { ok: false, host: ollama.host, models: [], error: null };
  try {
    const res = await fetch(`${ollama.host}/api/tags`, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) { out.error = `HTTP ${res.status}`; return out; }
    const j = await res.json();
    out.ok = true;
    out.models = await Promise.all((j.models || []).map(async (m) => {
      const d = m.details || {};
      return {
        ...(await capabilitiesOf(m)),
        // Listed next to the local ones, but every prompt goes to somebody else's computer.
        remote: !!(m.remote_host || m.remote_model) || !!remoteHostOf(m.name),
        remoteHost: m.remote_host || remoteHostOf(m.name),
        id: idFor(m.name, false),
        provider: 'ollama',
        sizeGB: m.size ? Math.round((m.size / 1e9) * 10) / 10 : null,
        family: d.family || d.families?.[0] || null,
        params: d.parameter_size || null,
        // The parameter count as a NUMBER, for ranking. Ollama reports it as a string ("14B",
        // "7.6B"), which sorts lexicographically into nonsense — "7.6B" above "14B".
        paramsB: parseParams(d.parameter_size),
        quant: d.quantization_level || null,
        // When this model was last pulled or updated. Kept because "the best local models" is only
        // answerable with it: a model nobody has refreshed in a year is not a current one.
        modifiedAt: m.modified_at || null,
        embedding: EMBED_HINT.test(m.name),
        chat: !EMBED_HINT.test(m.name),
      };
    }));
  } catch (e) {
    out.error = whyNoAnswer(e);
  }
  return out;
}

/** Ask an OpenAI-compatible endpoint what it serves (only when one is configured). */
async function detectOpenAICompat() {
  if (!llm.baseUrl) return null;
  const out = { ok: false, baseUrl: llm.baseUrl, models: [], error: null };
  try {
    const res = await fetch(`${llm.baseUrl}/models`, {
      headers: llm.apiKey ? { authorization: `Bearer ${llm.apiKey}` } : {},
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) { out.error = `HTTP ${res.status}`; return out; }
    const j = await res.json();
    out.ok = true;
    const elsewhere = classifyHost(llm.baseUrl);
    const reads = (m) => Number(m.context_length || m.context_window || m.max_model_len) || null;
    out.models = (j.data || j.models || []).slice(0, 100).map((m) => ({
      id: idFor(m.id || m.name, true),
      remote: elsewhere.destination === 'remote',
      remoteHost: elsewhere.destination === 'remote' ? elsewhere.host : null,
      contextLength: reads(m),
      provider: 'openai-compat',
      sizeGB: null,
      family: m.owned_by || null,
      params: null,
      quant: null,
      embedding: EMBED_HINT.test(m.id || m.name || ''),
      chat: !EMBED_HINT.test(m.id || m.name || ''),
    }));
    for (const m of out.models) noteRemote(placeOf(m.id).name, m.contextLength);
  } catch (e) {
    out.error = whyNoAnswer(e);
  }
  return out;
}

/** Which models are currently LOADED in Ollama (warm = fast first token). */
async function loadedModels() {
  try {
    const res = await fetch(`${ollama.host}/api/ps`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return [];
    const j = await res.json();
    return (j.models || []).map((m) => ({ id: m.name, vramGB: m.size_vram ? Math.round((m.size_vram / 1e9) * 10) / 10 : null }));
  } catch {
    return [];
  }
}

// Detection touches the network, so the last result is cached and refreshed on demand.
let _cache = null;
export const getDetected = () => _cache;
/** The same, with how much each model is read into: it changes while ISL runs. */
export const detectedWithContext = () => {
  const approved = approver();
  return _cache && { ..._cache, models: _cache.models.map((m) => ({ ...m, approved: approved(placeOf(m.id).name), ...(m.provider === 'ollama' && m.chat ? { context: contextInfo(placeOf(m.id).name) } : {}) })) };
};

/** Probe every configured backend for available models. */
export async function detectModels() {
  const [ollamaRes, compat, loaded] = await Promise.all([detectOllama(), detectOpenAICompat(), loadedModels()]);
  const loadedIds = new Set(loaded.map((l) => l.id));
  const models = [
    ...ollamaRes.models.map((m) => ({ ...m, loaded: loadedIds.has(placeOf(m.id).name), vramGB: loaded.find((l) => l.id === placeOf(m.id).name)?.vramGB ?? null })),
    ...(compat?.models || []),
  ];
  _cache = {
    detectedAt: Date.now(),
    providers: {
      ollama: { ok: ollamaRes.ok, host: ollamaRes.host, error: ollamaRes.error, count: ollamaRes.models.length },
      openaiCompat: compat ? { ok: compat.ok, baseUrl: compat.baseUrl, error: compat.error, count: compat.models.length } : null,
    },
    activeProvider: remoteByDefault() ? llm.provider : 'ollama',
    models,
    chatModels: models.filter((m) => m.chat).map((m) => m.id),
    embedModels: models.filter((m) => m.embedding).map((m) => m.id),
  };
  if (ollamaRes.ok) noteRemoteModels(ollamaRes.models.map((m) => ({ ...m, id: placeOf(m.id).name })));
  emit('models.detected', { chat: _cache.chatModels.length, embed: _cache.embedModels.length });
  lg.info(`detected ${models.length} model(s) — ${_cache.chatModels.length} chat, ${_cache.embedModels.length} embedding`);
  sayWhoStandsIn();
  return _cache;
}

/* ------------------------------ what is there ------------------------------ */

/**
 * Is this model installed? `null` when nobody can say: Ollama has not been asked or does not answer, or the model is
 * somebody else's. Silence is not absence, and a model that runs elsewhere is a choice nothing here takes the place of.
 */
function installed(id) {
  const { remote, name } = placeOf(id);
  if (!id || remote || remoteHostOf(name) || !_cache?.providers.ollama.ok) return null;
  return _cache.models.some((m) => m.provider === 'ollama' && same(placeOf(m.id).name, name));
}

let _best = null;
/** The model to ask when this one is written: itself or, when it is not installed, the strongest there is on this computer. */
function standIn(id) {
  if (installed(id) !== false) return id;
  _best = bestOf(_cache.models, { last: _best })?.id ?? null;
  return _best ?? id;
}
knowWhatIsThere({ standIn, look: detectModels });

/**
 * The model that works for a use now, and why it is that one.
 * @returns {{model:string, from:'setting'|'env'|'default'|'installed', missing:string|null}} `installed`: nobody chose, and it
 *   is the strongest there is. `missing`: the one that was chosen and is not there; with nothing in its place, `model`
 *   is the same one, or '' for the search by meaning, which goes by words.
 */
export function inForce(use) {
  const { model, from } = writtenModel(use);
  if (installed(model) !== false) return { model, from, missing: null };
  if (use === 'embed') return { model: '', from, missing: model };
  const now = standIn(model);
  return model === SUGGESTED_MODEL && now !== model && from === 'default' ? { model: now, from: 'installed', missing: null } : { model: now, from, missing: model };
}

let _said = '';
/** In the log, once for each change: a model that is not there is a thing to put right, and nothing stops because of it. */
function sayWhoStandsIn() {
  const out = [...new Set(['default', 'chat', ...ROLE_KEYS].map(inForce).filter((m) => m.missing && m.missing !== m.model).map((m) => `${m.missing} is not installed: ${m.model} works in its place`))];
  if (out.join() !== _said) for (const line of out) lg.warn(line);
  _said = out.join();
}

/* ------------------------------- selection -------------------------------- */

const EMPTY = { chat: '', embed: '', roles: {}, contexts: {} };

/** The operator's saved model choice (empty string = "use the default"). */
export function getModelConfig() {
  const s = getSetting('modelConfig', null) || {};
  const roles = {};
  for (const r of ROLE_KEYS) roles[r] = typeof s.roles?.[r] === 'string' ? s.roles[r] : '';
  return {
    default: typeof s.default === 'string' ? s.default : '',
    chat: typeof s.chat === 'string' ? s.chat : '',
    embed: typeof s.embed === 'string' ? s.embed : '',
    roles,
    contexts: Object.fromEntries(Object.entries(s.contexts || {}).filter(([, n]) => Number(n) > 0)),
  };
}

export function setModelConfig(patch = {}) {
  for (const id of [patch.default, patch.chat, patch.embed, ...Object.values(patch.roles || {})]) if (id) mustBeApproved(placeOf(String(id)).name);
  const cur = getModelConfig();
  const next = {
    default: patch.default != null ? String(patch.default) : cur.default,
    chat: patch.chat != null ? String(patch.chat) : cur.chat,
    embed: patch.embed != null ? String(patch.embed) : cur.embed,
    roles: { ...cur.roles },
    contexts: { ...cur.contexts },
  };
  for (const [id, n] of Object.entries(patch.contexts || {})) {
    if (n === null || n === '') { delete next.contexts[id]; continue; }
    const size = Math.round(Number(n));
    if (!(size >= 2048 && size <= 1_048_576)) throw Object.assign(new Error('the size of what a model reads goes from 2048 to 1048576 tokens'), { status: 400 });
    next.contexts[id] = size;
  }
  for (const r of ROLE_KEYS) if (patch.roles?.[r] != null) next.roles[r] = String(patch.roles[r]);
  setSetting('modelConfig', next);
  applyModelConfig();
  return getModelConfig();
}

export function resetModelConfig() {
  setSetting('modelConfig', EMPTY);
  applyModelConfig();
  return getModelConfig();
}

/** Push the saved choice into config's live bindings so the next call uses it. */
export function applyModelConfig() {
  try {
    const c = getModelConfig();
    setModelOverrides({ default: c.default, chat: c.chat, embed: c.embed, roles: c.roles });
    setChosenContexts(Object.fromEntries(Object.entries(c.contexts).map(([id, n]) => [placeOf(id).name, n])));
  } catch (e) {
    lg.warn(`could not apply model config: ${e.message}`);
  }
}

/**
 * What is actually in force for each role, and WHY (setting / env / default) — so the Settings page
 * can show the precedence instead of a bare name.
 */
export function effectiveModels() {
  return {
    default: inForce('default'),
    chat: inForce('chat'),
    embed: inForce('embed'),
    roles: Object.fromEntries(ROLE_KEYS.map((r) => [r, inForce(r)])),
    provider: remoteByDefault() ? llm.provider : 'ollama',
  };
}

/** The models ISL would use now, and for what: a list of approved ones that leaves them out stops the work. */
export function modelsInUse() {
  const now = effectiveModels();
  const uses = new Map();
  const add = (model, what) => { if (model) uses.set(model, [...(uses.get(model) ?? []), what]); };
  add(now.default.model, 'default');
  for (const r of ROLE_KEYS) add(now.roles[r].model, r);
  add(now.chat.model, 'chat');
  add(now.embed.model, 'embed');
  return [...uses].map(([model, uses]) => ({ model, uses, approved: isApproved(placeOf(model).name) }));
}

/** Quick liveness probe for one model: can it actually answer? */
export async function testModel(id, { embedding = false } = {}) {
  const started = Date.now();
  try {
    mustBeApproved(placeOf(id).name);
    if (embedding) {
      const res = await fetch(`${ollama.host}/api/embeddings`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: placeOf(id).name, prompt: 'ping' }), signal: AbortSignal.timeout(25_000),
      });
      const j = await res.json();
      const dim = Array.isArray(j.embedding) ? j.embedding.length : 0;
      return { ok: dim > 0, ms: Date.now() - started, detail: dim ? `${dim}-dim embedding` : (j.error || 'no embedding returned') };
    }
    // The same road as every other call: where it runs, whether it may be asked, and what it costs.
    const j = await chat({ model: id, purpose: 'test', maxTokens: 512, messages: [{ role: 'user', content: 'Reply with the single word: ok' }], signal: AbortSignal.timeout(60_000) });
    const text = (j.content || '').trim();
    return { ok: !!text, ms: Date.now() - started, detail: text ? text.slice(0, 60) : 'no reply' };
  } catch (e) {
    return { ok: false, ms: Date.now() - started, detail: e.message };
  }
}

import { whyNoAnswer } from './core/unreachable.js';
import { ollama as cfg, llm, lookAgain, mayBeReplaced, standInFor } from './config.js';
import { openaiChat, retryAfter } from './openaiProvider.js';
import { guardEgress, locateModel } from './core/egress.js';
import { contextFor, readLess, readsRemotely, roomIn, roomToAnswer, squeeze, tokensIn } from './core/modelContext.js';
import { placeOf } from './core/modelPlace.js';
import { inToolCalls, textsOf, withTexts } from './core/messageTexts.js';
import { mustBeApproved } from './core/modelCatalogue.js';
import { watchRepetition } from './core/repetition.js';
import { recordUsage, withinBudget } from './core/costMeter.js';
import { pulse } from './bus.js';
import { log } from './logger.js';

export class OllamaError extends Error {}
/** The model went round in circles: another try may go better, the same one again does not. */
export class RepeatsItself extends OllamaError {}
/** Asked to read the whole of something, and it is more than the model reads at once. */
export class DoesNotFit extends OllamaError {
  name = 'DoesNotFit';
}

/**
 * Is this failure worth trying again?
 *
 * Measured across every task ever run, **96 of them died on `fetch failed`** — the model server
 * briefly unreachable while it reloaded a model, restarted, or lost a socket. There was no retry at
 * all, so a hiccup measured in seconds threw away an hour of an agent's work.
 *
 * The list is deliberately narrow. Three things must NEVER be retried, and each for its own reason:
 *   - an **abort** is the operator (or the watchdog) saying stop; retrying overrides a human;
 *   - an **egress denial** is a policy refusal, and retrying a refusal until it succeeds is exactly
 *     how a boundary control becomes decorative;
 *   - a **4xx** is a bad request — a malformed prompt or an unknown model does not improve on the
 *     second attempt, it just costs another one.
 */
/**
 * The whole error, cause chain included.
 *
 * `fetch` reports a connection that died mid-response as a bare `TypeError: terminated`, and puts
 * the reason one level down in `err.cause` — `SocketError: other side closed`. Reading only
 * `err.message` therefore misses exactly the failure that matters most here, which is why a pattern
 * list that already contained "other side closed" never matched a single one of them.
 */
function errorText(err, depth = 4) {
  const parts = [];
  let e = err;
  while (e && depth-- > 0) {
    parts.push(String(e.message || e), String(e.code || ''), String(e.name || ''));
    e = e.cause;
  }
  return parts.filter(Boolean).join(' | ');
}

/** Would the same call work if it were made again later? The model server went away; nobody is at fault. */
export function isTransient(err) {
  if (!err) return false;
  if (err.name === 'AbortError' || err.name === 'EgressDenied' || err.name === 'ModelNotApproved' || err instanceof RepeatsItself) return false;
  const msg = errorText(err);
  // A server-side 5xx is transient; a 4xx is our fault and will repeat.
  const status = msg.match(/→\s*(\d{3})/)?.[1];
  if (status) return status.startsWith('5') || status === '408' || (status === '429' && !/insufficient_quota|billing/i.test(msg));
  // `terminated` is undici's word for a response that stopped arriving — the signature of a model
  // server restarting in the middle of a long generation.
  return /fetch failed|terminated|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EPIPE|socket hang up|network|premature close|other side closed/i.test(msg);
}

/** Models that answered "does not support thinking", so the question is asked once per process. */
const cannotThink = new Set();
/** Models whose server refused a JSON Schema for the answer. */
const cannotFormat = new Set();

export const RETRY_DELAYS_MS = [500, 2000, 5000]; // three retries, ~7.5s total — a model reload fits inside
/** "Too many requests" is about time: a service that says how long to wait is believed, up to a minute. */
const BUSY_DELAYS_MS = [2000, 10_000, 30_000];
const isBusy = (err) => /→\s*429/.test(errorText(err));
const waitBefore = (err, attempt) => (isBusy(err) ? Math.min(60_000, err.retryAfterMs ?? BUSY_DELAYS_MS[attempt]) : RETRY_DELAYS_MS[attempt]);
const pause = (ms, signal) => new Promise((resolve, reject) => {
  const stop = () => { clearTimeout(t); reject(new OllamaError('aborted')); };
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});

/** The longest answer, reasoning included. Without a limit a model that goes round in circles writes for hours. */
const MAX_ANSWER_TOKENS = Math.max(256, Number.parseInt(process.env.ISL_MAX_ANSWER_TOKENS, 10) || 16_384);
export const answerLimit = (asked) => Math.min(MAX_ANSWER_TOKENS, asked ?? MAX_ANSWER_TOKENS);

async function post(pathname, body, signal) {
  let lastErr;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (signal?.aborted) throw new OllamaError('aborted');
    try {
      const res = await fetch(`${cfg.host}${pathname}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      if (!res.ok) {
        throw Object.assign(new OllamaError(`Ollama ${pathname} → ${res.status}: ${(await res.text()).slice(0, 500)}`), { retryAfterMs: retryAfter(res) });
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt === RETRY_DELAYS_MS.length || !isTransient(err) || isBusy(err)) throw err; // too many requests: who asked for the turn waits longer
      const wait = RETRY_DELAYS_MS[attempt];
      log.warn('ollama', `${pathname} failed (${String(err.message || err).slice(0, 90)}) — retrying in ${wait}ms (${attempt + 1}/${RETRY_DELAYS_MS.length})`);
      await pause(wait, signal);
    }
  }
  throw lastErr;
}

export async function health() {
  try {
    const res = await fetch(`${cfg.host}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const { models = [] } = await res.json();
    const names = models.map((m) => m.name);
    return {
      ok: true,
      models: names,
      modelReady: names.includes(cfg.model),
      model: cfg.model,
      chatModel: cfg.chatModel,
      host: cfg.host,
    };
  } catch (err) {
    return { ok: false, error: whyNoAnswer(err), host: cfg.host };
  }
}

/**
 * Streaming chat with tool support.
 *
 * Ollama emits NDJSON. Deltas arrive on `message.content` (answer) and
 * `message.thinking` (reasoning trace — qwen3.6 is a hybrid reasoner).
 * Tool calls arrive fully-formed on `message.tool_calls`, so we accumulate
 * them rather than trying to parse partial JSON.
 *
 * @param {object}   opts
 * @param {Array}    opts.messages
 * @param {Array}    [opts.tools]
 * @param {string}   [opts.model]
 * @param {boolean}  [opts.think]      expose the reasoning trace
 * @param {number}   [opts.maxTokens]  the longest answer, reasoning included
 * @param {boolean}  [opts.whole]      refuse (`DoesNotFit`) rather than shorten a prompt that is longer than the model reads
 * @param {function} [opts.onToken]    (text, kind) => void, kind = 'content'|'thinking'
 * @param {AbortSignal} [opts.signal]
 * @returns {Promise<{content: string, thinking: string, toolCalls: Array, cut: boolean}>} `cut`: the answer reached its limit
 */
export async function chat(asked) {
  const model = asked.model ?? cfg.model;
  try {
    return await turn({ ...asked, model });
  } catch (err) {
    if (placeOf(model).remote || !isNotThere(err)) throw err;
    // Nobody had looked yet, or it was removed since: look now, and ask the one that takes its place. Nothing was said yet.
    await lookAgain();
    // Who judges a change must be known by name, and an agent works only with the models it was given: they stop here.
    if (JUDGES.has(asked.purpose) || !mayBeReplaced(model)) throw new OllamaError(`The model ${model} is not installed, and no other may take its place here: choose one from the Models page`);
    const other = standInFor(model);
    if (other === model) throw new OllamaError(`The model ${model} is not installed, and there is no other to use: install one from the Models page`);
    log.warn('ollama', `${model} is not installed: asked ${other} instead`);
    return turn({ ...asked, model: other });
  }
}
const JUDGES = new Set(['review', 'security']);
const isNotThere = (err) => /→ 404\b.*\bnot found\b/i.test(errorText(err));

async function turn({
  messages,
  tools,
  model = cfg.model,
  think = false,
  temperature = 0.3,
  maxTokens = null,
  purpose = 'chat',
  schema = null,
  whole = false,
  onToken,
  signal,
}) {
  /*
   * THE EGRESS CHOKE POINT.
   *
   * Every prompt ISL sends to any model passes through this line. The policy decides whether the destination is
   * permitted, credentials and protected files are stripped, and the call is recorded in a tamper-evident ledger
   * BEFORE the first byte leaves. A denial throws, so a policy change stops the loop rather than being ignored.
   *
   * It sits here, ahead of the choice between the two servers, so that neither can be reached without it.
   */
  withinBudget(purpose);
  const { remote, name } = placeOf(model);
  mustBeApproved(name);
  if (!remote) await locateModel(name, (body) => post('/api/show', body, signal));
  const provider = remote ? 'openai-compatible' : 'ollama';
  const answer = answerLimit(maxTokens);
  const tooling = tools?.length ? JSON.stringify(tools).length : 0; // they are read with the rest
  const length = messages.reduce((n, m) => n + String(m.content ?? '').length + (m.images?.length || 0) * 4000, tooling);
  const numCtx = remote ? readsRemotely(name) : contextFor(name, length, answer);
  const readable = remote ? messages : squeeze(messages, numCtx, answer, tooling);
  // Who judges a text must have read it: a part left out could be the one that is wrong.
  if (whole && (readable !== messages || (remote && numCtx && roomIn(numCtx, length, answer) < 0))) throw new DoesNotFit(`${name} reads ${numCtx} tokens at once, and this is longer`);
  if (readable !== messages) log.warn('ollama', `a prompt for ${name} was longer than the ${numCtx} tokens it reads: its longest text was shortened`);
  const guarded = guardEgress({
    purpose,
    provider,
    model: name,
    url: remote ? llm.baseUrl : cfg.host,
    parts: textsOf(readable),
  });
  // A picture is not text: nothing here can say what is in it, so it never leaves this machine.
  const safeMessages = withTexts(readable, guarded.parts).map(({ images, ...m }) => ({ ...m, ...(images && guarded.destination === 'local' ? { images } : {}) }));

  // What the call cost, whoever answered: failed ones too, because they are paid all the same.
  const meterStart = Date.now();
  const meter = (u, failed) => recordUsage({
    purpose, provider, model: name,
    promptTokens: u?.promptTokens || 0, evalTokens: u?.evalTokens || 0,
    ms: Date.now() - meterStart, failed,
  });

  /*
   * THE WHOLE TURN IS RETRYABLE, NOT JUST THE HANDSHAKE.
   *
   * `post()` protects only the request. The answer is read as it is written, and a server that drops half-way throws
   * from there: over 120 runs, 120 of 148 failed tasks were exactly that. Running a turn again is safe: tool calls are
   * handed over only when the turn COMPLETES, so one that died has applied nothing, and what it had written is thrown
   * away. The only visible cost is that the reasoning already shown appears twice.
   */
  let content = '';
  let thinking = '';
  let toolCalls = [];
  let cut = false;
  let usage = { promptTokens: 0, evalTokens: 0 };

  // What was used by the turns that did not end well counts too, and so does an answer whose service does not say how
  // much it took: both are estimated from the text. A limit on spending that a broken line gets round is not a limit.
  const lost = { promptTokens: 0, evalTokens: 0 };
  let taken = false; // the model has taken this turn: from here on it costs
  let heard = 0; // characters it has written in this turn
  const sent = tokensIn(safeMessages.reduce((n, m) => n + m.content.length, tooling));
  const estimate = () => ({ promptTokens: taken ? sent : 0, evalTokens: tokensIn(heard) });
  // What was hidden from a model outside comes back while it writes, too.
  const shown = onToken && guarded.hidden?.restoreInPieces(onToken);
  const hear = (text, kind) => { taken = true; heard += text.length; pulse(); if (shown) shown.add(text, kind); else onToken?.(text, kind); };
  const add = (u) => { lost.promptTokens += u.promptTokens; lost.evalTokens += u.evalTokens; };

  let reason = think && !cannotThink.has(name);
  let format = schema && !cannotFormat.has(name) ? schema : null;
  let circles = 0; // times it went round in circles
  const watch = () => {
    const kinds = { content: watchRepetition(), thinking: watchRepetition() };
    return (kind, text) => {
      const piece = kinds[kind](text);
      if (piece !== null) throw new RepeatsItself(`${name} kept repeating the same text (${JSON.stringify(piece.slice(0, 40))}…) and was stopped`);
    };
  };
  const warmth = () => Math.min(1, temperature + circles * 0.4); // a little less predictable, to come out of the circle

  const attemptTurn = async () => {
    taken = false;
    heard = 0;
    shown?.forget();
    usage = { promptTokens: 0, evalTokens: 0 };
    if (remote) {
      ({ content, thinking, toolCalls, cut, usage } = await openaiChat({
        messages: safeMessages, tools, model: name, temperature: warmth(), maxTokens: answer, schema, onToken: hear, onTaken: () => { taken = true; }, signal, watch: watch(),
      }));
      return;
    }
    const res = await post(
      '/api/chat',
      {
        model: name,
        messages: safeMessages,
        stream: true,
        think: reason,
        keep_alive: cfg.keepAlive,
        ...(tools?.length ? { tools } : {}),
        ...(format ? { format } : {}),
        ...(whole ? { truncate: false } : {}), // longer than it reads after all: an error, not the end of the text alone
        options: { temperature: warmth(), num_ctx: numCtx, num_predict: roomToAnswer(safeMessages, numCtx, answer, tooling), ...(circles ? { repeat_penalty: 1.2 } : {}) },
      },
      signal,
    );
    // Reset per attempt: a half-answer from a dropped stream must not be glued to the next one.
    taken = true;
    content = '';
    thinking = '';
    toolCalls = [];
    cut = false;
    await consumeStream(res, watch());
  };

  try {
    for (let attempt = 0; ; attempt++) {
      if (signal?.aborted) throw new OllamaError('aborted');
      try {
        await attemptTurn();
        break;
      } catch (err) {
        add(estimate());
        // The first question to a model tells whether it can reason, or answer in a given shape: then it is not asked again.
        if (reason && /does not support thinking/i.test(String(err?.message))) {
          cannotThink.add(name);
          reason = false;
          attempt--;
          continue;
        }
        if (!remote && format && /\b(?:format|schema|grammar)\b/i.test(String(err?.message))) {
          cannotFormat.add(name);
          format = null;
          attempt--;
          continue;
        }
        if (err instanceof RepeatsItself && !circles++) {
          log.warn('ollama', `${err.message}: asking once more`);
          continue;
        }
        if (attempt >= RETRY_DELAYS_MS.length || !isTransient(err)) throw err;
        const wait = waitBefore(err, attempt);
        log.warn('ollama', `generation dropped (${String(err.message || err).slice(0, 90)}) — retrying the whole turn in ${wait}ms (${attempt + 1}/${RETRY_DELAYS_MS.length})`);
        await pause(wait, signal);
      }
    }
  } catch (err) {
    meter(lost, true);
    throw err;
  }

  const read = usage.promptTokens;
  add(read || usage.evalTokens ? usage : estimate());
  usage = lost;
  meter(usage, false);
  // Some services shorten what is too long without a word. The number of tokens they read gives it away.
  if (remote && read && readLess(name, read, sent) && whole) throw new DoesNotFit(`${name} read only a part of it: ${read} tokens of about ${sent}`);
  shown?.end();
  const { hidden } = guarded;
  if (hidden) return { content: hidden.restore(content), thinking: hidden.restore(thinking), toolCalls: inToolCalls(toolCalls, hidden.restoreAll), usage, cut };
  return { content, thinking, toolCalls, usage, cut };

  async function consumeStream(res, check) {
  let buffer = '';

  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    // NDJSON: a complete message per line; the tail may be a partial line.
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;

      let evt;
      try {
        evt = JSON.parse(line);
      } catch {
        continue; // Ollama never splits a JSON object across lines
      }
      if (evt.error) throw new OllamaError(evt.error);

      const msg = evt.message;
      if (!msg) continue;

      if (msg.thinking) {
        thinking += msg.thinking;
        hear(msg.thinking, 'thinking');
        check('thinking', thinking);
      }
      if (msg.content) {
        content += msg.content;
        hear(msg.content, 'content');
        check('content', content);
      }
      if (msg.tool_calls?.length) toolCalls.push(...msg.tool_calls);

      // The final chunk (done:true) carries token accounting for the whole turn.
      if (evt.done) {
        usage.promptTokens = evt.prompt_eval_count || 0;
        usage.evalTokens = evt.eval_count || 0;
        cut = evt.done_reason === 'length';
      }
    }
  }
  }
}

/**
 * Ollama returns tool arguments as an object, but some builds hand back a
 * JSON string. Normalise so callers never have to care.
 */
export function toolArgs(call) {
  const raw = call?.function?.arguments;
  if (raw && typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return {};
    }
  }
  return {};
}

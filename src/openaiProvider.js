import { llm } from './config.js';

/**
 * A model server that speaks the OpenAI `/chat/completions` protocol, as almost all of them do: OpenAI, OpenRouter,
 * Groq, Together, vLLM, LM Studio, and Ollama's own `/v1`. It returns the same shape as `chat()` in ollama.js, which is
 * the only caller: who asks for a model does not have to know where it runs (core/modelPlace.js decides that).
 */

/** Providers and models that refused a JSON Schema for the answer. */
const cannotFormat = new Set();
/** Those that want the limit of the answer under its newer name. */
const newerLimit = new Set();

/** How long a service asks to wait, in milliseconds. */
export function retryAfter(res) {
  const said = res.headers?.get?.('retry-after');
  if (!said) return null;
  const ms = Number.isFinite(Number(said)) ? Number(said) * 1000 : Date.parse(said) - Date.now();
  return ms > 0 ? ms : null;
}

export async function openaiChat({ messages, tools, model, temperature = 0.3, maxTokens = null, schema = null, onToken, onTaken, signal, watch = () => {} }) {
  if (!llm.baseUrl) throw new Error('ISL_LLM_BASE_URL is not set for the configured LLM provider');

  const formatKey = `${llm.baseUrl} ${model}`;
  const format = schema && !cannotFormat.has(formatKey);
  const res = await fetch(`${llm.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(llm.apiKey ? { authorization: `Bearer ${llm.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages: normaliseMessages(messages),
      stream: true,
      stream_options: { include_usage: true },
      temperature,
      ...(maxTokens ? { [newerLimit.has(formatKey) ? 'max_completion_tokens' : 'max_tokens']: maxTokens } : {}),
      ...(tools?.length ? { tools, tool_choice: 'auto' } : {}),
      ...(format ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', schema } } } : {}),
    }),
    signal,
  });
  // Not every gateway knows schemas. The prompt asks for the same shape in words, so go on without.
  if (!res.ok) {
    const why = (await res.text()).slice(0, 400);
    const again = (without = {}) => openaiChat({ messages, tools, model, temperature, maxTokens, schema, onToken, onTaken, signal, watch, ...without });
    if (res.status === 400 || res.status === 422) {
      if (format && /response_format|json_schema|schema/i.test(why)) { cannotFormat.add(formatKey); return again(); }
      if (maxTokens && !newerLimit.has(formatKey) && /max_completion_tokens/i.test(why)) { newerLimit.add(formatKey); return again(); }
      if (maxTokens && /max_(?:completion_)?tokens/i.test(why)) return again({ maxTokens: null }); // more than this model allows: its own limit will do
    }
    throw Object.assign(new Error(`LLM provider ${llm.provider} → ${res.status}: ${why}`), { retryAfterMs: retryAfter(res) });
  }

  onTaken?.();
  let content = '';
  let thinking = '';
  let cut = false;
  const toolAcc = new Map(); // index -> { id, function:{name,arguments} }
  const usage = { promptTokens: 0, evalTokens: 0 };
  let buffer = '';
  const decoder = new TextDecoder();

  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line || !line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let evt;
      try { evt = JSON.parse(data); } catch { continue; }
      if (evt.usage) {
        usage.promptTokens = evt.usage.prompt_tokens || usage.promptTokens;
        usage.evalTokens = evt.usage.completion_tokens || usage.evalTokens;
      }
      if (evt.error) throw new Error(`LLM provider ${llm.provider}: ${evt.error.message || JSON.stringify(evt.error).slice(0, 300)}`);
      if (evt.choices?.[0]?.finish_reason === 'length') cut = true;
      const delta = evt.choices?.[0]?.delta;
      if (!delta) continue;
      const reasoning = delta.reasoning_content ?? delta.reasoning;
      if (typeof reasoning === 'string' && reasoning) {
        thinking += reasoning;
        onToken?.(reasoning, 'thinking');
        watch('thinking', thinking);
      }
      if (delta.content) {
        content += delta.content;
        onToken?.(delta.content, 'content');
        watch('content', content);
      }
      // Tool-call deltas arrive by index and accumulate their arguments string.
      for (const tc of delta.tool_calls || []) {
        const i = tc.index ?? 0;
        const acc = toolAcc.get(i) || { id: tc.id, type: 'function', function: { name: '', arguments: '' } };
        if (tc.id) acc.id = tc.id;
        if (tc.function?.name) acc.function.name = tc.function.name;
        if (tc.function?.arguments) acc.function.arguments += tc.function.arguments;
        toolAcc.set(i, acc);
      }
    }
  }

  const toolCalls = [...toolAcc.values()].filter((t) => t.function.name);
  return { content, thinking, toolCalls, usage, cut };
}

// OpenAI expects `tool` messages to carry `tool_call_id`; our internal format uses
// `tool_name`. Bridge the difference and drop fields the API rejects.
//
// The id has to be the one the model gave the call. ISL's tool messages carry only the tool's NAME, and
// sending that as the id makes strict servers refuse the whole conversation from the second turn on —
// so the ids are taken, in order, from the assistant turn each result answers.
export function normaliseMessages(messages) {
  let pending = [];
  return messages.map((m) => {
    if (m.role === 'assistant') pending = [...(m.tool_calls || [])];
    if (m.role === 'tool') {
      const i = Math.max(0, pending.findIndex((c) => c.function?.name === m.tool_name));
      const [call] = pending.splice(i, 1);
      return { role: 'tool', content: m.content, tool_call_id: m.tool_call_id || call?.id || m.tool_name || 'call' };
    }
    const out = { role: m.role, content: m.content ?? '' };
    if (m.tool_calls?.length) out.tool_calls = m.tool_calls;
    return out;
  });
}

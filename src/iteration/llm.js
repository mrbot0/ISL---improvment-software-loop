import { chat } from '../ollama.js';
import { ollama } from '../config.js';
import { languageRule } from '../core/language.js';

/** What these write ends up under someone's eyes; the others write for a program or for another agent. */
const FOR_PEOPLE = new Set(['plan', 'survey', 'research', 'review', 'security', 'workbench', 'compliance', 'reliability', 'deploy', 'summary', 'ops']);
const inLanguage = (system, purpose) => [system, FOR_PEOPLE.has(purpose) && languageRule()].filter(Boolean).join('\n\n');

/** Pull the first balanced JSON object/array out of a model response. */
function extractJson(text) {
  if (!text) return null;
  // Prefer fenced blocks.
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start === -1) return null;
  const open = candidate[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < candidate.length; i++) {
    const c = candidate[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(candidate.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * One-shot LLM call that returns parsed JSON (or null). Non-streaming intent —
 * used by planner / researcher / graders where we want the whole structured answer.
 * Returns { data, usage } so the engine can bill tokens.
 *
 * `schema` is a JSON Schema of the answer. The model server then cannot produce anything else, which is
 * worth more than asking nicely; a server that does not support it is asked in words alone.
 */
export async function llmJson({ system, user, model = ollama.model, temperature = 0.4, think = false, purpose = 'other', schema = null, signal }) {
  const messages = [];
  if (system) messages.push({ role: 'system', content: inLanguage(system, purpose) });
  messages.push({ role: 'user', content: user });
  const { content, usage } = await chat({ messages, model, think, temperature, purpose, schema, signal });
  return { data: extractJson(content), raw: content, usage };
}

/** Free-text one-shot (e.g. a grader that returns a number we regex out). */
export async function llmText({ system, user, model = ollama.model, temperature = 0.3, think = false, purpose = 'other', schema = null, whole = false, signal }) {
  const messages = [];
  if (system) messages.push({ role: 'system', content: inLanguage(system, purpose) });
  messages.push({ role: 'user', content: user });
  const { content, usage } = await chat({ messages, model, think, temperature, purpose, schema, whole, signal });
  return { text: content, usage };
}

export { extractJson };

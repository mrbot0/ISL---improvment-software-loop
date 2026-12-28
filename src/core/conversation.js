import { TOOL_HISTORY_BUDGET } from '../config.js';
import { toolArgs } from '../ollama.js';

/**
 * Keeping a long conversation inside what a model can read.
 *
 * Two things fill it: what the tools answered, and what the agent itself wrote, which is a whole file each time it
 * creates one. Both are counted. The old ones are shortened, never emptied: what remains says what was looked at and
 * what was there, so the agent does not have to look again to know it.
 */
const DOWN_TO = 0.6; // shortened well below the limit in one go: the steps that follow only add, and the model does not read again what it knows
const LATEST_ANSWERS = 3; // left whole, whatever they weigh
const LONG = 400;

const sizeOf = (m) => String(m.content || '').length + (m.tool_calls?.length ? JSON.stringify(m.tool_calls).length : 0);
const oneLine = (s, n) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const some = (list, n) => `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`;
const each = (text, re) => [...new Set([...text.matchAll(re)].map((m) => m[1]))];

const DECLARED = /\b(?:function\*?|class|interface|def|func|fn|fun|struct|enum|trait|type|const)\s+([A-Za-z_$][\w$]*)/g;
const FILE_AND_LINE = /^([\w@./()[\]-]+):\d+:/gm;

/**
 * Two lines for an old answer. Only names and counts are taken out of a file: a sentence of it, repeated here, would
 * no longer be marked as something the agent has read and not something it was told.
 */
export function gist(name, args, content) {
  const text = String(content);
  const about = ['path', 'file', 'symbol', 'query', 'glob', 'package', 'url'].map((k) => args?.[k]).find((v) => typeof v === 'string' && v.trim());
  const which = `${name}${about ? ` ${oneLine(about, 120)}` : ''}${args?.find ? ` around ${oneLine(args.find, 60)}` : ''}${args?.offset ? ` from line ${Number(args.offset) || 1}` : ''}`;
  const lines = text.split('\n').length;
  const head = `[earlier: ${which} — ${lines} line(s), left out to make room. Ask again only if you need the exact text.]`;
  let inside = '';
  if (/^(search_code|find_references)$/.test(name)) {
    const files = each(text, FILE_AND_LINE);
    if (files.length) inside = `It was found in: ${some(files, 10)}`;
  } else if (/^(read_file|outline|read_docs|release_notes|read_company_page)$/.test(name)) {
    const names = each(text, DECLARED).filter((n) => n.length > 2);
    if (names.length) inside = `It declares: ${some(names, 14)}`;
  } else if (!text.includes('<<<DATA')) {
    inside = `It said: ${oneLine(text, 220)}`;
  }
  return inside ? `${head}\n${inside}` : head;
}

const cut = (s) => `${s.slice(0, 80)}… [${s.length} characters, left out to make room]`;
function shorter(v) {
  if (typeof v === 'string') return v.length > LONG ? cut(v) : v;
  if (Array.isArray(v)) return v.map(shorter);
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shorter(x)])) : v;
}

/** What the agent wrote, without the bodies: the file it created is in the sandbox, where it can read it. */
function shortenOwn(m) {
  if (m.content?.length > LONG * 2) m.content = cut(m.content);
  m.tool_calls = m.tool_calls?.map((c) => {
    const args = shorter(toolArgs(c));
    return { ...c, function: { ...c.function, arguments: typeof c.function?.arguments === 'string' ? JSON.stringify(args) : args } };
  });
  if (!m.tool_calls) delete m.tool_calls;
}

/**
 * Shorten, from the oldest, until the conversation fits. The first two messages are the instructions and the task.
 * @returns {number} the characters it weighs now
 */
export function fit(messages, budget = TOOL_HISTORY_BUDGET) {
  const talk = messages.slice(2);
  let total = talk.reduce((n, m) => n + sizeOf(m), 0);
  if (total <= budget) return total;
  const enough = budget * DOWN_TO;

  const answers = talk.filter((m) => m.role === 'tool');
  const whole = new Set(answers.slice(-LATEST_ANSWERS));
  const lastTurn = talk.findLast((m) => m.role === 'assistant');
  let asked = [];
  for (const m of talk) {
    if (m.role === 'assistant') asked = (m.tool_calls || []).map((c) => ({ name: c.function?.name, args: toolArgs(c) }));
    const call = m.role === 'tool' ? asked.shift() : null;
    if (total <= enough || m.short || whole.has(m) || m === lastTurn) continue;
    const was = sizeOf(m);
    if (m.role === 'tool') {
      const said = gist(m.tool_name, call?.args, m.content);
      if (said.length < m.content.length) m.content = said;
    } else if (m.role === 'assistant') shortenOwn(m);
    else continue;
    m.short = true;
    total += sizeOf(m) - was;
  }
  return total;
}

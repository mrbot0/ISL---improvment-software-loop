/**
 * EVERYTHING WRITTEN IN A CONVERSATION, IN ONE LIST.
 *
 * What a model is sent is checked text by text before it leaves (`egress.js`). The contents of the messages are not all
 * of it: a tool the model called earlier goes back to it with its arguments, and those hold whole files.
 */
const walk = (v, each) => {
  if (typeof v === 'string') return each(v);
  if (Array.isArray(v)) return v.map((x) => walk(x, each));
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, each)])) : v;
};
const parsed = (s) => { try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : null; } catch { return null; } };

/** The arguments of a call come as an object or as JSON, depending on the server: they go back the way they came. */
function inArguments(args, change) {
  if (typeof args !== 'string') return change(args);
  const object = parsed(args);
  return object ? JSON.stringify(change(object)) : change(args);
}
/** @param {(value:any) => any} change  what is done to the arguments of each call */
export const inToolCalls = (calls, change) => calls.map((c) => (c?.function ? { ...c, function: { ...c.function, arguments: inArguments(c.function.arguments, change) } } : c));

const over = (messages, each) => messages.map((m) => ({
  ...m,
  content: each(typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')),
  ...(m.tool_calls?.length ? { tool_calls: inToolCalls(m.tool_calls, (v) => walk(v, each)) } : {}),
}));

export function textsOf(messages) {
  const texts = [];
  over(messages, (t) => { texts.push(t); return t; });
  return texts;
}
/** The same messages, with these texts in the place of theirs. */
export function withTexts(messages, texts) {
  let i = 0;
  return over(messages, () => texts[i++]);
}

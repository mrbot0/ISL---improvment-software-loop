import { useState } from 'react';

/**
 * What a person wrote next to the lines of a change, before sending it anywhere.
 *
 * Kept by change and out of the page, like the drafts of the Explorer: opening another change, or coming back to
 * this one later, must not lose what was written. It lasts as long as the tab and goes away at sign-out.
 */
const kept = new Map(); // which change → its comments
const NONE = [];
let seq = 0;

export const forgetComments = () => kept.clear();

export function useLineComments(change) {
  const [, redraw] = useState(0);
  const list = kept.get(change) ?? NONE;
  const put = (next) => { if (next.length) kept.set(change, next); else kept.delete(change); redraw((n) => n + 1); };
  return {
    list,
    add: (comment) => put([...(kept.get(change) ?? NONE), { ...comment, id: ++seq }]),
    remove: (id) => put((kept.get(change) ?? NONE).filter((c) => c.id !== id)),
    clear: () => put(NONE),
  };
}

/** The comments as an instruction: in English around the person's own words, because the agents' prompts are. */
export const asInstructions = (comments) => comments
  .map((c) => `- ${c.path}, line ${c.line}${c.side === 'old' ? ' of the old version' : ''}${c.code ? ` (\`${c.code.slice(0, 120)}\`)` : ''}: ${c.text}`)
  .join('\n');

/** The same comments as an entry of the backlog, so that an agent does what they ask. */
export const asEntry = (comments, about) => ({
  title: `${about}: ${comments[0].text}`.replace(/\s+/g, ' ').slice(0, 160),
  description: `Somebody read this change and asked for these corrections:\n${asInstructions(comments)}`.slice(0, 6000),
  area: null,
  priority: 85,
});

'use strict';

/** What a person wrote next to the lines, as an instruction for the agents. In English around their own words, like the page of ISL does. */
const asInstructions = (notes) => notes
  .map((n) => `- ${n.path}, line ${n.line}${n.side === 'before' ? ' of the old version' : ''}${n.code ? ` (\`${n.code.trim().slice(0, 120)}\`)` : ''}: ${n.text}`)
  .join('\n');

/** The same as an entry of the backlog, for a change that was approved but is not perfect. */
const asEntry = (notes, about) => ({
  title: `${about}: ${notes[0].text}`.replace(/\s+/g, ' ').slice(0, 160),
  description: `Somebody read this change and asked for these corrections:\n${asInstructions(notes)}`.slice(0, 6000),
  area: null,
  priority: 85,
});

/** A change asked for while reading the code. `code` is what was selected, if anything was. */
const asRequest = ({ text, path, from, to, code }) => ({
  title: text.replace(/\s+/g, ' ').trim().slice(0, 160),
  description: [
    text.trim(),
    `Where: ${path}, ${from === to ? `line ${from}` : `lines ${from}-${to}`}`,
    code?.trim() && `What is there now:\n${code.slice(0, 3000)}`,
  ].filter(Boolean).join('\n\n').slice(0, 6000),
  area: null,
  priority: 85,
});

const same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const RANK = { high: 0, medium: 1, low: 2 };

/** The ones given to me first, then the riskiest, then the ones that have waited longest. */
const inOrder = (items, me) => [...items].sort((a, b) => (b.assignedTo === me) - (a.assignedTo === me) || (RANK[a.risk] ?? 3) - (RANK[b.risk] ?? 3) || a.id - b.id);

/** Who started a change does not decide on it, unless nobody else could; and nobody approves twice. The server says so anyway. */
const mayDecide = (item, me) => (item.alone || !!item.couldDecide?.includes(me.id)) && !item.approvals?.given?.some((g) => same(g.by, me.email));

const folded = (p, windows) => { const clean = String(p).replace(/\\/g, '/').replace(/\/+$/, ''); return windows ? clean.toLowerCase() : clean; };
/**
 * Which project this window is about: the one that was chosen, or the one whose folder is open here, or the one ISL has open.
 * Only a project somebody can be shown now: the one open there, and the ones with a team at work.
 */
function projectFor({ list = [], open, teams = [] }, { chosen, folders = [], windows = false } = {}) {
  const shown = [open, ...teams.filter((t) => t.state === 'up').map((t) => t.id)].filter(Boolean).map((id) => list.find((p) => p.id === id)).filter(Boolean);
  const here = (p) => folders.some((f) => { const [a, b] = [folded(f, windows), folded(p.codePath, windows)]; return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`); });
  return { shown, project: shown.find((p) => p.id === chosen) ?? shown.find(here) ?? shown[0] ?? null };
}

module.exports = { asEntry, asInstructions, asRequest, inOrder, mayDecide, projectFor };

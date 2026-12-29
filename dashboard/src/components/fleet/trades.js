import { AGENT_META, AREAS } from '../ui.jsx';

/** What an agent does with a change. The ones that come with ISL all write. */
export const TRADES = {
  writes: { group: 'They write', one: 'Writes changes', says: 'They get work from the plan of each run when it is about what they know, or when you send them. They do not go looking for work on their own.' },
  reviews: { group: 'They judge', one: 'Judges the changes of others', says: 'Before a change gets its mark, the ones that know what it touches read it and say what is wrong. They write nothing.' },
  advises: { group: 'They advise', one: 'Advises before the work starts', says: 'The ones a plan is about read it before any code is written. The other agents of the same manager can ask them a question, and so can you. They write nothing.' },
  researches: { group: 'They look online', one: 'Looks online for the others', says: 'The other agents leave it a question when they have a doubt, and so can you, from Online research. What it answers always has the page it comes from. It writes nothing.' },
  merges: { group: 'They join the work', one: 'Looks after the pull request', says: 'It brings into the work of the agents what other people merged, settles the lines changed on both sides, and says what is in the way of a merge. You find it in Release.' },
};
export const tradeOf = (agent) => (TRADES[agent.custom?.role] ? agent.custom.role : 'writes');

/** The plugin an agent came from. The team that comes with ISL has some written for it, which are of no plugin. */
export const fromPlugin = (agent) => (agent.custom?.plugin?.ours ? null : agent.custom?.plugin ?? null);

/* One that was added has the sign of its kind of work. */
const OF_A_THEME = { backend: 'api', architecture: 'refactor' };
export const metaOf = (agent) => AGENT_META[agent.id] ?? AGENT_META[OF_A_THEME[agent.custom?.theme] ?? agent.custom?.theme] ?? { icon: 'agents', tint: 'text-slate-300' };
/** The field an agent works in. */
export const areaOf = (agent) => { const id = AREAS[agent.custom?.theme] ? agent.custom.theme : metaOf(agent).area ?? 'backend'; return { id, ...AREAS[id] }; };

export const flat = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
/** The agents that answer to what was written and chosen. `from` is the name of a plugin, `isl`, or nothing. */
export function pickAgents(agents, { text = '', trade = 'all', from = '' }) {
  const words = flat(text).split(/\s+/).filter(Boolean);
  return agents.filter((a) => (trade === 'all' || tradeOf(a) === trade)
    && (!from || (from === 'isl' ? !a.custom || a.custom.plugin?.ours : fromPlugin(a)?.name === from))
    && words.every((w) => flat(`${a.name} ${a.id} ${a.description}`).includes(w)));
}

/** The plugins some of these agents come from, with how many. */
export function pluginsOf(agents) {
  const all = new Map();
  for (const a of agents) {
    const p = fromPlugin(a);
    if (p) all.set(p.name, { ...p, agents: (all.get(p.name)?.agents ?? 0) + 1 });
  }
  return [...all.values()];
}

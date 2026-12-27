import { createHash } from 'node:crypto';
import { FROM, db, describeAgent, getAgent, getSetting, inOneWrite, listAgents, offerPrompt, setSetting, updateAgent } from '../db.js';
import { createAgent, idOf, removeAgent, tradeFrom } from './custom.js';
import { TEAM, findPlugins, readPlugin, teamMark } from './pluginFolder.js';
import { BUILT_IN, everyAgent } from './specialists.js';
import { DONE_BY } from './teamWork.js';

/**
 * THE AGENTS OF A PLUGIN, ADDED TO THE PROJECT THAT IS OPEN.
 *
 * Every agent of the folder is brought in, each with what it does there: who writes gets tasks like the others, who
 * judges is called on the changes it knows about, who advises answers when asked. The folder stays where it is and is
 * read again on request: an agent nobody has touched here follows it, one a person has rewritten keeps their words.
 */
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const mark = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** All that is kept of an agent beside its instructions: when one of these is different there is something to bring up to date. */
const about = ({ name, description, role, calledFor, guides, plugin }) => JSON.stringify([name, description, Object.entries(tradeFrom({ role, calledFor, guides })), plugin.root, plugin.version ?? null]);

const cameFrom = (name) => listAgents().filter((a) => a.custom?.plugin?.name === name);

/** What bringing in this folder would do, agent by agent. Nothing is changed. */
export function previewPlugin(folder) {
  const plugins = findPlugins(folder);
  const plugin = readPlugin(plugins[0].root);
  const here = new Map(cameFrom(plugin.name).map((a) => [a.custom.plugin.file, a]));
  const taken = new Set([...BUILT_IN, ...listAgents().map((a) => a.id)]);
  const agents = plugin.agents.map((a) => {
    const now = here.get(a.file);
    here.delete(a.file);
    const id = now?.id ?? (taken.has(idOf(a.name)) ? idOf(`${plugin.name}-${a.name}`) : idOf(a.name));
    taken.add(id);
    const known = now?.custom.plugin.mark;
    const newWords = known !== mark(a.instructions);
    const state = !now ? 'new' : newWords && mark(now.systemPrompt) !== known ? 'yours' : newWords || about({ ...now, ...now.custom }) !== about({ ...a, name: a.called, plugin }) ? 'changed' : 'same';
    return { ...a, id, state, newWords };
  });
  return { plugins, plugin: { root: plugin.root, name: plugin.name, title: plugin.title, version: plugin.version }, agents, leftBehind: plugin.protocol, doneHere: plugin.doneHere.map((d) => ({ ...d, by: getAgent(d.by)?.name ?? d.by })), gone: [...here.values()].map((a) => ({ id: a.id, name: a.name })) };
}

/** What a page needs of the preview: the instructions are long, and there may be a hundred of them. */
export const forThePage = ({ agents, ...rest }) => ({ ...rest, agents: agents.map(({ instructions, calledFor, newWords, ...a }) => ({ ...a, size: instructions.length })) });

/** @returns {{added:string[], updated:string[], kept:string[], same:number}} `kept` are the ones a person has rewritten */
export function importPlugin(folder, { by = 'operator', wanted = () => true } = {}) {
  const { plugin, agents: all } = previewPlugin(folder);
  const agents = all.filter(wanted);
  const done = { plugin: plugin.title, added: [], updated: [], kept: [], same: 0 };
  inOneWrite(() => {
    for (const a of agents) {
      const link = { ...plugin, ours: !!a.ours, ...(a.ours ? { title: 'ISL' } : {}), file: a.file, mark: mark(a.instructions) };
      const from = { by, note: `${FROM}${link.title}${plugin.version && !a.ours ? ` ${plugin.version}` : ''}` };
      if (a.state === 'new') {
        createAgent({ id: a.id, name: a.called, description: a.description, instructions: a.instructions, theme: a.theme, owner: a.owner, role: a.role, calledFor: a.calledFor, guides: a.guides, plugin: link }, from);
        done.added.push(a.id);
        continue;
      }
      if (a.state === 'changed') {
        if (a.newWords) updateAgent(a.id, { systemPrompt: a.instructions }, from);
        done.updated.push(a.id);
      }
      // Theirs stay in use, and what the plugin says now waits in the list of the versions.
      if (a.state === 'yours') { offerPrompt(a.id, { systemPrompt: a.instructions, ...from }); done.kept.push(a.id); }
      if (a.state === 'same') done.same++;
      describeAgent(a.id, { name: a.called, description: a.description, custom: { ...tradeFrom(a), ...(a.owner ? { owner: a.owner } : {}), plugin: link } });
    }
  });
  return done;
}

/**
 * Agents that were given to this project and whose work somebody else does now (`DONE_BY`). They go, and what was waiting
 * for them goes to who does it; one that a person has rewritten is theirs, and stays.
 */
function replaceDoubles(name) {
  const gone = [];
  for (const a of cameFrom(name)) {
    const { file, mark: known } = a.custom.plugin;
    const trade = file.replace(/\.md$/, '');
    if (!Object.hasOwn(DONE_BY, trade) || mark(a.systemPrompt) !== known) continue;
    const by = everyAgent().includes(DONE_BY[trade]) ? DONE_BY[trade] : null; // a manager gives the work out by itself
    db.prepare("UPDATE features SET agent = ? WHERE agent = ? AND status <> 'done'").run(by, a.id);
    removeAgent(a.id);
    gone.push(a.id);
  }
  return gone;
}

const GIVEN = 'agents.team'; // which team this project was given, and who was in it

/**
 * The team that comes with ISL, given to the project that is open: once, and again when a new version of ISL brings a
 * different one. An agent somebody has deleted does not come back, and one that follows a folder keeps following it.
 * Those that a new version does without are replaced.
 * @returns {object|null} what `importPlugin` did, or null when there was nothing to do
 */
export function bringTeam() {
  const mark = teamMark();
  const given = getSetting(GIVEN, null);
  if (given?.mark === mark) return null;
  const [{ name }] = findPlugins(TEAM);
  const from = new Map(cameFrom(name).map((a) => [a.custom.plugin.file, a.custom.plugin.root]));
  const had = new Set(given?.files);
  const files = [];
  const wanted = (a) => { files.push(a.file); return from.has(a.file) ? from.get(a.file) === TEAM : !had.has(a.file); };
  return inOneWrite(() => {
    const done = importPlugin(TEAM, { by: 'ISL', wanted });
    done.replaced = replaceDoubles(name);
    setSetting(GIVEN, { mark, files });
    return done;
  });
}

/** Take away every agent that came from a plugin, with one way back for all of them. The ones written for ISL are not of the plugin. */
export function removePlugin(name) {
  const agents = cameFrom(name).filter((a) => !a.custom.plugin.ours);
  if (!agents.length) throw bad('No agent here comes from this plugin.', 404);
  const gone = inOneWrite(() => agents.map((a) => removeAgent(a.id)));
  return { deleted: gone.length, putBack: () => inOneWrite(() => gone.forEach((g) => g.putBack())) };
}

/** A reviewer was called on a change: how many times, and how many of its points stood in the diff. */
export function noteCalled(id, points) {
  const row = db.prepare('SELECT custom FROM agents WHERE id = ?').get(id);
  let custom = null;
  try { custom = JSON.parse(row?.custom); } catch { /* it was taken away meanwhile */ }
  if (!custom) return;
  const called = { times: (custom.called?.times || 0) + 1, points: (custom.called?.points || 0) + points, at: Date.now() };
  describeAgent(id, { custom: { called } });
}

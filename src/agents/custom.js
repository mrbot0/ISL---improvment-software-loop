import { FIRST_THEME_OWNER, managerNames } from '../core/modelAssignments.js';
import { THEMES } from '../core/scope.js';
import { addAgent, db, getAgent, inOneWrite } from '../db.js';
import { takeOut } from '../platform/undo.js';
import { MOST_GUIDES, ROLES, idOf } from './pluginFolder.js';
import { forgetChoicesOf, sameSkills } from './skills.js';
import { SHARED_RULES } from './registry.js';
import { BUILT_IN } from './specialists.js';
import { ofField } from '../core/ofField.js';

/**
 * AN AGENT SOMEBODY ADDS TO A PROJECT.
 *
 * It says what it is about; how agents work here — the tools, the limits, the review — is the same for all of them and
 * is not its to change. From then on it is one of them: the planner can give it work, it has a manager, a model, a
 * record of what landed.
 *
 * One that comes from a plugin (`plugins.js`) says more: what it does with a change (`role`), when it is called to judge
 * one (`calledFor`), the guides it can open and the file it was read from.
 */
const bad = (message) => Object.assign(new Error(message), { status: 400 });
const text = (v, most) => String(v ?? '').trim().slice(0, most);
const globs = (v) => [...new Set((Array.isArray(v) ? v : []).map((g) => text(g, 200).replace(/\\/g, '/').replace(/^\.?\//, '')).filter((g) => g && !g.split('/').includes('..')))].slice(0, 40);

const texts = (v, most) => (Array.isArray(v) ? v : []).map((x) => text(x, 200)).filter(Boolean).slice(0, most);
const callsOf = (c) => (c && typeof c === 'object' ? { globs: texts(c.globs, 40), words: texts(c.words, 60), facts: texts(c.facts, 5), tags: texts(c.tags, 20) } : null);

/** What an agent does with a change, when it is called and what it may open: the same form, whoever writes it down. */
export const tradeFrom = ({ role, calledFor, guides }) => ({ role: ROLES.includes(role) ? role : 'writes', calledFor: callsOf(calledFor), guides: texts(guides, MOST_GUIDES) });

export function createAgent({ id: wanted, name, description, instructions, theme, owner, include, exclude, role, calledFor, guides, plugin } = {}, origin) {
  const called = text(name, 60);
  const id = wanted ?? idOf(called);
  const about = text(description, 200);
  const said = text(instructions, 20_000);
  if (id.length < 2) throw ofField('name', bad('Give the agent a name.'));
  if (!about) throw ofField('description', bad('Say in one line what it is for: that is how the work is given to it.'));
  if (said.length < 40) throw ofField('instructions', bad('Write what it should look for and what a good change is, in at least a couple of lines.'));
  if (BUILT_IN.includes(id) || getAgent(id)) throw ofField('name', bad('There is already an agent with this name.'));
  const kind = Object.hasOwn(THEMES, theme) ? theme : 'backend';
  const files = globs(include);
  addAgent({
    id, name: called, description: about, objective: about, systemPrompt: said, maxProposals: 1,
    scope: { include: files.length ? files : ['**/*'], exclude: globs(exclude) },
    custom: {
      theme: kind, owner: managerNames().includes(owner) ? owner : FIRST_THEME_OWNER[kind],
      ...(role || plugin ? tradeFrom({ role, calledFor, guides }) : {}),
      ...(plugin ? { plugin } : {}),
    },
  }, origin);
  return getAgent(id);
}

const theFirst = (id) => getAgent(id) ?? (() => { throw Object.assign(new Error('Unknown agent'), { status: 404 }); })();
/** What a copy starts from. The rules all of them follow are in the text of the ones that come with ISL, and ISL adds them to the others by itself. */
export function toCopy(id) {
  const a = theFirst(id);
  const { include = [], exclude = [] } = a.scope ?? {};
  return { name: a.name, description: text(a.description, 200), theme: a.custom?.theme ?? Object.keys(THEMES).find((t) => THEMES[t].agents.includes(a.id)) ?? 'backend', include: include.filter((g) => g !== '**/*'), exclude, instructions: a.systemPrompt.replace(SHARED_RULES, '').trim() };
}

/**
 * One that starts from another: what it says and which files it looks after come from who asks, who may have changed them.
 * What is not in the form it takes from there: what it does with a change, when it is called, and the skills it can open.
 */
export function copyAgent(from, asked) {
  const first = theFirst(from);
  return inOneWrite(() => {
    const made = createAgent({ ...asked, ...(first.custom?.role && tradeFrom(first.custom)) });
    sameSkills(first.id, made.id);
    return made;
  });
}

/** Only the ones somebody added. The ones that come with ISL can be switched off, and would come back at the next start. */
export function removeAgent(id) {
  const agent = getAgent(id);
  if (!agent) throw Object.assign(new Error('Unknown agent'), { status: 404 });
  if (!agent.custom) throw bad('This agent comes with ISL: you can switch it off, not delete it.');
  const itself = takeOut(db, 'agents', 'id = ?', id);
  const versions = takeOut(db, 'agent_prompts', 'agent_id = ?', id);
  const skills = forgetChoicesOf(id);
  return { deleted: itself.deleted, putBack: () => { itself.putBack(); versions.putBack(); skills.putBack(); } };
}

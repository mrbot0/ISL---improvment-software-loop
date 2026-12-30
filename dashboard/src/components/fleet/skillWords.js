import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { plain } from '../../words.js';

/** The skills that come with ISL, by when they are useful. */
export const GROUPS = {
  design: 'Before the code',
  build: 'Writing the code',
  check: 'Checking it',
  run: 'Releasing and running',
  words: 'Documents and knowledge',
};

export const fromWhere = (s) => (s.from === 'isl' ? tr('comes with ISL') : s.from === 'plugin' ? tr('comes from {name}', { name: s.source }) : s.from === 'folder' ? tr('brought in from a folder') : tr('written here'));

/** What is not of ISL has no group: it is of this project. */
export const groupOf = (s) => s.group ?? 'mine';

/** The skills that answer to what was written and chosen. `agent` is who has them. */
export function pickSkills(skills, { text = '', group = 'all', agent = '' }) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  return skills.filter((s) => (group === 'all' || groupOf(s) === group)
    && (!agent || s.agents.some((a) => a.id === agent))
    && words.every((w) => plain(`${s.title} ${s.name} ${s.about} ${say(s.about)}`).includes(w)));
}

export const STATUS = {
  idle: { label: 'all quiet', cls: 'text-slate-500' },
  watching: { label: 'watching', cls: 'text-sky-300' },
  acting: { label: 'doing something', cls: 'text-violet-300' },
  alert: { label: 'Needs attention', cls: 'text-amber-300' },
};

/** How far a manager may go without a person. */
export const FREEDOM = {
  observes: { label: 'only watches', text: 'It only watches: it reports what it sees, and asks for nothing.' },
  proposes: { label: 'proposes', text: 'It proposes: what it advises is done when you say so.' },
  acts: { label: 'does it by itself', text: 'It does by itself what can be undone, and tells you. The rest it proposes.' },
};

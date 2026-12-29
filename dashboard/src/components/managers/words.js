export const STATUS = {
  idle: { label: 'all quiet', cls: 'text-slate-500' },
  watching: { label: 'watching', cls: 'text-info' },
  acting: { label: 'doing something', cls: 'text-cat-2' },
  alert: { label: 'Needs attention', cls: 'text-warn' },
};

/** How far a manager may go without a person. */
export const FREEDOM = {
  observes: { label: 'only watches', text: 'It only watches: it reports what it sees, and asks for nothing.' },
  proposes: { label: 'proposes', text: 'It proposes: what it advises is done when you say so.' },
  acts: { label: 'does it by itself', text: 'It does by itself what can be undone, and tells you. The rest it proposes.' },
};

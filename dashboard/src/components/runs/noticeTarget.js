import { MERGED_ROUTES } from '../../merged.js';

export const KIND = {
  iteration: { label: 'Runs', icon: 'runs', view: 'iterations' },
  regression: { label: 'Regressions', icon: 'alert', view: 'reliability' },
  review: { label: 'Review', icon: 'square-check', view: 'review' },
  rollback: { label: 'Undone changes', icon: 'undo', view: 'reliability' },
  promotion: { label: 'Release', icon: 'up', view: 'deploy' },
  system: { label: 'System', icon: 'sliders', view: 'runs' },
  governance: { label: 'Policy', icon: 'scale', view: 'governance' },
  security: { label: 'Security', icon: 'lock', view: 'security' },
  compliance: { label: 'Best practices', icon: 'clipboard', view: 'compliance' },
  context: { label: 'Context', icon: 'book', view: 'context' },
  deploy: { label: 'Cloud', icon: 'cloud', view: 'cloud' },
  comment: { label: 'Comments', icon: 'chat', view: 'inbox' },
  inbox: { label: 'Given to you', icon: 'users', view: 'inbox' },
  access: { label: 'Access', icon: 'lock', view: 'inbox' },
};
const SUBJECT = { iteration: 'iterations' };

/**
 * The tab where something can be done about it. The server writes a tab ("review", "#context") or a
 * subject with its number ("iteration:206"), or a tab with one of its things ("backlog?entry=12"); without a link the
 * kind decides.
 */
export function targetOf(n) {
  const [path, thing] = String(n.link || '').trim().replace(/^#\/?/, '').split('?');
  const [link, number] = path.split(':');
  const id = SUBJECT[link] || link;
  if (MERGED_ROUTES[id] && thing) return `${id}?${thing}`;
  if (MERGED_ROUTES[id]) return id === 'iterations' && /^\d+$/.test(number || '') ? `${id}/${number}` : id;
  return KIND[n.kind]?.view || null;
}

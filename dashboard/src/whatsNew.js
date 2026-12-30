import { NEWS } from './news.js';
import { usePref } from './prefs.js';
import { hasRight } from './rights.js';

const dayOf = (ts) => new Date(ts).toISOString().slice(0, 10);

/** What is new for this person: only what they can open, and each part with whether they have been told already. */
export function newsFor(user, canOpen, told) {
  // Who has just arrived finds everything new, and nothing of it is news: it counts from the day of their account.
  const since = told ?? (user?.createdAt ? dayOf(user.createdAt) : '');
  return NEWS.map((part) => ({ ...part, fresh: part.id > since, items: part.items.filter((i) => (!i.right || hasRight(user, i.right)) && (!i.to || canOpen(i.to.split('?')[0]))) })).filter((part) => part.items.length);
}

export function useNews(user, canOpen) {
  const [told, setTold] = usePref('news', null);
  const list = newsFor(user, canOpen, told);
  return { list, fresh: list.some((p) => p.fresh), read: () => { if (NEWS[0].id !== told) setTold(NEWS[0].id); } };
}

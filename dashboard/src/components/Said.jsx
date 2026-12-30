import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { t as tr } from '../i18n.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import Icon from './Icon.jsx';

/** How many comments there are on each thing of a list, by its number. `kind`: run, backlog, proposal, agent. */
export const useCommentCounts = (kind) => useResource(`comment-counts:${kind}`, () => api.commentCounts(kind), { interval: SAFETY_NET_MS }).data?.counts ?? {};

/** In a row: that somebody has written something about it. Nothing when nobody has. */
export default function Said({ n }) {
  if (!n) return null;
  return <span className="inline-flex items-center gap-1 text-note tabular-nums text-slate-400"><Icon name="chat" label={n === 1 ? tr('1 comment') : tr('{n} comments', { n })} /><span aria-hidden="true">{n}</span></span>;
}

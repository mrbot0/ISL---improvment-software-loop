import { copyText, linkTo } from '../links.js';
import { t as tr } from '../i18n.js';
import Icon from './Icon.jsx';
import { useToast } from './Toast.jsx';

/** Copies the address of one thing and says so. For a menu of actions, which has no button of its own. */
export async function copyLink(to, toast) {
  const link = linkTo(to);
  if (await copyText(link)) toast?.(tr('Link copied'), { type: 'success' });
  else toast?.(link, { type: 'info', title: tr('Copy this address'), ttl: 20_000 });
}

/** `to` is the address inside ISL: `fleet?agent=security`. `of` is the name of the thing, where there is more than one. */
export default function CopyLink({ to, of }) {
  const toast = useToast();
  const label = of ? tr('Copy the link to {what}', { what: of }) : tr('Copy the link');
  return <button type="button" className="btn-ghost h-7 shrink-0 px-1.5" aria-label={label} title={label} onClick={() => copyLink(to, toast)}><Icon name="link" /></button>;
}

import { say } from '../../serverText.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import Menu, { MenuLine } from '../Menu.jsx';
import { targetOf } from '../runs/noticeTarget.js';
import { Ago, Count } from '../ui.jsx';

const FEW = 6;
const DOT = { critical: 'bg-bad', error: 'bg-bad', warn: 'bg-warn', warning: 'bg-warn' };

/** The last things that happened, from any page. All of them, with what each person does not want to be told, have a page of their own. */
export default function Bell({ notifications, onNavigate, onRead }) {
  const { list = [], unread = 0 } = notifications || {};
  return (
    <Menu
      align="right" className="btn-ghost relative h-8 px-2" panelClass="w-80"
      label={unread ? tr('Notifications: {n} to read', { n: unread }) : tr('Notifications')}
      trigger={<><Icon name="bell" />{unread > 0 && <Count n={unread} tone="alert" className="absolute -right-1.5 -top-1.5" />}</>}
    >
      {(close) => (
        <>
          {!list.length && <p className="px-2 py-3 text-slate-500">{tr('Nothing has happened yet.')}</p>}
          <ul>
            {list.slice(0, FEW).map((n) => (
              <li key={n.id}>
                <button type="button" onClick={() => { close(); onNavigate(targetOf(n) || 'notifications'); }} className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-ink-800 focus-visible:bg-ink-800">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read ? 'bg-ink-700' : DOT[n.severity] || 'bg-info'}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className={`line-clamp-2 ${n.read ? 'text-slate-400' : 'text-slate-200'}`}>{!n.read && <span className="sr-only">{tr('To read')}: </span>}{say(n.title)}</span>
                    <span className="block text-note text-slate-500"><Ago ts={n.ts ?? n.createdAt} /></span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <MenuLine />
          <div className="flex items-center justify-between gap-2">
            <button type="button" className="btn-ghost h-7" onClick={() => { close(); onNavigate('notifications'); }}>{tr('All the notifications')}</button>
            {unread > 0 && <button type="button" className="btn-ghost h-7" onClick={onRead}>{tr('I have read them')}</button>}
          </div>
        </>
      )}
    </Menu>
  );
}

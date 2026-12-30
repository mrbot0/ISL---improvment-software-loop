import Icon from './Icon.jsx';
import Menu from './Menu.jsx';
import { Ago, filled } from './ui.jsx';
import { ABOUT } from './numbers.js';
import { t as tr } from '../i18n.js';
import { when } from '../dates.js';

/** Already on that page: a link to it would do nothing. */
const here = (page) => location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] === page;

/**
 * Where a number comes from: how it is worked out, from when it is, and the page that has all of it. A figure one cannot
 * ask anything about is believed or it is not.
 */
export default function About({ of, name, at }) {
  const a = ABOUT[of];
  if (!a) return null;
  return (
    <span className="no-print shrink-0">
      <Menu align="auto" className="grid h-6 w-6 place-items-center rounded text-slate-500 hover:bg-ink-800 hover:text-slate-200" panelClass="w-72" label={tr('Where it comes from: {name}', { name })} trigger={<Icon name="info" />}>
        {(close) => (
          <div className="space-y-2 p-2 text-left text-body font-normal leading-relaxed text-slate-300">
            <p>{tr(a.how)}</p>
            <p className="text-note text-slate-500">{at ? filled(tr('Measured {ago}, on {date}'), { ago: <Ago ts={at} />, date: when(at) }) : tr(a.now ?? 'Worked out now, from what ISL has recorded.')}</p>
            {a.page && !here(a.page) && <a href={`#/${a.page}`} className="inline-flex items-center gap-1 text-slate-200 underline" onClick={() => close(false)}>{tr('See all of it')} <Icon name="chevron-right" /></a>}
          </div>
        )}
      </Menu>
    </span>
  );
}

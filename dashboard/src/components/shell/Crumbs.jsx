import { Fragment } from 'react';
import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';

/**
 * Where one is: project, page, part of it, thing open in it. Each step but the last goes back there. On a narrow screen
 * only the page is left: the rest is written right below.
 */
export default function Crumbs({ project, places }) {
  const last = places.length - 1;
  // When there is little room the page gives way, whose name is also in the menu beside; then the rest, and where one is last of all.
  const gives = (i) => (i === 0 ? 'min-w-[1.5rem] shrink-[10000]' : i === last ? 'min-w-0' : 'min-w-0 shrink-[10]');
  return (
    <nav aria-label={tr('Where you are')} className="min-w-0">
      <ol className="flex min-w-0 items-center gap-2 text-lead">
        {project && <li className="hidden min-w-0 shrink-[10] md:block"><a href="#/projects" className="block max-w-[14rem] truncate text-slate-400 hover:text-white hover:underline" title={tr('All the projects')}>{project}</a></li>}
        {places.map((p, i) => {
          const name = i === 0 ? tr(p.label) : p.label.startsWith('#') ? p.label : tr(p.label);
          const words = i === last ? <span aria-current="page">{name}</span> : <a href={`#/${p.to}`} className="hover:text-white hover:underline">{name}</a>;
          return (
            <Fragment key={i /* a page and its first tab have the same address */}>
              {(i > 0 || project) && <li aria-hidden="true" className={`text-slate-600 ${i > 0 ? 'hidden xl:inline' : 'hidden md:inline'}`}><Icon name="chevron-right" /></li>}
              <li className={`${gives(i)} ${i > 0 ? 'hidden xl:block' : ''}`}>
                {i === 0
                  ? <h1 className={`truncate ${i === last ? 'font-medium text-slate-200' : 'font-medium text-slate-200 xl:font-normal xl:text-slate-400'}`}>{words}</h1>
                  : <span className={`block truncate ${i === last ? 'font-medium text-slate-200' : 'text-slate-400'}`}>{words}</span>}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

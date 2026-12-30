import { t as tr } from '../i18n.js';
import Icon from './Icon.jsx';

/**
 * Instead of the page, when the link that was opened is about another project: run 206 is there too, and it is another
 * run. `project` is the one of the link, without a name when this person does not see it.
 */
export default function OtherProject({ project, here, team, busy, onOpen, onStay }) {
  return (
    <div className="mx-auto mt-[8vh] max-w-lg p-4">
      <section className="card p-6 text-center" aria-label={tr('Another project')}>
        <div className="text-display text-slate-500"><Icon name="projects" /></div>
        <h1 className="mt-3 break-words text-title font-semibold text-slate-200">{project.name ? tr('This link is about {name}', { name: project.name }) : tr('This link is about another project')}</h1>
        <p className="mt-2 text-lead leading-relaxed text-slate-400">
          {!project.name ? tr('You do not see that project. Ask whoever sent you the link.')
            : team ? tr('The page shows {here}. {name} has a team of its own: you can look at it without moving anybody.', { here, name: project.name })
              : tr('The page shows {here}. Opening {name} moves the main team there, for everybody.', { here, name: project.name })}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" className="btn-ghost" onClick={onStay}>{tr('Stay in {name}', { name: here })}</button>
          {project.name && <button type="button" className="btn-primary" disabled={busy} onClick={onOpen}>{tr('Open {name}', { name: project.name })}</button>}
        </div>
      </section>
    </div>
  );
}

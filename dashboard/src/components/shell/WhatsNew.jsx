import { useState } from 'react';
import { dayNamed } from '../../dates.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import Overlay from '../fleet/Overlay.jsx';
import { Pill } from '../ui.jsx';

/** What has changed in ISL, for who uses it. Opening it is having been told: the sign on the question mark goes away. */
export default function WhatsNew({ list, onClose }) {
  const [shown] = useState(list); // what was new when it was opened stays marked until it is closed
  return (
    <Overlay side label={tr('What is new')} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <span className="mt-0.5 text-info"><Icon name="bulb" size="big" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lead font-semibold text-white">{tr('What is new')}</h2>
          <p className="mt-0.5 text-body leading-relaxed text-slate-400">{tr('What changed in ISL lately, and where it is.')}</p>
        </div>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 divide-y divide-ink-800 overflow-y-auto text-body leading-relaxed text-slate-400">
        {shown.length === 0 && <p className="p-5">{tr('Nothing new for you, for now.')}</p>}
        {shown.map((part) => (
          <section key={part.id} className="px-5 py-5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lead font-semibold text-white">{tr(part.title)}</h3>
              {part.fresh && <Pill tone="info">{tr('New')}</Pill>}
            </div>
            <p className="text-note text-slate-500"><time dateTime={part.id}>{dayNamed(part.id)}</time></p>
            <ul className="mt-3 space-y-3">
              {part.items.map((i) => (
                <li key={i.name}>
                  <p className="font-medium text-slate-200">{i.to ? <a href={`#/${i.to}`} onClick={onClose} className="underline decoration-ink-500 underline-offset-2 hover:text-white">{tr(i.name)}</a> : tr(i.name)}</p>
                  <p>{tr(i.text)}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Overlay>
  );
}

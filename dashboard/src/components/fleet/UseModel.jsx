import { useState } from 'react';
import Overlay from './Overlay.jsx';
import { t as tr } from '../../i18n.js';

/** The kinds of work a model can be given, as the server names them. */
export const WORK = {
  plan: { label: 'Plan', hint: 'decides what to do' },
  implement: { label: 'Implement', hint: 'writes the changes' },
  review: { label: 'Review', hint: 'judges the changes' },
  security: { label: 'Security', hint: 'looks for security problems' },
  research: { label: 'Research', hint: 'looks for ideas online' },
  chat: { label: 'Chat', hint: 'Alfred, and what you ask directly' },
};

/** What a model is about to be used for, next to what each choice would replace. */
export default function UseModel({ model, download, work, now, onClose, onConfirm }) {
  const [chosen, setChosen] = useState(work);
  const toggle = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const title = tr('What should {model} do?', { model });

  return (
    <Overlay label={title} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onConfirm(chosen); }}>
        <h2 className="break-words text-[13px] font-semibold text-white">{title}</h2>
        <p className="mt-1.5 text-[12px] leading-relaxed text-slate-400">
          {download ? tr('It is downloaded first, which can take a long time. Then it must answer a test question: if it does not, nothing changes.') : tr('It must answer a test question first. If it does not, nothing changes.')}
        </p>
        <ul className="mt-3 divide-y divide-ink-800">
          {work.map((id) => (
            <li key={id}>
              <label className="flex cursor-pointer items-center gap-3 py-2 text-[12px]">
                <input type="checkbox" className="h-3.5 w-3.5 accent-brand" checked={chosen.includes(id)} onChange={() => toggle(id)} />
                <span className="min-w-0 flex-1">
                  <span className="text-slate-200">{WORK[id] ? tr(WORK[id].label) : id}</span>
                  {WORK[id] && <span className="ml-2 text-slate-500">{tr(WORK[id].hint)}</span>}
                </span>
                {now[id] && <span className="max-w-[45%] truncate font-mono text-[11px] text-slate-500" title={tr('Now: {model}', { model: now[id] })}>{now[id]}</span>}
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
          <button type="submit" className="btn-primary" disabled={!chosen.some((id) => id !== 'chat')} data-autofocus>{download ? tr('Download and use it') : tr('Test and use it')}</button>
        </div>
      </form>
    </Overlay>
  );
}

import { HELP, WORDS } from '../../pageHelp.js';
import { ALL_PAGES } from '../../pages.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import Overlay from '../fleet/Overlay.jsx';

const TABS = Object.fromEntries(ALL_PAGES.flatMap((p) => p.tabs.map((t) => [t.id, t])));

/** The help of one page. It is loaded when somebody asks for it: nobody pays for what they do not read. */
export default function PageHelp({ tab, canOpen, onChat, onShortcuts, onClose }) {
  const { ask = [], words = [], see = [] } = HELP[tab.id] ?? {};
  const next = see.filter(canOpen).map((id) => TABS[id]);
  return (
    <Overlay side label={tr('Help with this page')} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <span className="mt-0.5 text-info"><Icon name="help" size="big" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lead font-semibold text-white">{tr(tab.label)}</h2>
          <p className="mt-0.5 text-body leading-relaxed text-slate-400 first-letter:uppercase">{tr(tab.hint)}.</p>
        </div>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 text-body leading-relaxed text-slate-400">
        <div className="space-y-4">
          {ask.map(([question, answer]) => (
            <section key={question}>
              <h3 className="font-medium text-slate-200">{tr(question)}</h3>
              <p className="mt-0.5">{tr(answer)}</p>
            </section>
          ))}
        </div>
        {words.length > 0 && (
          <section>
            <h3 className="mb-2 text-note font-medium text-slate-500">{tr('The words of this page')}</h3>
            <dl className="space-y-3 rounded-lg border border-ink-800 bg-ink-950/40 p-3">
              {words.map((id) => <div key={id}><dt className="font-medium text-slate-300">{tr(WORDS[id][0])}</dt><dd>{tr(WORDS[id][1])}</dd></div>)}
            </dl>
          </section>
        )}
        {next.length > 0 && (
          <section>
            <h3 className="mb-1 text-note font-medium text-slate-500">{tr('Where to go next')}</h3>
            <ul>
              {next.map((t) => (
                <li key={t.id}>
                  <a href={`#/${t.id}`} onClick={onClose} className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-2 hover:bg-ink-800">
                    <span className="mt-0.5 text-slate-500"><Icon name={t.icon} /></span>
                    <span className="min-w-0"><span className="block font-medium text-slate-200">{tr(t.label)}</span><span className="block text-note text-slate-500 first-letter:uppercase">{tr(t.hint)}</span></span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <footer className="flex flex-wrap gap-2 border-t border-ink-800 px-5 py-3">
        {onChat && <button type="button" className="btn-ghost" onClick={() => { onClose(); onChat(); }}><Icon name="chat" /> {tr('Ask Alfred')}</button>}
        <button type="button" className="btn-ghost" onClick={() => { onClose(); onShortcuts(); }}><Icon name="keyboard" /> {tr('Keyboard shortcuts')}</button>
      </footer>
    </Overlay>
  );
}

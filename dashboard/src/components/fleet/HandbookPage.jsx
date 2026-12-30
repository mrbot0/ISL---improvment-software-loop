import { useEffect, useRef } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import CopyLink from '../CopyLink.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Ago, filled } from '../ui.jsx';
import Overlay from './Overlay.jsx';
import PageText from './PageText.jsx';

/** One page of the handbook, as the agents read it. `section`: where to open it, when it was found by its words. */
export default function HandbookPage({ steps, page, section, nameOf, onClose }) {
  const res = useResource(`handbook-page:${page.id}`, () => api.handbookPage(page.id));
  return (
    <Overlay side wide label={page.title} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <span className="mt-0.5 text-info"><Icon name={page.shelf === 'security' ? 'shield' : 'book'} size="big" /></span>
        <div className="min-w-0 flex-1 text-body leading-relaxed text-slate-400">
          <h2 className="break-words text-lead font-semibold text-white">{page.title}</h2>
          <p>{page.about}</p>
          <p className="mt-1 text-note text-slate-500">{howUsed(page.used, nameOf)}</p>
        </div>
        <CopyLink to={`handbook?page=${encodeURIComponent(page.id)}`} />
        {steps}
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <Resource {...res} rows={8}>{(d) => <Text d={d} section={section} />}</Resource>
      </div>
    </Overlay>
  );
}

function Text({ d, section }) {
  const at = useRef(null);
  useEffect(() => { at.current?.scrollIntoView?.({ block: 'start' }); }, [section]);
  const about = [d.versions && tr('Versions: {versions}', { versions: d.versions }), d.checked && tr('Checked in {when}', { when: d.checked }), d.cwe.length > 0 && `CWE ${d.cwe.join(', ')}`, d.owasp.length > 0 && `OWASP ${d.owasp.join(', ')}`].filter(Boolean);
  return (
    <div className="space-y-6 text-body leading-relaxed text-slate-400" lang="en">
      {about.length > 0 && <p className="text-note text-slate-500">{about.join(' · ')}</p>}
      {d.intro && <PageText text={d.intro} />}
      {d.sections.map((s) => (
        <section key={s.id} ref={s.id === section ? at : null} className="scroll-mt-4 space-y-3">
          <h3 className="text-lead font-medium text-slate-200">{s.title}</h3>
          <PageText text={s.text} />
        </section>
      ))}
    </div>
  );
}

/** Who has read it here, and how: put in front of them, or opened because they wanted to know. */
export function howUsed(used, nameOf) {
  if (!used) return tr('no agent has read it yet in this project');
  const who = used.agents.map((id) => (id === 'reviewer' ? tr('who reviews the changes') : id === 'assistant' ? 'Alfred' : nameOf(id)));
  const names = who.length > 3 ? tr('{names} and {n} more', { names: who.slice(0, 2).join(', '), n: who.length - 2 }) : who.join(', ');
  return filled(tr('read {n} times, opened on purpose {m}; the last {when}: {names}'), { n: used.given + used.opened, m: used.opened, when: <Ago ts={used.last} />, names });
}

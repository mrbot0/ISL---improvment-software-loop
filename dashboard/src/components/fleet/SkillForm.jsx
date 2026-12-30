import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { Resource } from '../Resource.jsx';
import Overlay from './Overlay.jsx';
import Edits from '../Edits.jsx';

/** A skill written here: a new one, or the one in `skill`. `onSave` answers whether it was taken, so a refusal keeps the text. */
export default function SkillForm({ skill = null, longest, busy, onSave, onClose }) {
  const title = skill ? tr('Change the skill') : tr('New skill');
  const old = useResource(`skill-text:${skill?.name}:${skill?.updatedAt ?? ''}`, () => api.skillText(skill.name), { enabled: !!skill });
  return (
    <Overlay side wide label={title} onClose={onClose}>
      <header className="border-b border-ink-800 px-5 py-4 text-body leading-relaxed text-slate-400">
        <h2 className="text-lead font-semibold text-white">{title}</h2>
        <p className="mt-1">{tr('Something an agent should know, and does not need at every step: how a thing is done here, the rules of your trade, the steps of a piece of work.')}</p>
      </header>
      {skill ? <Resource {...old} rows={6}>{(d) => <Fields start={{ title: skill.title, about: skill.about, text: d.text }} {...{ longest, busy, onSave, onClose }} />}</Resource>
        : <Fields start={{ title: '', about: '', text: '' }} fresh {...{ longest, busy, onSave, onClose }} />}
    </Overlay>
  );
}

function Fields({ start, fresh = false, longest, busy, onSave, onClose }) {
  const [form, setForm] = useState(start);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const headed = fresh && /^\s*---\r?\n[\s\S]*?\r?\n---/.test(form.text); // a whole SKILL.md says its name by itself
  const ready = form.text.trim().length >= 40 && (headed || (form.title.trim().length > 1 && form.about.trim().length >= 10));
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave({ title: form.title.trim(), about: form.about.trim(), text: form.text }); }} className="flex min-h-0 flex-1 flex-col text-body text-slate-400">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <label className="block">
          {tr('Name')}
          <input required={!headed} maxLength={80} className="input mt-1" value={form.title} onChange={set('title')} placeholder={tr('For example: Amounts and rounding')} />
        </label>
        <label className="block">
          {tr('When it is needed, in one line')}
          <input required={!headed} maxLength={200} className="input mt-1" value={form.about} onChange={set('about')} placeholder={tr('For example: before you touch a price, a refund or a rounding')} />
          <span className="mt-1 block text-slate-500">{tr('This line is always in front of the agent: from it, it decides whether to open the skill.')}</span>
        </label>
        <label className="block">
          {tr('What the agent should know')}
          <textarea required rows={18} maxLength={longest} spellCheck={false} className="input mt-1 resize-y font-mono text-body leading-relaxed" value={form.text} onChange={set('text')} />
          <span className="mt-1 flex flex-wrap justify-between gap-2 text-slate-500">
            <span>{fresh ? tr('You can also paste a whole SKILL.md: name and line are read from its head.') : ''}</span>
            <span className="tabular-nums">{tr('{n} of {m} characters', { n: form.text.length, m: longest })}</span>
          </span>
        </label>
      </div>
      <footer className="flex flex-wrap justify-end gap-3 border-t border-ink-800 px-5 py-3">
        {!fresh && <Edits />}
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || !ready}>{fresh ? tr('Add the skill') : tr('Save')}</button>
      </footer>
    </form>
  );
}

import { useState } from 'react';
import Chips from '../runs/Chips.jsx';
import { t as tr } from '../../i18n.js';

const BEST = 'best', ALL = 'all';

/** A question for who looks online. `onAsk` answers whether it was taken, so a refusal keeps the text. */
export default function AskOnline({ researchers, start = null, busy, onAsk, onClose }) {
  const [form, setForm] = useState({ question: start?.question ?? '', why: start?.why ?? '', to: BEST, depth: start?.depth ?? 'quick' });
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const on = researchers.filter((r) => r.enabled);
  const send = async (e) => {
    e.preventDefault();
    const taken = await onAsk({
      question: form.question.trim(), why: form.why.trim() || null, depth: form.depth, again: !!start,
      ...(form.to === ALL ? { everybody: true } : form.to === BEST ? {} : { to: form.to }),
    });
    if (taken) onClose();
  };
  return (
    <form onSubmit={send} className="card space-y-3 p-4 text-[12px] text-slate-400" aria-label={tr('Ask a question')}>
      <label className="block">
        {tr('What do you want to know?')}
        <textarea autoFocus required rows={2} minLength={10} maxLength={1200} className="input mt-1 resize-y" value={form.question} onChange={(e) => set('question')(e.target.value)} placeholder={tr('For example: which libraries write PDF invoices, and which are still maintained?')} />
      </label>
      <label className="block">
        {tr('What the answer is for (optional)')}
        <textarea rows={2} maxLength={1500} className="input mt-1 resize-y" value={form.why} onChange={(e) => set('why')(e.target.value)} />
      </label>
      <p>{tr('The question goes to the search engines: do not write names of customers, passwords or anything else that has to stay inside.')}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label>
          {tr('Who looks')}
          <select className="input mt-1 block w-auto max-w-full" value={form.to} onChange={(e) => set('to')(e.target.value)}>
            <option value={BEST}>{tr('The most suited of those who are free')}</option>
            {on.length > 1 && <option value={ALL}>{tr('All of them together, each for its part')}</option>}
            {on.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <Chips label={tr('How deep')} value={form.depth} onChange={set('depth')} options={[{ id: 'quick', label: tr('A quick look') }, { id: 'deep', label: tr('A thorough study') }]} />
        <div className="flex-1" />
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || form.question.trim().length < 10}>{tr('Ask')}</button>
      </div>
    </form>
  );
}

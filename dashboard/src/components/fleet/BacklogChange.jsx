import { useId, useState } from 'react';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { CAN_GO } from './BacklogBoard.jsx';
import { STATUS } from './backlogWords.js';

/** The same change to all the entries chosen. Only what is filled in changes; the rest stays as it is in each. */
export default function BacklogChange({ count, areas, onChange, onClose }) {
  const [form, setForm] = useState({ priority: '', area: '', status: '' });
  const [busy, setBusy] = useState(false);
  const list = useId();
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const patch = {
    ...(form.priority !== '' && { priority: Math.min(100, Math.max(1, Number(form.priority))) }),
    ...(form.area.trim() && { area: form.area.trim() }),
    ...(form.status && { status: form.status }),
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const done = await onChange(patch);
    setBusy(false);
    if (done) onClose();
  };
  return (
    <form onSubmit={submit} data-not-lost aria-label={tr('Change the chosen entries')} className="flex flex-wrap items-end gap-3 border-b border-ink-800 bg-ink-800/40 px-4 py-3 text-body text-slate-400">
      <span role="status" className="self-center text-slate-200">{count === 1 ? tr('1 chosen') : tr('{n} chosen', { n: count })}</span>
      <label>{tr('Priority')}<input type="number" min="1" max="100" className="input mt-1 w-20" value={form.priority} onChange={set('priority')} /></label>
      <label>{tr('Part of the project')}<input className="input mt-1 w-40" list={list} maxLength={60} value={form.area} onChange={set('area')} /></label>
      <datalist id={list}>{areas.map((a) => <option key={a} value={a} />)}</datalist>
      <label>{tr('Status')}
        <select className="input mt-1 w-auto" value={form.status} onChange={set('status')}>
          <option value="">{tr('as it is')}</option>
          {CAN_GO.map((s) => <option key={s} value={s}>{tr(STATUS[s])}</option>)}
        </select>
      </label>
      <button type="submit" className="btn-primary" disabled={busy || !Object.keys(patch).length}><Icon name="check" /> {tr('Change them')}</button>
      <button type="button" className="btn-ghost" onClick={onClose}>{tr('Choose none')}</button>
    </form>
  );
}

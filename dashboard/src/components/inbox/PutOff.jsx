import { useState } from 'react';
import { t as tr } from '../../i18n.js';
import Dialog from '../Dialog.jsx';
import { morningOf } from './when.js';
import { addDays, dayText } from '../../dates.js';

const FURTHEST = 89; // days: the server goes no further than three months

/** Until a day of one's choice. */
export default function PutOff({ title, onPut, onClose }) {
  const [first, last] = [dayText(addDays(Date.now(), 1)), dayText(addDays(Date.now(), FURTHEST))];
  const [day, setDay] = useState('');
  return (
    <Dialog title={tr('Until when?')} message={title} onClose={onClose}>
      <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); onPut(morningOf(day)); onClose(); }}>
        <label className="block text-body text-slate-400">{tr('It comes back on the morning of')}
          <input data-autofocus type="date" required min={first} max={last} className="input mt-1" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
          <button type="submit" className="btn-primary" disabled={!day || day < first || day > last}>{tr('Put it off')}</button>
        </div>
      </form>
    </Dialog>
  );
}

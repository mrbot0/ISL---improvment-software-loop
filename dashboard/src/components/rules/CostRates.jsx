import { useState } from 'react';
import { api } from '../../api.js';
import { Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { useAction } from './hooks.js';
import { Field } from './parts.jsx';

const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'];
/** The server keeps prices per thousand tokens; providers publish them per million. */
const perMillion = (perThousand) => (perThousand == null ? '' : Number((perThousand * 1000).toPrecision(12)));
const perThousand = (price) => Number((Number(price || 0) / 1000).toPrecision(12));
const priced = (row) => row.in !== '' || row.out !== '';

/** What each model costs. Left empty, a model is "without a price": its calls are counted, its cost is not. */
export default function CostRates({ rates, used, toast, onSaved, onClose }) {
  const [currency, setCurrency] = useState(rates?.currency || 'EUR');
  const [rows, setRows] = useState(() => {
    const saved = rates?.models || {};
    const names = [...new Set([...(used || []).map((m) => m.key).filter((k) => k && k !== '(none)'), ...Object.keys(saved)])];
    return names.map((model) => ({ model, in: perMillion(saved[model]?.inPer1k), out: perMillion(saved[model]?.outPer1k) }));
  });
  const [name, setName] = useState('');
  const [busy, act] = useAction(toast);
  const set = (model, patch) => setRows(rows.map((r) => (r.model === model ? { ...r, ...patch } : r)));
  const add = () => { const model = name.trim(); if (model && !rows.some((r) => r.model === model)) setRows([...rows, { model, in: '', out: '' }]); setName(''); };

  const save = async (e) => {
    e.preventDefault();
    // The server replaces the whole list, so every price goes back with it.
    const models = Object.fromEntries(rows.filter(priced).map((r) => [r.model, { inPer1k: perThousand(r.in), outPer1k: perThousand(r.out) }]));
    if (await act(() => api.setCostRates({ currency, models }), tr('Prices saved'))) { onSaved(); onClose(); }
  };

  return (
    <form className="space-y-3 border-t border-ink-800 pt-3" onSubmit={save}>
      <p className="text-[12px] leading-relaxed text-slate-400">{tr('Write what your provider asks for one million tokens. Use 0 for a model that is free, and leave the field empty when you do not know.')}</p>
      <Field label={tr('Currency')}>
        <select className="input w-28" value={currency} onChange={(e) => setCurrency(e.target.value)}>{[...new Set([...CURRENCIES, currency])].map((c) => <option key={c} value={c}>{c}</option>)}</select>
      </Field>
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="table">
            <thead><tr><th scope="col">{tr('Model')}</th><th scope="col">{tr('Text sent, per million')}</th><th scope="col">{tr('Text received, per million')}</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.model}>
                  <td className="break-all">{r.model}</td>
                  {[['in', 'Price of the text sent to {model}'], ['out', 'Price of the text received from {model}']].map(([k, label]) => (
                    <td key={k}><input type="number" min="0" step="any" className="input w-28" aria-label={tr(label, { model: r.model })} value={r[k]} onChange={(e) => set(r.model, { [k]: e.target.value })} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-2">
        <Field label={tr('Another model')} className="min-w-0 flex-1 basis-44"><input className="input" value={name} spellCheck={false} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} /></Field>
        <button type="button" className="btn-ghost" disabled={!name.trim()} onClick={add}>{tr('Add')}</button>
      </div>
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>{busy && <Spinner />}{tr('Save the prices')}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
      </div>
    </form>
  );
}

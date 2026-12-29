import { useMemo } from 'react';
import { TRADES, pluginsOf, tradeOf } from './trades.js';
import { t as tr } from '../../i18n.js';

/** With a plugin the agents become a hundred: a word, what they do and where they come from are enough to find one. */
export default function FindAgents({ wanted, onChange, agents, shown, rows, children }) {
  const { text, trade, from } = wanted;
  const plugins = useMemo(() => pluginsOf(agents), [agents]);
  const trades = Object.keys(TRADES).filter((t) => agents.some((a) => tradeOf(a) === t));
  return (
    <div className="flex flex-wrap items-center gap-3 text-body" role="search">
      {(!rows || text) && <input type="search" value={text} onChange={(e) => onChange({ text: e.target.value })} aria-label={tr('Find an agent')} placeholder={tr('Find an agent')} className="input w-56 py-1 text-body" />}
      {trades.length > 1 && (
        <div role="group" aria-label={tr('What they do')} className="flex flex-wrap rounded-lg border border-ink-700 p-0.5">
          {['all', ...trades].map((t) => (
            <button key={t} type="button" aria-pressed={trade === t} onClick={() => onChange({ trade: t })} className={`rounded px-2.5 py-1 ${trade === t ? 'bg-ink-700 text-slate-100' : 'text-slate-400 hover:text-slate-200'}`}>{t === 'all' ? tr('All the agents') : tr(TRADES[t].group)}</button>
          ))}
        </div>
      )}
      {plugins.length > 0 && (
        <select className="input w-auto py-1 text-body" aria-label={tr('Where they come from')} value={from} onChange={(e) => onChange({ from: e.target.value })}>
          <option value="">{tr('From everywhere')}</option>
          <option value="isl">{tr('Come with ISL')}</option>
          {plugins.map((p) => <option key={p.name} value={p.name}>{p.title}</option>)}
        </select>
      )}
      {children}
      <span role="status" className="text-slate-500">{shown < agents.length ? tr('{n} of {m} shown', { n: shown, m: agents.length }) : ''}</span>
    </div>
  );
}

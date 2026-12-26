import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { say } from '../../serverText.js';
import { Panel, TONE_TEXT, num, took, tone } from '../metrics/parts.jsx';
import { Resource } from '../Resource.jsx';
import { SavedTable } from '../Saved.jsx';
import { ago } from '../ui.jsx';

const AT_ONCE = 4;

/** The same exercises for every model, and the mark each one got. */
export default function Bench({ toast }) {
  const res = useResource('models-bench', api.modelsBench, { interval: SAFETY_NET_MS });
  return (
    <Panel title={tr('The same exercises for every model')} note={tr('small programs to correct, with tests the model does not see')}>
      <Resource {...res} rows={3}>{(d) => <Board d={d} toast={toast} />}</Resource>
    </Panel>
  );
}

function Board({ d, toast }) {
  const [chosen, setChosen] = useState([]);
  const [busy, setBusy] = useState(false);
  const during = async (work) => {
    setBusy(true);
    try { await work(); invalidateResource('models-bench'); } catch (e) { toast?.(e.message, { type: 'error' }); } finally { setBusy(false); }
  };
  const flip = (m) => setChosen((c) => (c.includes(m) ? c.filter((x) => x !== m) : [...c, m]));
  const title = (id) => { const e = d.exercises.find((x) => x.id === id); return e ? say(e.title) : id; };
  return (
    <div className="space-y-3">
      {d.running ? (
        <div className="flex flex-wrap items-center gap-3 text-[12px] text-slate-300" role="status">
          <span className="min-w-0 flex-1">{d.running.model ? tr('{model} is doing: {exercise}', { model: d.running.model, exercise: title(d.running.task) }) : tr('The exercises are being prepared')} · {tr('{n} of {of}', { n: d.running.done, of: d.running.total })}</span>
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => during(api.stopBench)}>{tr('Stop')}</button>
        </div>
      ) : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); during(async () => { await api.startBench(chosen); setChosen([]); }); }}>
          <fieldset>
            <legend className="text-[12px] text-slate-400">{tr('Which models do them now? At most {n} at a time.', { n: AT_ONCE })}</legend>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
              {d.models.map((m) => (
                <label key={m} className="flex min-w-0 items-center gap-2 text-[12px] text-slate-300">
                  <input type="checkbox" checked={chosen.includes(m)} disabled={!chosen.includes(m) && chosen.length >= AT_ONCE} onChange={() => flip(m)} />
                  <span className="break-all font-mono">{m}</span>
                </label>
              ))}
              {!d.models.length && <p className="text-[12px] text-slate-500">{tr('No model can be used now.')}</p>}
            </div>
          </fieldset>
          <button type="submit" className="btn-ghost" disabled={busy || !chosen.length}>{tr('Give them the exercises')}</button>
          <p className="text-[11px] text-slate-500">{tr('It uses the models as a run would, so it takes time and tokens. Your project is not touched, and nothing of it is shown to the models.')}</p>
        </form>
      )}
      {d.board.length > 0 && (
        <SavedTable name={tr('The same exercises for every model')}>
          <table className="w-full min-w-[720px] text-left text-[12px]">
            <thead>
              <tr className="align-bottom text-[11px] text-slate-500">
                <th className="py-1.5 pr-3 font-medium">{tr('Model')}</th>
                <th className="pr-3 text-right font-medium">{tr('Average mark')}</th>
                {d.exercises.map((e) => <th key={e.id} className="pr-3 text-right font-medium">{say(e.title)}</th>)}
                <th className="pr-3 text-right font-medium">{tr('Time')}</th>
                <th className="text-right font-medium">{tr('Tokens')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-800 tabular-nums text-slate-400">
              {d.board.map((b) => (
                <tr key={b.model}>
                  <th scope="row" className="py-2 pr-3 font-normal"><span className="break-all font-mono text-slate-200">{b.model}</span><span className="block text-[11px] text-slate-500">{ago(b.at)}{!b.installed && ` · ${tr('not here any more')}`}</span></th>
                  <td className="pr-3 text-right"><span className={TONE_TEXT[tone(b.average)]}>{b.average ?? '—'}</span>{b.before != null && b.before !== b.average && <span className="block text-[11px] text-slate-500">{tr('it was {n}', { n: b.before })}</span>}</td>
                  {d.exercises.map((e) => <Mark key={e.id} m={b.marks.find((x) => x.task === e.id)} />)}
                  <td className="pr-3 text-right">{took(b.ms)}</td>
                  <td className="text-right">{num(b.tokens)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SavedTable>
      )}
    </div>
  );
}

const Mark = ({ m }) => (
  <td className="pr-3 text-right">
    {!m ? '—' : <><span className={TONE_TEXT[tone(m.mark)]}>{m.mark ?? tr('not judged')}</span>{m.note && <span className="block text-[11px] text-slate-500">{say(m.note)}</span>}</>}
  </td>
);

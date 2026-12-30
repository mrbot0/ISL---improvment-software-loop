import { useState } from 'react';
import { api } from '../../api.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { say } from '../../serverText.js';
import { Panel, TONE_TEXT, took, tone } from '../metrics/parts.jsx';
import { Resource } from '../Resource.jsx';
import Table from '../table/Table.jsx';
import { Ago } from '../ui.jsx';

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
        <div className="flex flex-wrap items-center gap-3 text-body text-slate-300" role="status">
          <span className="min-w-0 flex-1">{d.running.model ? tr('{model} is doing: {exercise}', { model: d.running.model, exercise: title(d.running.task) }) : tr('The exercises are being prepared')} · {tr('{n} of {of}', { n: d.running.done, of: d.running.total })}</span>
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => during(api.stopBench)}>{tr('Stop')}</button>
        </div>
      ) : (
        <form className="space-y-2" data-not-lost onSubmit={(e) => { e.preventDefault(); during(async () => { await api.startBench(chosen); setChosen([]); }); }}>
          <fieldset>
            <legend className="text-body text-slate-400">{tr('Which models do them now? At most {n} at a time.', { n: AT_ONCE })}</legend>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-2">
              {d.models.map((m) => (
                <label key={m} className="flex min-w-0 items-center gap-2 text-body text-slate-300">
                  <input type="checkbox" checked={chosen.includes(m)} disabled={!chosen.includes(m) && chosen.length >= AT_ONCE} onChange={() => flip(m)} />
                  <span className="break-all font-mono">{m}</span>
                </label>
              ))}
              {!d.models.length && <p className="text-body text-slate-500">{tr('No model can be used now.')}</p>}
            </div>
          </fieldset>
          <button type="submit" className="btn-ghost" disabled={busy || !chosen.length}>{tr('Give them the exercises')}</button>
          <p className="text-note text-slate-500">{tr('It uses the models as a run would, so it takes time and tokens. Your project is not touched, and nothing of it is shown to the models.')}</p>
        </form>
      )}
      {d.board.length > 0 && (
        <Table id="bench" name={tr('The same exercises for every model')} rows={d.board} rowKey={(b) => b.model} columns={[
          { key: 'model', label: tr('Model'), main: true, filter: 'text', render: (b) => <><span className="break-all font-mono">{b.model}</span><span className="block text-note text-slate-500"><Ago ts={b.at} />{!b.installed && ` · ${tr('not here any more')}`}</span></> },
          { key: 'average', label: tr('Average mark'), num: true, render: (b) => <><span className={TONE_TEXT[tone(b.average)]}>{b.average ?? '—'}</span>{b.before != null && b.before !== b.average && <span className="block text-note text-slate-500">{tr('it was {n}', { n: b.before })}</span>}</> },
          ...d.exercises.map((e) => ({ key: e.id, label: say(e.title), num: true, value: (b) => markOf(b, e)?.mark, render: (b) => <Mark m={markOf(b, e)} /> })),
          { key: 'ms', label: tr('Time'), num: true, render: (b) => took(b.ms) },
          { key: 'tokens', label: tr('Tokens'), num: true },
        ]} />
      )}
    </div>
  );
}

const markOf = (b, e) => b.marks.find((x) => x.task === e.id);
const Mark = ({ m }) => (!m ? '—' : <><span className={TONE_TEXT[tone(m.mark)]}>{m.mark ?? tr('not judged')}</span>{m.note && <span className="block text-note text-slate-500">{say(m.note)}</span>}</>);

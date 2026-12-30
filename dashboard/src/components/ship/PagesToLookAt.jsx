import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { say } from '../../serverText.js';
import { Resource } from '../Resource.jsx';
import { CardHead } from '../ui.jsx';
import Edits from '../Edits.jsx';

/** Which pages of the project are opened and photographed at every run that touches its interface. */
export default function PagesToLookAt({ toast }) {
  const res = useResource('looks', api.looks, { interval: SAFETY_NET_MS });
  return (
    <section className="card">
      <CardHead title={tr('Pages to look at')}><span className="text-note text-slate-500">{tr('before and after every change to the interface')}</span></CardHead>
      <div className="p-3"><Resource {...res} rows={2}>{(d) => <Pages key={d.pages.join()} d={d} toast={toast} onSaved={res.refetch} />}</Resource></div>
    </section>
  );
}

function Pages({ d, toast, onSaved }) {
  const [text, setText] = useState(d.pages.join('\n'));
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await api.setLookPages(text.split('\n')); toast?.(tr('Saved'), { type: 'success' }); onSaved(); } catch (err) { toast?.(err.message, { type: 'error' }); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={save} className="space-y-2">
      {d.why && <p className="text-body text-warn">{tr('Now they are not looked at: {why}.', { why: say(d.why) })}</p>}
      <label className="block text-body text-slate-300">
        {tr('One page for each line, as it is in the address. Five at most.')}
        <textarea className="input mt-1 w-full font-mono" rows={3} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} placeholder="/" />
      </label>
      <p className="text-note text-slate-500">{tr('They are opened in the browser of this machine, on a wide screen and on a phone, and can reach nothing else. The pictures are in the details of each run.')}</p>
      <button type="submit" className="btn-ghost" disabled={busy || text.trim() === d.pages.join('\n')}>{tr('Save')}</button>
      <Edits dirty={text.trim() !== d.pages.join('\n')} onUndo={() => setText(d.pages.join('\n'))} />
    </form>
  );
}

import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { useInstall } from '../../install.js';
import { markOfThis, turnOffPush, turnOnPush, whyNotPush } from '../../push.js';
import { say } from '../../serverText.js';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Ago, filled, Spinner } from '../ui.jsx';

const WHY = {
  address: 'It works only when ISL is opened with an https address, or on the computer where it runs.',
  install: 'On an iPhone or an iPad, first add ISL to the Home screen: open the Share menu and choose "Add to Home Screen". Then open it from there.',
  browser: 'This browser cannot do it.',
  denied: 'This browser has been told not to show notifications of this address. You can change it next to the address, in the settings of the page.',
};

/** Being told things with the page closed, on each browser and phone separately. */
export default function PushChoice() {
  const toast = useToast();
  const devices = useResource('push.devices', () => api.pushDevices());
  const [mark, setMark] = useState(null);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState(whyNotPush);
  const install = useInstall();
  useEffect(() => { let there = true; markOfThis().then((m) => { if (there) setMark(m); }, () => {}); return () => { there = false; }; }, [devices.data]);
  const list = devices.data?.devices || [];
  const mine = mark && list.find((d) => d.mark === mark);

  const act = (work, done) => async () => {
    setBusy(true);
    try {
      const got = await work();
      if (done) toast(typeof done === 'function' ? done(got) : done, { type: 'success' });
    } catch (e) { toast(say(e.message), { type: 'error' }); }
    setWhy(whyNotPush());
    setBusy(false);
    devices.refetch();
  };
  const turnOn = async () => { if (!await turnOnPush(devices.data.key)) throw new Error('The browser was not given the permission.'); };

  return (
    <details className="card text-body">
      <summary className="cursor-pointer px-4 py-2.5 text-slate-300">
        {tr('With the page closed')}
        <span className="ml-2 text-slate-500">{mine ? tr('on, in this browser') : list.length ? (list.length === 1 ? tr('on, on another device') : tr('on, on {n} other devices', { n: list.length })) : tr('off')}</span>
      </summary>
      <div className="space-y-3 border-t border-ink-800 px-4 py-3">
        <p className="text-slate-400">{tr('ISL can tell you things on this computer or on your phone when its page is closed. The message passes through the service of who makes the browser, which cannot read it.')}</p>
        <Resource {...devices} rows={1}>
          {() => (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {!mine && !why && <button type="button" className="btn-primary" disabled={busy} onClick={act(turnOn, tr('From now on you are told here too'))}>{busy && <Spinner />} {tr('Turn on in this browser')}</button>}
                {install && <button type="button" className="btn-ghost" onClick={install}>{tr('Install ISL as an app')}</button>}
              </div>
              {!mine && why && <p className="text-slate-400">{tr(WHY[why])}</p>}
              {list.length > 0 && (
                <ul aria-label={tr('Where you are told')} className="divide-y divide-ink-800 border-t border-ink-800">
                  {list.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                      <div className="min-w-0 flex-1 basis-40">
                        <div className="text-slate-200">{d.name}{d === mine && <span className="ml-2 text-slate-500">{tr('this browser')}</span>}</div>
                        <div className="text-note text-slate-500">
                          {d.lastAt ? (d.lastAnswer === 'sent' ? filled(tr('last message {when}'), { when: <Ago ts={d.lastAt} /> }) : tr('the last message did not arrive: {why}', { why: say(d.lastAnswer) })) : tr('no message yet')}
                        </div>
                      </div>
                      <select className="input w-auto" aria-label={tr('What to tell {name}', { name: d.name })} value={d.everything ? 'all' : 'loud'} disabled={busy} onChange={(e) => act(() => api.changePushDevice(d.id, { everything: e.target.value === 'all' }))()}>
                        <option value="loud">{tr('Warnings and errors')}</option>
                        <option value="all">{tr('Everything')}</option>
                      </select>
                      <button type="button" className="btn-ghost" disabled={busy} onClick={act(() => api.tryPushDevice(d.id).then(({ answer }) => { if (answer !== 'sent') throw new Error(answer); }), tr('Sent: it should appear in a moment'))}>{tr('Try it')}</button>
                      <button type="button" className="btn-ghost" disabled={busy} aria-label={tr('Turn off: {name}', { name: d.name })} onClick={act(() => (d === mine ? turnOffPush() : api.removePushDevice(d.id)))}>{tr('Turn off')}</button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-note text-slate-500">{tr('The kinds you left out and the hours of silence count here too.')}</p>
            </>
          )}
        </Resource>
      </div>
    </details>
  );
}

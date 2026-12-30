import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Note, Panel, State } from '../rules/parts.jsx';
import { Resource } from '../Resource.jsx';
import { Ago, filled, Spinner } from '../ui.jsx';
import { useAction } from './useAction.js';

/** The machines that take turns: which one is at work, and whether another one could go on from here. */
export default function AdminMachines() {
  const res = useResource('admin:machines', api.machines, { interval: 5000 });
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const [to, setTo] = useState(null);
  const pass = async () => {
    const yes = await confirm({
      title: tr('Let another machine go on?'),
      message: tr('ISL stops here, keeps the work that was being done, and starts on the other machine: a few seconds, or up to a minute if a run has to be put away. Nobody has to sign in again.'),
      confirmLabel: tr('Let it go on'),
    });
    if (!yes) return;
    const done = await run('pass', api.handOver);
    if (done) setTo(done.to);
  };
  return (
    <Resource {...res} rows={4}>
      {(d) => (!d.kept ? <Alone /> : (
        <div className="space-y-4">
          <Panel
            title={tr('Machines that take turns')}
            subtitle={tr('One is at work. The others keep a copy of the data and take its place when it leaves, or when it has not been heard for three quarters of a minute.')}
            action={<button type="button" className="btn-ghost" disabled={!!busy || !!to || !d.machines.some((m) => m.ready)} onClick={pass}>{busy && <Spinner />} {tr('Let another one go on')}</button>}
          >
            {to && <Note tone="good" role="status">{tr('ISL goes on on {name}. This page comes back by itself when the address leads there.', { name: to.join(', ') })}</Note>}
            {!d.machines.length && <p className="text-body text-slate-500">{tr('ISL has just started here: who else there is will be known in a moment.')}</p>}
            {d.machines.length === 1 && <Note tone="warn">{tr('There is no other machine: if this one stops, nobody goes on.')}</Note>}
            <ul className="divide-y divide-ink-800">
              {d.machines.map((m, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-body">
                  <span className="min-w-0 flex-1 basis-40 break-words text-slate-200">{m.name} <span className="text-slate-500">· ISL {m.version}</span></span>
                  <Now m={m} />
                  {m.trouble && <p className="basis-full text-warn">{say(m.trouble)}</p>}
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title={tr('The copy in PostgreSQL')} subtitle={tr('What changes goes there within a few seconds, closed with ISL_SECRET_KEY: who looks after that database cannot read it.')}>
            <Copy copy={d.copy} />
          </Panel>
          {confirmUI}
        </div>
      ))}
    </Resource>
  );
}

function Now({ m }) {
  if (m.atWork) return <State ok>{tr('at work')}</State>;
  if (m.ready) return <span className="text-slate-400">{tr('ready to go on')}</span>;
  if (m.trouble) return <State>{tr('it cannot take its turn')}</State>;
  if (m.seenMs >= 30_000) return <State>{filled(tr('last heard {when}'), { when: <Ago ts={Date.now() - m.seenMs} /> })}</State>;
  return <span className="text-slate-400">{tr('receiving the data')}</span>;
}

function Copy({ copy }) {
  if (!copy) return <p className="text-body text-slate-500">{tr('The first one is being made.')}</p>;
  return (
    <>
      <p className="text-lead text-slate-200">{filled(tr('Up to date {when}.'), { when: <Ago ts={copy.at} /> })}</p>
      {copy.late > 0 && <Note>{tr('{n} big databases change all the time, and are copied more seldom: they may be a few minutes behind.', { n: copy.late })}</Note>}
      {copy.error && <Note tone="warn" role="status">{tr('The last time it could not be made: {why}. If it goes on, ISL stops here, because another machine may start.', { why: say(copy.error) })}</Note>}
    </>
  );
}

const Alone = () => (
  <Panel title={tr('Machines that take turns')} subtitle={tr('ISL is on this machine only: if it stops, nobody goes on.')}>
    <p className="max-w-2xl text-body leading-relaxed text-slate-400">{tr('With a PostgreSQL database two or more machines can take turns: one works, and another goes on when it stops. It is chosen in the environment of ISL, with ISL_POSTGRES: how to do it is in ISL.md, under several machines.')}</p>
  </Panel>
);

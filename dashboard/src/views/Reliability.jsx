import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { CardHead, Empty, PageHeader, Spinner, ago } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { Resource } from '../components/Resource.jsx';
import FlakyTests from '../components/ship/FlakyTests.jsx';
import RegressionHunt from '../components/ship/RegressionHunt.jsx';
import { useAction } from '../components/ship/useAction.js';
import { APPLY_TO, SEVERITY, word } from '../components/ship/words.js';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

/** How the fleet is failing, and what can be done about it. */
export default function Reliability({ managers, toast }) {
  const res = useResource('reliability:state', api.reliability, { interval: SAFETY_NET_MS });
  const [busy, run] = useAction();
  const health = (managers?.briefs || []).find((b) => b.name === 'Reliability')?.stats?.health;

  const analyse = async () => {
    const r = await run('analyse', api.reliabilityDistill);
    // The answer arrives with an event, which refreshes the page.
    if (r) toast?.(r.busy ? tr('It is already working on it') : tr('Looking at the errors. The suggestions show up here when they are ready.'), { type: 'info' });
  };
  const act = async (id, action) => {
    const r = await run(id, () => api.reliabilitySignal(id, action));
    if (r && action === 'apply') toast?.(r.applied ? tr('Applied: {what}', { what: r.applied }) : tr('Noted'), { type: 'success' });
    res.refetch();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Reliability')} subtitle={tr('What goes wrong in the fleet, and what to do about it.')} />
      <Resource {...res} isEmpty={(d) => !d} rows={6}>
        {(d) => (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label={tr('Reliability')} value={health == null ? '—' : `${health}/100`} tone={health == null ? undefined : health >= 80 ? 'ok' : health >= 50 ? 'warn' : 'bad'} />
              <Stat label={tr('Errors in 24 hours')} value={d.errors24h} tone={d.errors24h ? 'warn' : 'ok'} />
              <Stat label={tr('Open anomalies')} value={d.anomalies.length} tone={d.anomalies.length ? 'bad' : 'ok'} />
              <Stat label={tr('Suggestions')} value={d.signals.length} tone={d.signals.length ? 'warn' : 'ok'} />
            </dl>
            <Suggestions signals={d.signals} busy={busy} onAnalyse={analyse} onAct={act} />
            <Outcomes outcomes={d.outcomes || []} busy={busy} onUndo={(id) => act(id, 'undo')} />
          </div>
        )}
      </Resource>

      <RegressionHunt />
      <FlakyTests />

      {res.data && <Errors data={res.data} />}
    </div>
  );
}

function Suggestions({ signals, busy, onAnalyse, onAct }) {
  return (
    <section className="card">
      <CardHead title={tr('Suggestions')}>
        <button type="button" disabled={!!busy} onClick={onAnalyse} className="btn-ghost">{busy === 'analyse' ? <Spinner /> : <Icon name="spark" />} {tr('Ask for advice')}</button>
      </CardHead>
      {signals.length === 0
        ? <Empty title={tr('No suggestions')} hint={tr('When the agents keep failing in the same way, what to change shows up here.')} />
        : (
          <ul className="divide-y divide-ink-800">
            {signals.map((s) => {
              const changes = s.applyTo && s.applyTo !== 'none' && s.patch ? Object.entries(s.patch).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ') : null;
              return (
                <li key={s.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="text-[12px] text-slate-300">{say(s.recommendation)}</p>
                    <p className="mt-0.5 break-words text-[11px] text-slate-500">
                      {[s.agentId && tr('Agent: {name}', { name: s.agentId }), s.confidence != null && tr('sure at {n}%', { n: s.confidence }), changes ? `${word(APPLY_TO, s.applyTo)} (${changes})` : tr('to be looked at by a person')].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" disabled={!!busy} onClick={() => onAct(s.id, 'apply')} className={changes ? 'btn-primary' : 'btn-ghost'}>{busy === s.id ? <Spinner /> : <Icon name="check" />} {changes ? tr('Apply') : tr('Noted')}</button>
                    <button type="button" disabled={!!busy} onClick={() => onAct(s.id, 'dismiss')} className="btn-ghost">{tr('Dismiss')}</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
    </section>
  );
}

const VERDICT = {
  trial: { label: 'on trial', cls: 'text-sky-300' }, helped: { label: 'it helped', cls: 'text-emerald-300' }, same: { label: 'it changed nothing', cls: 'text-slate-400' },
  worse: { label: 'it made things worse', cls: 'text-rose-300' }, unknown: { label: 'too little work to say', cls: 'text-slate-500' }, undone: { label: 'put back', cls: 'text-slate-500' },
};

/** A correction is on trial until there is enough work to compare: only what helped is taught to the agents. */
function Outcomes({ outcomes, busy, onUndo }) {
  if (!outcomes.length) return null;
  return (
    <section className="card">
      <CardHead title={tr('Did the corrections help?')} />
      <ul className="divide-y divide-ink-800">
        {outcomes.map((o) => {
          const v = VERDICT[o.verdict] || VERDICT.unknown;
          return (
            <li key={o.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5 text-[12px]">
              <div className="min-w-0 flex-1 basis-64">
                <p className="text-slate-300">{say(o.what)}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  <span className={v.cls}>{tr(v.label)}</span>
                  {o.before != null && ` · ${o.after != null ? tr('from {before}% to {after}%', { before: o.before, after: o.after }) : tr('it was at {before}%', { before: o.before })}`}
                  {` · ${ago(o.appliedAt)}`}
                </p>
              </div>
              {o.undo && o.verdict !== 'undone' && <button type="button" disabled={!!busy} onClick={() => onUndo(o.id)} className="btn-ghost">{busy === o.id ? <Spinner /> : <Icon name="undo" />} {tr('Put it back as it was')}</button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Errors({ data: d }) {
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <CardHead title={tr('Errors that repeat')} />
          {d.clusters.length === 0 ? <Empty icon="check" title={tr('No errors')} hint={tr('Nothing has failed lately.')} /> : (
            <ul className="max-h-80 divide-y divide-ink-800 overflow-y-auto">
              {d.clusters.map((c) => (
                <li key={c.signature} className="px-3 py-2 text-[11px]">
                  <div className="flex items-center gap-2 text-slate-500">
                    <span className="font-medium text-rose-300">{c.count === 1 ? tr('once') : tr('{n} times', { n: c.count })}</span>
                    <span>{c.category}</span>
                    <span className="ml-auto">{ago(c.lastTs)}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 break-words text-slate-300">{c.sample}</p>
                  {c.agents?.length > 0 && <p className="mt-0.5 text-slate-500">{tr('Agents: {names}', { names: c.agents.join(', ') })}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <CardHead title={tr('Anomalies')} />
          {d.anomalies.length === 0 ? <Empty icon="check" title={tr('No anomalies')} hint={tr('No agent is behaving strangely.')} /> : (
            <ul className="max-h-80 divide-y divide-ink-800 overflow-y-auto">
              {d.anomalies.map((a) => (
                <li key={a.id} className="px-3 py-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className={`pill ${a.severity === 'critical' ? 'bg-rose-600/25 text-rose-200' : 'bg-amber-500/15 text-amber-300'}`}>{word(SEVERITY, a.severity)}</span>
                    <span className="ml-auto text-slate-500">{ago(a.ts)}</span>
                  </div>
                  <p className="mt-1 text-slate-300">{say(a.message)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {d.byAgent.length > 0 && (
        <section className="card">
          <CardHead title={tr('Errors by agent, last 24 hours')} />
          <ul className="flex flex-wrap gap-x-5 gap-y-1 p-3 text-[12px] text-slate-400">
            {d.byAgent.map((a) => <li key={a.agent}>{a.agent} <span className="font-medium tabular-nums text-slate-200">{a.count}</span></li>)}
          </ul>
        </section>
      )}
    </>
  );
}

const TONES = { ok: 'text-emerald-400', warn: 'text-amber-400', bad: 'text-rose-400' };
const Stat = ({ label, value, tone }) => (
  <div className="card p-3">
    <dt className="text-[11px] text-slate-500">{label}</dt>
    <dd className={`stat mt-1 ${TONES[tone] || 'text-white'}`}>{value}</dd>
  </div>
);

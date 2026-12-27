import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import { Resource } from '../components/Resource.jsx';
import { useResource } from '../hooks.js';
import { CardHead, Empty, PageHeader, Spinner, ago } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { useAction } from '../components/ship/useAction.js';
import { FINDING_KIND, SEVERITY, word } from '../components/ship/words.js';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const CLOUDS = { gcp: 'GCP', aws: 'AWS' };
const LEVEL = { high: 'bg-rose-500/15 text-rose-300', medium: 'bg-amber-500/15 text-amber-300', low: 'bg-slate-500/15 text-slate-400' };

/** A model sometimes answers with objects where sentences were asked for. */
const str = (x) => {
  if (x == null) return '';
  if (typeof x !== 'object') return String(x);
  if (x.risk && x.mitigation) return `${x.risk}: ${x.mitigation}`;
  return x.step || x.title || x.name || x.description || x.change || x.text || Object.values(x).filter((v) => typeof v === 'string').join(' ') || JSON.stringify(x);
};

/** Where the project is released, and whether its infrastructure still fits the code. */
export default function Cloud({ toast }) {
  const [tab, setTab] = useFilter('show', 'terraform');
  const [busy, run] = useAction();
  const res = useResource('cloud', api.cloudReport, { interval: SAFETY_NET_MS });

  // These work in the background and finish with an event that refreshes the page.
  const start = async (name, fn) => {
    const r = await run(name, fn);
    if (r) toast?.(r.busy ? tr('It is already working on it') : tr('Started. The result shows up here when it is ready.'), { type: 'info' });
  };
  const resolve = async (id) => { await run(`f${id}`, () => api.resolveTerraform(id)); res.refetch(); };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Where it is released')} subtitle={tr('What ISL found in the project about cloud and infrastructure, and how to release it there.')} />
      <Resource {...res} isEmpty={(d) => !d?.detection} emptyIcon="cloud" emptyTitle={tr('Nothing to show')} rows={4}>
        {(d) => {
          const { terraform = {}, clouds = [] } = d.detection;
          const findings = d.terraformFindings || [];
          return (
            <div className="space-y-4">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label={tr('Cloud found')} value={clouds.length ? clouds.map((c) => c.toUpperCase()).join(' + ') : '—'} />
                <Stat label={tr('Terraform files')} value={terraform.fileCount ?? terraform.files?.length ?? 0} />
                <Stat label={tr('Resources described')} value={terraform.resourceCount ?? 0} />
                <Stat label={tr('To put right')} value={findings.length} warn={findings.length > 0} />
              </dl>
              <div role="group" aria-label={tr('Sections')} className="flex gap-1">
                {[['terraform', 'Terraform'], ...Object.entries(CLOUDS)].map(([id, label]) => (
                  <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)} className={`rounded-lg px-3 py-1.5 text-[12px] ${tab === id ? 'bg-ink-800 text-white' : 'text-slate-400 hover:bg-ink-900'}`}>{label}</button>
                ))}
              </div>
              {tab === 'terraform'
                ? <Infrastructure terraform={terraform} findings={findings} busy={busy} onCheck={() => start('tf', api.terraformCheck)} onResolve={resolve} />
                : <Strategy key={tab} cloud={CLOUDS[tab]} found={d.detection[tab] || {}} plan={d.plans?.[tab]} busy={busy} onDefine={() => start('plan', () => api.defineStrategy(tab))} />}
            </div>
          );
        }}
      </Resource>
    </div>
  );
}

function Infrastructure({ terraform: t, findings, busy, onCheck, onResolve }) {
  const types = t.resourceTypes || [];
  return (
    <>
      <section className="card">
        <CardHead title={tr('Infrastructure in the project')}>
          {t.present && <button type="button" disabled={!!busy} onClick={onCheck} className="btn-primary">{busy === 'tf' ? <Spinner /> : <Icon name="play" />} {tr('Compare with the code')}</button>}
        </CardHead>
        {!t.present
          ? <Empty icon="box" title={tr('No Terraform in this project')} hint={tr('That is fine. You can still ask for a release plan: ISL reads whatever the project uses.')} />
          : (
            <div className="space-y-2 p-3 text-[11px] text-slate-400">
              <p>{tr('Providers: {names}', { names: (t.providers || []).join(', ') || '—' })}</p>
              {types.length > 0 && <p className="break-words text-slate-500">{types.slice(0, 16).join(', ')}{types.length > 16 ? '…' : ''}</p>}
              <ul className="max-h-52 space-y-0.5 overflow-y-auto rounded-lg border border-ink-800 bg-ink-950/40 p-2 font-mono">
                {(t.files || []).map((f) => <li key={f} className="break-all"><Icon name="file" /> {f}</li>)}
              </ul>
            </div>
          )}
      </section>
      <section className="card">
        <CardHead title={tr('Where infrastructure and code disagree')} />
        {findings.length === 0
          ? <Empty icon="check" title={tr('Nothing to put right')} hint={t.present ? tr('Every commit is compared with the infrastructure by itself.') : null} />
          : (
            <ul className="divide-y divide-ink-800">
              {findings.map((f) => (
                <li key={f.id} className="flex flex-wrap items-start gap-3 px-3 py-2.5">
                  <span className={`pill ${LEVEL[f.severity] || LEVEL.low}`}>{word(SEVERITY, f.severity)}</span>
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="text-[12px] text-slate-300">{say(f.message)}</p>
                    {f.suggestion && <p className="mt-0.5 text-[11px] text-emerald-300">{f.suggestion}</p>}
                    <p className="mt-0.5 break-all text-[11px] text-slate-500">{[f.relPath, f.kind && word(FINDING_KIND, f.kind), f.ts && ago(f.ts)].filter(Boolean).join(' · ')}</p>
                  </div>
                  <button type="button" disabled={!!busy} onClick={() => onResolve(f.id)} className="btn-ghost">{tr('Mark as solved')}</button>
                </li>
              ))}
            </ul>
          )}
      </section>
    </>
  );
}

function Strategy({ cloud, found, plan: p, busy, onDefine }) {
  const signals = found.signals || [];
  return (
    <>
      <section className="card">
        <CardHead title={tr('What ISL found about {cloud}', { cloud })}>
          <button type="button" disabled={!!busy} onClick={onDefine} className="btn-primary">{busy === 'plan' ? <Spinner /> : <Icon name="spark" />} {p ? tr('Write the plan again') : tr('Write a release plan')}</button>
        </CardHead>
        <div className="p-3 text-[12px] text-slate-400">
          {signals.length
            ? <ul className="list-disc space-y-0.5 pl-5">{signals.map((s, i) => <li key={i}>{str(s)}</li>)}</ul>
            : <p>{tr('No trace of {cloud} in this project. You can ask for a plan anyway.', { cloud })}</p>}
        </div>
      </section>
      {p ? (
        <section className="card">
          <CardHead title={tr('Release plan')}><span className="text-[11px] text-slate-500">{[p.strategy, p.environment, p.ts && ago(p.ts)].filter(Boolean).join(' · ')}</span></CardHead>
          <div className="space-y-3 p-3 text-[12px] text-slate-300">
            {p.summary && <p className="text-[13px] leading-relaxed">{str(p.summary)}</p>}
            <Part title={tr('Before you start')} items={p.prerequisites} />
            <Part title={tr('Steps')} items={p.steps} ordered />
            <Part title={tr('Changes to the infrastructure')} items={p.terraform} />
            <Part title={tr('How to go back')} items={p.rollback ? [p.rollback] : []} />
            <Part title={tr('Risks')} items={p.risks} />
          </div>
        </section>
      ) : <Empty icon="rocket" title={tr('No release plan yet')} hint={tr('ISL writes one for {cloud} from what the project really contains: the steps, the risks and how to go back.', { cloud })} />}
    </>
  );
}

function Part({ title, items, ordered }) {
  if (!items?.length) return null;
  const List = ordered ? 'ol' : 'ul';
  return (
    <div>
      <h3 className="text-[11px] font-medium text-slate-500">{title}</h3>
      {items.length === 1 && !ordered
        ? <p className="mt-1">{str(items[0])}</p>
        : <List className={`mt-1 space-y-1 pl-5 ${ordered ? 'list-decimal' : 'list-disc'}`}>{items.map((s, i) => <li key={i}>{str(s)}</li>)}</List>}
    </div>
  );
}

const Stat = ({ label, value, warn }) => (
  <div className="card p-3">
    <dt className="text-[11px] text-slate-500">{label}</dt>
    <dd className={`stat mt-1 ${warn ? 'text-amber-400' : 'text-white'}`}>{value}</dd>
  </div>
);

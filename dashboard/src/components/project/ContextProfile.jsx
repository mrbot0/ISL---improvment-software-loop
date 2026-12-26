import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { CardHead } from '../ui.jsx';

/** A model writes the profile: a list can come as a single sentence, and a sentence as an object. */
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const said = (v) => (v == null || typeof v === 'string' ? v : typeof v === 'object' ? Object.values(v).filter((x) => typeof x === 'string').join(': ') : String(v));

/** What ISL has understood of the project. Every agent reads this before it touches the code. */
export default function ContextProfile({ profile: p }) {
  const areas = list(p.areas).filter((a) => a?.name);
  const glossary = list(p.glossary).filter((g) => g?.term);
  return (
    <section className="card">
      <CardHead title={tr('What ISL has understood')} level={3} />
      <div className="space-y-4 p-4">
        {p.summary && <p className="text-[13px] leading-relaxed text-slate-300">{said(p.summary)}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Fact label={tr('What it is')} value={p.whatItIs} />
          <Fact label={tr('What it is for')} value={p.objective} />
          <Fact label={tr('Who uses it')} value={p.audience} />
          {list(p.stack).length > 0 && (
            <div>
              <h4 className="stat-label">{tr('Built with')}</h4>
              <ul className="mt-1 flex flex-wrap gap-1">{list(p.stack).map((s, i) => <li key={i} className="rounded-full bg-ink-800 px-2 py-0.5 text-[11px] text-slate-300">{said(s)}</li>)}</ul>
            </div>
          )}
        </div>
        <Fact label={tr('How it is put together')} value={p.architecture} />
        <Points label={tr('What must never break')} items={p.invariants} tone="text-rose-300" />
        <Points label={tr('Fragile places')} items={p.risks} tone="text-amber-300" />
        <Points label={tr('What people do with it')} items={p.keyFlows} />
        {areas.length > 0 && (
          <div>
            <h4 className="stat-label">{tr('Parts of the code')}</h4>
            <ul className="mt-1 grid gap-2 sm:grid-cols-2">
              {areas.map((a, i) => (
                <li key={i} className="rounded-lg border border-ink-800 bg-ink-950/40 p-2.5">
                  <div className="text-[12px] font-medium text-slate-300">{said(a.name)} {a.path && <code className="break-all font-mono text-[11px] font-normal text-slate-500">{said(a.path)}</code>}</div>
                  {a.responsibility && <p className="mt-0.5 text-[12px] text-slate-400">{said(a.responsibility)}</p>}
                  {a.cautions && <p className="mt-0.5 text-[11px] text-amber-300"><Icon name="alert" /> {said(a.cautions)}</p>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {glossary.length > 0 && (
          <div>
            <h4 className="stat-label">{tr('Words of the project')}</h4>
            <dl className="mt-1 grid gap-1.5 text-[12px] sm:grid-cols-2">
              {glossary.map((g, i) => <div key={i}><dt className="inline font-medium text-slate-300">{said(g.term)}</dt> <dd className="inline text-slate-500">{said(g.definition)}</dd></div>)}
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}

const Fact = ({ label, value }) => (value ? (
  <div>
    <h4 className="stat-label">{label}</h4>
    <p className="mt-0.5 text-[12px] leading-relaxed text-slate-300">{said(value)}</p>
  </div>
) : null);

const Points = ({ label, items, tone = 'text-slate-400' }) => (list(items).length ? (
  <div>
    <h4 className="stat-label">{label}</h4>
    <ul className={`mt-1 list-disc space-y-0.5 pl-5 text-[12px] leading-relaxed ${tone}`}>{list(items).map((x, i) => <li key={i}>{said(x)}</li>)}</ul>
  </div>
) : null);

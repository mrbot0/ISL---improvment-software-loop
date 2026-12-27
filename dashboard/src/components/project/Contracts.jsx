import { api } from '../../api.js';
import { invalidateResource } from '../../hooks.js';
import { useAction, useRights } from '../rules/hooks.js';
import { useToast } from '../Toast.jsx';
import Icon from '../Icon.jsx';
import { CardHead, Spinner, ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const STATE = {
  declared: { label: 'it exists', cls: 'text-emerald-300' },
  missing: { label: 'nobody answers there', cls: 'text-rose-300' },
  unknown: { label: 'cannot tell from the code', cls: 'text-slate-500' },
};

/** What the services ask each other, and whether the other side has it. */
export default function Contracts({ contracts: c }) {
  const [busy, act] = useAction(useToast());
  const { can } = useRights();
  if (!c?.calls.length) return null;
  const answer = (t) => (t.ok ? tr('it answers') : t.error ? say(t.error) : tr('error {n}', { n: t.status }));
  return (
    <section className="card">
      <CardHead title={tr('What they ask each other')} level={3}>
        {can('services.run') && <button type="button" className="btn-ghost" disabled={busy} onClick={async () => { if (await act(api.tryServices)) invalidateResource('services'); }}>{busy ? <Spinner /> : <Icon name="play" />} {tr('Try them now')}</button>}
      </CardHead>
      <p className="px-4 pt-3 text-[12px] text-slate-500">
        {tr('Read from the code. Trying them sends only requests that change nothing, to the services running on this computer.')}
        {c.triedAt && ` ${tr('Last tried {time}.', { time: ago(c.triedAt) })}`}
      </p>
      <ul className="divide-y divide-ink-800 p-2">
        {c.calls.map((x) => {
          const s = STATE[x.state] || STATE.unknown;
          return (
            <li key={`${x.from}${x.to}${x.method}${x.path}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-2 py-2 text-[12px]">
              <span className="text-slate-300">{x.from} → {x.to}</span>
              <code className="min-w-0 flex-1 basis-48 break-all font-mono text-[11px] text-slate-400" title={`${x.file}:${x.line}`}>{x.method} {x.path}</code>
              <span className={s.cls}>{tr(s.label)}</span>
              {x.tried && <span className={x.tried.ok ? 'text-emerald-300' : 'text-rose-300'}>{answer(x.tried)}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

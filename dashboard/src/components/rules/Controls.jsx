import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { getLocale, t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { fileName, saveFile } from '../saving.js';
import { Field, Panel } from './parts.jsx';

const DAY = 86_400_000;
const PERIODS = [[30, 'Last month'], [90, 'Last three months'], [180, 'Last six months'], [365, 'Last year']];
export const STATES = {
  met: ['Met, as far as ISL can see', 'bg-emerald-500/15 text-emerald-300'], partly: ['Partly met', 'bg-amber-500/15 text-amber-300'],
  missing: ['Not met', 'bg-rose-500/15 text-rose-300'], yours: ['For the company', 'bg-ink-800 text-slate-400'],
};
const State = ({ of, n }) => <span className={`pill normal-case ${STATES[of][1]}`}>{say(STATES[of][0])}{n != null && `: ${n}`}</span>;
const MARK = { true: ['check', 'text-emerald-300', 'yes'], false: ['x', 'text-amber-300', 'no'], null: ['dot', 'text-slate-500', null] };

/** What an auditor asks, control by control, with what ISL can prove of it. The words of the report are the server's: `say`. */
export default function Controls() {
  const [days, setDays] = useState(90);
  const [which, setWhich] = useState('iso27001');
  const res = useResource(`governance-controls:${days}`, () => api.controls({ from: Date.now() - days * DAY }));
  const file = (format) => `/api/governance/controls?${new URLSearchParams({ from: res.data ? Date.parse(res.data.period.from) : '', to: res.data ? Date.parse(res.data.period.to) : '', format, language: getLocale() })}`;
  return (
    <Panel
      title={tr('What an auditor asks')}
      subtitle={say('This is evidence for an audit, not a certification. It covers what ISL does and records for this project, and nothing else of the company. Which of these rules apply to you is a question for who follows them in the company.')}
      action={res.data && (
        <div className="flex flex-wrap gap-2">
          <a className="btn-ghost" href={file('html')}><Icon name="download" /> {tr('To read or print')}</a>
          <a className="btn-ghost" href={file('csv')}><Icon name="download" /> {tr('As a table')}</a>
          <button type="button" className="btn-ghost" onClick={() => saveFile(fileName(`controls ${res.data.project ?? ''}`, 'json'), JSON.stringify(res.data, null, 2), 'application/json')}><Icon name="download" /> {tr('Signed, to verify')}</button>
        </div>
      )}
    >
      <Field label={tr('Period')} className="max-w-56">
        <select className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>{PERIODS.map(([d, label]) => <option key={d} value={d}>{tr(label)}</option>)}</select>
      </Field>
      <Resource {...res} rows={8}>
        {(d) => {
          const f = d.frameworks.find((x) => x.id === which) ?? d.frameworks[0];
          return (
            <>
              <div role="group" aria-label={say('Rule')} className="flex flex-wrap gap-1.5">
                {d.frameworks.map((x) => <button key={x.id} type="button" aria-pressed={x.id === f.id} onClick={() => setWhich(x.id)} className={`rounded-lg px-2.5 py-1 text-[12px] ${x.id === f.id ? 'bg-ink-800 font-medium text-white' : 'text-slate-400 hover:bg-ink-900 hover:text-slate-200'}`}>{x.name}</button>)}
              </div>
              <div className="flex flex-wrap gap-1.5">{Object.entries(f.counts).filter(([, n]) => n).map(([s, n]) => <State key={s} of={s} n={n} />)}</div>
              <ul className="divide-y divide-ink-800">{f.controls.map((c) => <Control key={c.number} control={c} />)}</ul>
            </>
          );
        }}
      </Resource>
    </Panel>
  );
}

function Control({ control: c }) {
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <h4 className="min-w-0 flex-1 basis-56 text-[13px] text-slate-200"><span className="mr-2 font-mono text-[12px] text-slate-500">{c.number}</span>{say(c.title)}</h4>
        <State of={c.state} />
      </div>
      {!c.facts.length ? <p className="mt-1 text-[12px] text-slate-500">{say('ISL cannot know this: the company has to show it.')}</p> : (
        <ul className="mt-1.5 space-y-1">
          {c.facts.map((f) => {
            const [icon, tone, word] = MARK[f.ok];
            return <li key={f.text} className="flex items-start gap-2 text-[12px] leading-relaxed text-slate-400"><span className={`mt-0.5 ${tone}`}><Icon name={icon} label={word ? say(word) : undefined} /></span><span className="min-w-0">{say(f.text)}</span></li>;
          })}
        </ul>
      )}
    </li>
  );
}


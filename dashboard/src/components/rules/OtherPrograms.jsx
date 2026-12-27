import { useMemo, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Field, Panel } from './parts.jsx';

const METHOD = { get: 'text-emerald-300', post: 'text-sky-300', put: 'text-amber-300', patch: 'text-amber-300', delete: 'text-rose-300' };

/** What another program can read from ISL, and how: the figures for a monitor and every request it answers. */
export default function OtherPrograms() {
  const [open, setOpen] = useState(false);
  const where = window.location.origin;
  return (
    <Panel title={tr('For other programs')} subtitle={tr('A build server or a monitor can read what ISL knows. It signs in with a key: you make one from the menu with your name.')}>
      <dl className="space-y-2 text-[12px]">
        <Address label={tr('The figures, for Prometheus and what reads its format')} url={`${where}/api/metrics/prometheus`} />
        <Address label={tr('The description of the API, in the OpenAPI format')} url={`${where}/api/openapi.json`} />
      </dl>
      <button type="button" className="btn-ghost" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="list" /> {open ? tr('Hide the requests') : tr('Show every request')}</button>
      {open && <Requests />}
    </Panel>
  );
}

const Address = ({ label, url }) => (
  <div>
    <dt className="text-slate-400">{label}</dt>
    <dd className="select-all break-all font-mono text-slate-300">{url}</dd>
  </div>
);

function Requests() {
  const res = useResource('api-description', api.apiDescription);
  const [words, setWords] = useState('');
  const all = useMemo(() => Object.entries(res.data?.paths || {}).flatMap(([path, ways]) => Object.entries(ways).map(([method, o]) => ({ path, method, ...o }))), [res.data]);
  const asked = words.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((o) => { const text = `${o.method} ${o.path} ${o.summary}`.toLowerCase(); return asked.every((w) => text.includes(w)); });
  return (
    <Resource {...res} rows={4}>
      {() => (
        <>
          <Field label={tr('Search')}><input type="search" className="input" value={words} placeholder={tr('For example: backlog post')} onChange={(e) => setWords(e.target.value)} /></Field>
          <p role="status" className="text-[11px] text-slate-500">{tr('{n} of {total} requests', { n: found.length, total: all.length })}</p>
          <ul className="max-h-96 divide-y divide-ink-800 overflow-y-auto">
            {found.slice(0, 400).map((o) => (
              <li key={o.operationId}>
                <details className="py-1.5 text-[12px]">
                  <summary className="cursor-pointer">
                    <span className={`inline-block w-14 font-mono text-[11px] uppercase ${METHOD[o.method]}`}>{o.method}</span>
                    <span className="break-all font-mono text-slate-300">{o.path}</span>
                  </summary>
                  <div className="space-y-1 pb-1 pl-16 text-[11px] leading-relaxed text-slate-500">
                    <p className="whitespace-pre-line">{o.description}</p>
                    {o.parameters?.length > 0 && <p>{tr('In the address')}: <span className="font-mono">{o.parameters.map((p) => p.name).join(', ')}</span></p>}
                    {o.requestBody && <p>{tr('In the body')}: <span className="font-mono">{Object.keys(o.requestBody.content['application/json'].schema.properties).join(', ')}</span></p>}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
    </Resource>
  );
}

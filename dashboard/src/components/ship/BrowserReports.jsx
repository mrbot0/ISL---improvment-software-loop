import { useState } from 'react';
import { api } from '../../api.js';
import { useResource, invalidateResource } from '../../hooks.js';
import { getLocale, t as tr } from '../../i18n.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { pageOf } from '../../pages.js';
import { say } from '../../serverText.js';
import { CopyCode } from '../Failure.jsx';
import Icon from '../Icon.jsx';
import Overlay from '../fleet/Overlay.jsx';
import Table from '../table/Table.jsx';
import { Ago } from '../ui.jsx';

const KINDS = {
  error: ['alert', 'Something broke'],
  opening: ['clock', 'The page took long to open'],
  answer: ['clock', 'An answer took long'],
  freeze: ['pause', 'The page stood still'],
};
const KEY = 'browser-reports';
const seconds = (ms) => (ms ? `${(ms / 1000).toLocaleString(getLocale(), { maximumFractionDigits: 1 })} s` : '—');
/** With the page it is a part of: "All" by itself could be anything. */
const nameOf = (tab) => {
  const page = pageOf(tab);
  const own = page?.tabs.find((x) => x.id === tab)?.label;
  return !own ? tab : page.label === own ? tr(own) : `${tr(page.label)} › ${tr(own)}`;
};
const kindOf = (r) => tr(KINDS[r.kind]?.[1] ?? r.kind);

/** What went wrong in the browsers of who uses ISL: the log of the server does not know it, and who was there rarely writes. */
export default function BrowserReports({ mayChange, toast }) {
  const { data } = useResource(KEY, api.browserReports, { interval: SAFETY_NET_MS });
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const { on, days, list } = data;
  const broken = list.filter((r) => r.kind === 'error').length;

  const act = async (what, said) => {
    setBusy(true);
    try {
      await what();
      invalidateResource(KEY);
      toast?.(said, { type: 'success' });
      return true;
    } catch (e) {
      toast?.(e.message, { type: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const forget = (rows) => act(() => api.forgetReports(rows.map((r) => r.id)), rows.length === 1 ? tr('Put away: if it happens again it comes back.') : tr('Put away: those that happen again come back.'));

  return (
    <section className="card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-slate-500"><Icon name="screen" /></span>
        <h3 className="text-lead font-medium text-slate-200">{tr('In the browsers of who uses ISL')}</h3>
        <span className={`flex items-center gap-1 text-body ${!on ? 'text-slate-400' : list.length ? 'text-warn' : 'text-good'}`}>
          {on && <Icon name={list.length ? 'alert' : 'check'} />}
          {!on ? tr('not collected') : !list.length ? tr('nothing went wrong') : broken === 1 ? tr('1 page error') : broken ? tr('{n} page errors', { n: broken }) : tr('no errors, but somebody waited')}
        </span>
        <div className="flex-1" />
        {mayChange && (
          <button type="button" className="btn-ghost" disabled={busy} aria-pressed={on} onClick={() => act(() => api.wantReports(!on), tr('Saved'))}>
            {on ? tr('Stop collecting') : tr('Collect them')}
          </button>
        )}
      </div>
      <p className="mb-2 text-note text-slate-500">
        {tr('The pages say it by themselves: what broke, where, and how long somebody waited. What was written there and who it was are left out. It is kept for {n} days.', { n: days })}
      </p>
      {list.length > 0 && (
        <Table
          id="browser-reports" name={tr('In the browsers of who uses ISL')} rows={list} onOpen={setOpen}
          actions={mayChange && [{ label: tr('Put away'), icon: 'check', run: forget }]}
          columns={[
            { key: 'kind', label: tr('What happened'), main: true, value: kindOf, raw: (r) => r.kind, render: (r) => <What r={r} /> },
            { key: 'page', label: tr('Page'), value: (r) => nameOf(r.page), raw: (r) => r.page },
            { key: 'times', label: tr('Times'), num: true },
            { key: 'people', label: tr('People'), num: true },
            { key: 'slowestMs', label: tr('Longest wait'), num: true, render: (r) => seconds(r.slowestMs) },
            { key: 'lastAt', label: tr('Last time'), num: true, filter: 'date', render: (r) => <Ago ts={r.lastAt} /> },
          ]}
        />
      )}
      {open && <Details r={open} busy={busy} onForget={mayChange ? async () => { if (await forget([open])) setOpen(null); } : null} onClose={() => setOpen(null)} />}
    </section>
  );
}

const What = ({ r }) => (
  <span className="flex items-start gap-2">
    <span className={r.kind === 'error' ? 'text-bad' : 'text-warn'}><Icon name={KINDS[r.kind]?.[0] ?? 'alert'} /></span>
    <span className="min-w-0">
      {kindOf(r)}
      {r.what && <span className="block break-words font-mono text-note text-slate-500">{r.kind === 'error' ? say(r.what) : r.what}</span>}
    </span>
  </span>
);

function Details({ r, busy, onForget, onClose }) {
  const facts = [
    [tr('Page'), nameOf(r.page)],
    [tr('Times'), r.times.toLocaleString(getLocale())],
    [tr('People'), r.people.toLocaleString(getLocale())],
    r.slowestMs > 0 && [tr('Longest wait'), seconds(r.slowestMs)],
    [tr('Browsers'), r.browsers.map((b) => (b === 'another' ? tr('another one') : b)).join(', ')],
    [tr('Version'), r.version],
    [tr('First time'), <Ago key="first" ts={r.firstAt} />],
    [tr('Last time'), <Ago key="last" ts={r.lastAt} />],
  ].filter(Boolean);
  const all = [`${r.kind}  #/${r.page}  ISL ${r.version}  ${r.browsers.join(', ')}  x${r.times}${r.slowestMs ? `  ${r.slowestMs} ms` : ''}`, r.what, r.detail].filter(Boolean).join('\n\n');
  return (
    <Overlay side label={kindOf(r)} onClose={onClose}>
      <header className="flex items-start gap-3 border-b border-ink-800 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lead font-semibold text-white">{kindOf(r)}</h2>
          {r.what && <p className="mt-1 break-words font-mono text-note text-slate-400">{r.what}</p>}
        </div>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={tr('Close')}><Icon name="x" /></button>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 text-body">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {facts.map(([label, value]) => [<dt key={label} className="text-slate-500">{label}</dt>, <dd key={`${label}:`} className="text-slate-300">{value}</dd>])}
        </dl>
        {r.kind === 'error' ? null : <p className="text-slate-400">{advice(r)}</p>}
        {r.detail && <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded border border-ink-800 bg-ink-900 p-3 font-mono text-note text-slate-400">{r.detail}</pre>}
        <div className="flex flex-wrap gap-2">
          <CopyCode text={all} label={tr('Copy the details')}>{tr('Copy the details')}</CopyCode>
          {onForget && <button type="button" className="btn-ghost" disabled={busy} onClick={onForget}><Icon name="check" /> {tr('Put away')}</button>}
        </div>
      </div>
    </Overlay>
  );
}

const advice = (r) => (r.kind === 'answer'
  ? tr('If this address is also in “Speed of the server”, it is the server that takes long. Otherwise it is the network between it and that person.')
  : r.kind === 'opening' ? tr('It counts from the click until there is something to read: the files of the page, the network and the answers of the server.')
    : tr('For this long the page did not answer to a click or to a key. A very long list, or a computer that was busy with something else.'));

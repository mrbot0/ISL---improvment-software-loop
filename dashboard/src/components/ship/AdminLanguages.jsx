import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { getLocale, renewWords, t as tr } from '../../i18n.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { say } from '../../serverText.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { useAction } from '../rules/hooks.js';
import { CardHead, Empty, Spinner, ago } from '../ui.jsx';

/** Every sentence of the dashboard, in English: the language that has all of them says which they are. */
const sentences = () => import('../../italian.js').then(({ default: d }) => ({ pages: Object.keys(d.pages), server: Object.keys(d.server) }));
const download = (name, data) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
};

/** Languages beyond the two ISL comes with: written by the model or by a person, and used by whoever picks them. */
export default function AdminLanguages() {
  const res = useResource('languages', api.languages, { interval: SAFETY_NET_MS });
  const [all, setAll] = useState(null);
  useEffect(() => { sentences().then(setAll, () => {}); }, []);
  const total = all ? new Set([...all.pages, ...all.server]).size : null;

  // The language on this page is the one being written: its new words appear as they arrive.
  const mine = res.data?.languages.find((l) => l.code === getLocale());
  useEffect(() => { if (mine) renewWords(mine.code); }, [mine?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <section className="card">
        <CardHead title={tr('Languages of the dashboard')} level={3} />
        <p className="px-4 pt-3 text-[12px] leading-relaxed text-slate-400">{tr('English and Italian come with ISL. You can add others: what is not translated yet is shown in English.')}</p>
        <Resource {...res} rows={2} isEmpty={() => false}>
          {({ languages }) => (languages.length
            ? <ul className="divide-y divide-ink-800">{languages.map((l) => <Language key={l.code} language={l} all={all} total={total} onDone={res.refetch} />)}</ul>
            : <Empty icon="chat" title={tr('No other language yet')} hint={tr('Add one below.')} />)}
        </Resource>
      </section>
      <Add all={all} busy={!!res.data?.languages.some((l) => l.working)} onDone={res.refetch} />
    </div>
  );
}

function Language({ language: l, all, total, onDone }) {
  const [busy, run] = useAction(useToast());
  const done = async (fn, said) => { if (await run(fn, said)) onDone(); };
  const missing = total === null ? 0 : Math.max(0, total - l.sentences);
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h4 className="text-[13px] font-medium text-slate-200">{l.name} <span className="font-mono text-[11px] text-slate-500">{l.code}</span></h4>
          <p className="text-[11px] text-slate-500">
            {l.working ? tr('{n} sentences left of {total}', { n: l.working.left, total: l.working.total }) : missing ? tr('{n} sentences still in English', { n: missing }) : tr('Complete')} · {ago(l.updatedAt)}
          </p>
        </div>
        {l.working
          ? <button type="button" className="btn-ghost" onClick={() => done(() => api.stopLanguage(l.code))}><Spinner /> {tr('Stop')}</button>
          : missing > 0 && <button type="button" className="btn-ghost" disabled={busy || !all} onClick={() => done(() => api.translateLanguage(l.code, { name: l.name, ...all }))}>{tr('Translate what is missing')}</button>}
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => run(async () => download(`isl-${l.code}.json`, { name: l.name, ...(await api.languageWords(l.code)) }))}><Icon name="download" /> {tr('Download')}</button>
        <button type="button" className="btn-ghost" disabled={busy} aria-label={tr('Remove {name}', { name: l.name })} onClick={() => done(() => api.removeLanguage(l.code), tr('Language removed'))}><Icon name="trash" /></button>
      </div>
      {l.problem && <p className="text-[12px] text-amber-300">{tr('It stopped: {why}', { why: say(l.problem) })}</p>}
    </li>
  );
}

function Add({ all, busy: writing, onDone }) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, run] = useAction(useToast());
  const file = useRef(null);
  const ready = /^[a-z]{2}$/.test(code) && !!name.trim() && !['en', 'it'].includes(code);
  const translate = async () => { if (await run(() => api.translateLanguage(code, { name: name.trim(), ...all }), tr('The model is writing it: you can go on working'))) { setCode(''); setName(''); onDone(); } };
  const load = async (picked) => {
    if (!picked) return;
    const ok = await run(async () => {
      let words;
      try { words = JSON.parse(await picked.text()); } catch { throw new Error(tr('This file is not a list of sentences')); }
      return api.saveLanguage(code, { ...words, name: name.trim() });
    }, tr('Language loaded'));
    if (ok) onDone();
  };
  return (
    <section className="card">
      <CardHead title={tr('Add a language')} level={3} />
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap gap-3">
          <label className="block w-32"><span className="stat-label">{tr('Two letters')}</span><input className="input mt-1 font-mono" value={code} maxLength={2} placeholder={tr('for example: es')} spellCheck={false} onChange={(e) => setCode(e.target.value.toLowerCase())} /></label>
          <label className="block min-w-0 flex-1 basis-48"><span className="stat-label">{tr('Name of the language, as its speakers write it')}</span><input className="input mt-1" value={name} maxLength={40} placeholder={tr('for example: Español')} onChange={(e) => setName(e.target.value)} /></label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={!ready || busy || writing || !all} onClick={translate}>{busy && <Spinner />} {tr('Have the model translate it')}</button>
          <button type="button" className="btn-ghost" disabled={!ready || busy} onClick={() => file.current.click()}><Icon name="up" /> {tr('Load a translated file')}</button>
          <button type="button" className="btn-ghost" disabled={!all} onClick={() => download('isl-sentences.json', { name: '', pages: Object.fromEntries(all.pages.map((s) => [s, ''])), server: Object.fromEntries(all.server.map((s) => [s, ''])) })}><Icon name="download" /> {tr('Download the sentences to translate')}</button>
          <input ref={file} type="file" accept="application/json,.json" className="hidden" aria-label={tr('Translated file')} onChange={(e) => { load(e.target.files[0]); e.target.value = ''; }} />
        </div>
        <p className="text-[12px] leading-relaxed text-slate-500">{tr('The model writes a few sentences at a time and keeps each one as soon as it is done. A local model takes a while for all of them, and a person who speaks the language should read the result.')}</p>
      </div>
    </section>
  );
}

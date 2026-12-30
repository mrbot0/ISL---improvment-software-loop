import { useState } from 'react';
import { api } from '../../api.js';
import { dayAndHour, fromField, toField } from '../../dates.js';
import { invalidateResource, useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { NoticeStrip } from '../Banners.jsx';
import { useConfirm } from '../ConfirmDialog.jsx';
import Edits from '../Edits.jsx';
import Icon from '../Icon.jsx';
import More from '../More.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Field, Note } from '../rules/parts.jsx';
import { Empty, Pill, Spinner } from '../ui.jsx';
import { useAction } from './useAction.js';

const TONES = { info: 'Good to know', warn: 'Take care', bad: 'It stops the work' };
const STATE = { shown: ['good', 'shown now'], waiting: ['info', 'waiting'], ended: ['quiet', 'ended'] };

/** What the company has to say to everybody who opens ISL: written once, shown at the top of every page while it is true. */
export default function AdminNotices() {
  const res = useResource('admin:notices', api.allCompanyNotices);
  const [writing, setWriting] = useState(null); // {} for a new one, or the one that is being changed
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();
  const again = () => { res.refetch(); invalidateResource('company-notices'); };
  const save = async (body) => {
    if (!(await run('save', () => (writing.id ? api.changeNotice(writing.id, body) : api.writeNotice(body))))) return;
    toast(tr('Saved'), { type: 'success' });
    setWriting(null);
    again();
  };
  const remove = async (n) => {
    if (await confirm({ title: tr('Take this message away?'), message: n.text, confirmLabel: tr('Take away') }) && await run('remove', () => api.removeNotice(n.id))) again();
  };
  return (
    <div className="space-y-3">
      {confirmUI}
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 max-w-3xl flex-1 basis-80 text-body leading-relaxed text-slate-500">{tr('Shown at the top of every page, to everybody, exactly as you write it. Each person can close it, and whoever comes later still finds it. It is not an email: nobody is called.')}</p>
        {!writing && <button type="button" className="btn-primary" onClick={() => setWriting({})}><Icon name="plus" /> {tr('Write a message')}</button>}
      </div>
      {writing && <Write key={writing.id ?? 'new'} was={writing} longest={res.data?.longest ?? 400} busy={!!busy} onSave={save} onCancel={() => setWriting(null)} />}
      <Resource {...res} rows={3} isEmpty={() => false}>
        {(d) => (!d.list.length ? !writing && <Empty icon="chat" title={tr('Nothing to say to everybody')} hint={tr('For example: on Saturday ISL is off from eight to ten.')} /> : (
          <ul className="card divide-y divide-ink-800">
            {d.list.map((n) => (
              <li key={n.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className={`break-words text-body ${n.state === 'ended' ? 'text-slate-500' : 'text-slate-200'}`}>{n.text}</p>
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-note text-slate-500">
                    <Pill tone={STATE[n.state][0]}>{tr(STATE[n.state][1])}</Pill>
                    <span>{tr(TONES[n.tone])}</span>
                    <span>{n.until ? tr('from {from} to {until}', { from: dayAndHour(n.from), until: dayAndHour(n.until) }) : tr('from {from}, until somebody takes it away', { from: dayAndHour(n.from) })}</span>
                    <span>{tr('written by {who}', { who: n.by })}</span>
                  </p>
                </div>
                <More of={n.text.slice(0, 60)} actions={[
                  { label: tr('Change'), icon: 'edit', disabled: !!busy, onClick: () => setWriting(n) },
                  { label: tr('Take away'), icon: 'trash', danger: true, disabled: !!busy, onClick: () => remove(n) },
                ]} />
              </li>
            ))}
          </ul>
        ))}
      </Resource>
    </div>
  );
}

function Write({ was, longest, busy, onSave, onCancel }) {
  const old = was.state === 'ended'; // written again, it begins now
  const [v, setV] = useState({ text: was.text ?? '', tone: was.tone ?? 'info', link: was.link ?? '', from: toField(old ? null : was.from), until: toField(old ? null : was.until) });
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const [from, until] = [fromField(v.from), fromField(v.until)];
  const backwards = until !== null && until <= (from ?? Date.now());
  const send = (e) => { e.preventDefault(); onSave({ ...v, text: v.text.trim(), link: v.link.trim(), from: from ?? Date.now(), until }); };
  return (
    <form className="card-main space-y-4 p-4" aria-label={was.id ? tr('Change the message') : tr('Write a message')} onSubmit={send}>
      <Field label={tr('Message')} hint={tr('{n} characters at most. Closed by somebody and then written again in other words, it comes back.', { n: longest })}>
        <textarea className="input" rows={2} required data-autofocus autoFocus maxLength={longest} value={v.text} onChange={set('text')} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tr('How much it weighs')}><select className="input" value={v.tone} onChange={set('tone')}>{Object.entries(TONES).map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}</select></Field>
        <Field label={tr('Where to read more (optional)')}><input className="input" type="url" pattern="https://.*" maxLength={500} placeholder="https://" value={v.link} onChange={set('link')} /></Field>
        <Field label={tr('Shown from')} hint={tr('Empty: from now. The hour is the one of your computer.')}><input className="input" type="datetime-local" value={v.from} onChange={set('from')} /></Field>
        <Field label={tr('Shown until')} hint={tr('Empty: until somebody takes it away.')}><input className="input" type="datetime-local" min={v.from || undefined} value={v.until} onChange={set('until')} /></Field>
      </div>
      {backwards && <Note tone="warn" role="alert">{tr('The end has to come after the beginning.')}</Note>}
      {v.text.trim() && <figure><figcaption className="mb-1 text-note text-slate-500">{tr('This is how they see it')}</figcaption><div className="overflow-hidden rounded-lg border border-ink-800"><NoticeStrip text={v.text.trim()} tone={v.tone} link={v.link.trim()} /></div></figure>}
      <div className="flex flex-wrap justify-end gap-2">
        {was.id && <Edits />}
        <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>
        <button type="submit" className="btn-primary" disabled={busy || !v.text.trim() || backwards}>{busy && <Spinner />} {was.id ? tr('Save') : from > Date.now() ? tr('Leave it ready') : tr('Show it to everybody')}</button>
      </div>
    </form>
  );
}

import { useState } from 'react';
import { useLanguages } from '../LanguageChoice.jsx';
import { getLocale, t as tr } from '../../i18n.js';
import { Check, Field } from './parts.jsx';
import VaultHint from '../VaultHint.jsx';
import Edits from '../Edits.jsx';

export const EVENTS = {
  'iteration.committed': 'A change was applied',
  'iteration.rolled_back': 'A change was undone',
  'review.pending': 'A proposal is waiting for you',
  'cve.critical': 'A critical vulnerability was found',
  'health.dropped': 'The health of the code fell',
  promotion: 'Something was released',
  warning: 'A warning or an error of ISL',
  notice: 'Every notification',
  digest: 'The summary',
};
const HINTS = {
  'cve.critical': 'After each search in the dependencies that finds one.',
  'health.dropped': 'Past the drop you allow in Approvals. Once for each fall.',
  warning: 'The notifications that ask for attention.',
  digest: 'Every day or every week: choose when below.',
};
/** What a new address hears about until somebody says otherwise. */
const NOT_AT_FIRST = ['warning', 'notice', 'digest'];
export const KINDS = { webhook: 'A program of yours', slack: 'Slack', teams: 'Microsoft Teams', telegram: 'Telegram', email: 'Email' };
const EXAMPLES = { webhook: 'https://example.com/isl', slack: 'https://hooks.slack.com/services/…', teams: 'https://….webhook.office.com/…' };
const WHERE = {
  webhook: 'It receives the event as data, to work out what to do.',
  slack: 'In Slack: Apps, Incoming Webhooks, and copy the address it gives you.',
  teams: 'In Teams: the menu of the channel, Workflows, "Post to a channel when a webhook request is received".',
  telegram: 'Write to @BotFather to make a bot, then add it to the chat.',
};
export const nameOf = (e) => (EVENTS[e] ? tr(EVENTS[e]) : e);
export const titleOf = (h) => h.name || h.url || h.inVault || `${KINDS[h.kind] || h.kind} ${h.id}`;

/** A new address, or one that is being corrected (`hook`): then what is left empty stays as it is. */
export default function WebhookForm({ hook = null, events, mailReady, busy, onSave, onCancel }) {
  const [kind, setKind] = useState(hook?.kind || 'webhook');
  const [text, setText] = useState({ name: hook?.name || '', url: '', token: '', chat: hook?.settings?.chat || '', to: '', secret: '' });
  const [language, setLanguage] = useState(hook?.settings?.language || getLocale());
  const usual = events.filter((e) => !NOT_AT_FIRST.includes(e));
  const [chosen, setChosen] = useState(hook?.events || usual);
  const spoken = useLanguages();
  const field = (key, more = {}) => ({ className: 'input', value: text[key], onChange: (e) => setText({ ...text, [key]: e.target.value }), ...more });
  const needed = { telegram: text.token && text.chat, email: text.to.trim() }[kind] ?? text.url.trim();
  const submit = async (e) => {
    e.preventDefault();
    const keys = { telegram: ['token', 'chat'], email: ['to'], webhook: ['url', 'secret'] }[kind] || ['url'];
    const where = Object.fromEntries(keys.map((k) => [k, k === 'secret' ? text[k] : text[k].trim()]).filter(([, v]) => v));
    if (hook && !where.token) delete where.chat; // the chat goes with the key of its bot
    if (await onSave({ ...(hook ? {} : { kind }), name: text.name.trim(), ...where, events: chosen, ...(kind === 'webhook' ? {} : { language }) }) && !hook) {
      setText({ name: '', url: '', token: '', chat: '', to: '', secret: '' });
      setChosen(usual);
    }
  };
  const kept = hook ? tr('Leave it empty to keep the one there is.') : null;
  return (
    <form className="space-y-3 border-t border-ink-800 pt-3" onSubmit={submit} aria-label={hook ? tr('Correct {name}', { name: titleOf(hook) }) : tr('A new address')}>
      <div className="flex flex-wrap gap-3">
        {!hook && (
          <Field label={tr('Where')} className="basis-44">
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(KINDS).map(([id, label]) => <option key={id} value={id}>{tr(label)}</option>)}
            </select>
          </Field>
        )}
        <Field label={tr('Name (optional)')} className="basis-44"><input {...field('name', { maxLength: 60 })} /></Field>
        {!['telegram', 'email'].includes(kind) && (
          <Field label={tr('Address')} className="min-w-0 flex-1 basis-56" hint={kept || tr(WHERE[kind])}><input {...field('url', { type: 'url', placeholder: EXAMPLES[kind] })} /></Field>
        )}
        {kind === 'webhook' && (
          <Field label={tr('Signing key (optional)')} className="min-w-0 flex-1 basis-44" hint={kept || tr('With a key, whoever receives the call can check that it comes from ISL.')}><input {...field('secret', { type: 'password', autoComplete: 'new-password' })} /></Field>
        )}
        {kind === 'telegram' && (
          <>
            <Field label={tr('Key of the bot')} className="min-w-0 flex-1 basis-56" hint={kept || tr(WHERE.telegram)}><input {...field('token', { type: 'password', autoComplete: 'new-password' })} /></Field>
            <Field label={tr('Chat')} className="basis-40" hint={tr('Its number, or @name for a public channel.')}><input {...field('chat')} /></Field>
          </>
        )}
        {kind === 'email' && (
          <Field label={tr('Email addresses')} className="min-w-0 flex-1 basis-56" hint={kept || (mailReady ? tr('Separated by commas.') : tr('An administrator has to say which mail server to use, below.'))}><input {...field('to')} /></Field>
        )}
        {kind !== 'webhook' && (
          <Field label={tr('Language')} className="basis-32">
            <select className="input" value={language} onChange={(e) => setLanguage(e.target.value)}>{spoken.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}</select>
          </Field>
        )}
      </div>
      {!['telegram', 'email'].includes(kind) && <VaultHint />}
      <fieldset>
        <legend className="mb-1 text-note font-medium text-slate-400">{kind === 'webhook' ? tr('Call it when') : tr('Write when')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {events.map((e) => (
            <Check key={e} label={nameOf(e)} hint={HINTS[e] && tr(HINTS[e])} checked={chosen.includes(e)} onChange={(on) => setChosen(on ? [...chosen, e] : chosen.filter((x) => x !== e))} />
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary" disabled={busy || (!hook && !needed) || !chosen.length}>{hook ? tr('Save') : tr('Add')}</button>
        {hook && <Edits />}
        {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>}
      </div>
    </form>
  );
}

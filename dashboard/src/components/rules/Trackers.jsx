import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import VaultHint from '../VaultHint.jsx';
import { Ago, Empty, filled } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { useAction } from './hooks.js';
import { Check, Field, Note, Panel } from './parts.jsx';
import { TRACKERS } from './trackerKinds.js';
import More from '../More.jsx';
import Edits from '../Edits.jsx';

const EMPTY = { kind: 'github', site: '', place: '', user: '', token: '', label: null, close: true, requests: false, push: false, ask: null, least: 10, watch: true };

/** Reports and errors of production become work and are closed when the change is out; what reviewers write on the pull request becomes a correction. */
export default function Trackers({ toast, canWrite = true }) {
  const res = useResource('governance-trackers', () => api.trackers(), { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const [editing, setEditing] = useState(null); // an id, or 'new'
  const run = async (request, done, undo) => { const answer = await act(request, done, undo); if (answer) res.refetch(); return !!answer; };
  /** What counts errors says how many it found: a name written wrong finds none, and that looks like good news. */
  const connect = async (request, done) => {
    const got = await act(request);
    if (!got) return;
    if (got.lately == null) toast?.(done, { type: 'success' });
    else toast?.(got.lately ? tr('Connected. Errors in the last two weeks: {n}.', { n: got.lately }) : tr('Connected, but it counted no errors in two weeks: check the name and the environment.'), { type: got.lately ? 'success' : 'info', ttl: 10_000 });
    setEditing(null);
    res.refetch();
  };
  const look = async (t) => {
    const got = await act(() => api.lookAtTracker(t.id));
    if (got?.going) toast?.(tr('It goes on by itself: there is a lot to read.'), { type: 'info' });
    else if (got?.read) toast?.(got.read === 1 ? tr('1 page read') : tr('{n} pages read', { n: got.read }), { type: 'success' });
    else if (got) toast?.(got.taken || got.answered ? tr('Taken: {taken}. Answered: {answered}.', got) : tr('Nothing new'), { type: 'success' });
    res.refetch(); // also when it failed: the reason is kept on the connection
  };
  const remove = (t) => run(() => api.deleteTracker(t.id), tr('Connection removed'), (a) => (a.undo ? () => api.undo(a.undo).then(res.refetch) : null));
  return (
    <Panel
      title={tr('Take the work from where it is born')}
      subtitle={tr('What people report and the errors of the running application enter the backlog, and are closed where they were born when the change is released.')}
      action={canWrite && editing !== 'new' && <button type="button" className="btn-ghost" onClick={() => setEditing('new')}><Icon name="plus" /> {tr('Connect a project')}</button>}
    >
      {editing === 'new' && <TrackerForm busy={busy} onCancel={() => setEditing(null)} onSave={(body) => connect(() => api.addTracker(body), tr('Connected'))} />}
      <Resource {...res} isEmpty={(d) => !d?.trackers}>
        {(d) => (
          <>
            {!d.trackers.length && editing !== 'new' && <Empty icon="link" title={tr('Nothing connected yet')} hint={tr('GitHub, GitLab, Azure DevOps, Bitbucket, Jira, Sentry, Datadog, ServiceNow, Confluence, Notion and SharePoint. Of the reports, only those with the label you choose are taken.')} />}
            {d.trackers.length > 0 && (
              <ul className="divide-y divide-ink-800">
                {d.trackers.map((t) => (
                  <li key={t.id} className="py-2">
                    <Connection tracker={t} busy={busy} canWrite={canWrite} onLook={() => look(t)} onEdit={() => setEditing(editing === t.id ? null : t.id)} onRemove={() => remove(t)}
                      onSwitch={() => run(() => api.updateTracker(t.id, { enabled: !t.enabled }), t.enabled ? tr('Switched off: nothing is read or written there') : tr('Switched on'))} />
                    {editing === t.id && <TrackerForm tracker={t} busy={busy} onCancel={() => setEditing(null)} onSave={(body) => connect(() => api.updateTracker(t.id, body), tr('Saved'))} />}
                  </li>
                ))}
              </ul>
            )}
            {d.pages?.length > 0 && <HeldPages pages={d.pages} busy={busy} canWrite={canWrite} onLet={(p) => run(() => api.letOutsidePage(p.id, p.version), tr('The agents can read it'))} />}
            {d.items.length > 0 && <Items items={d.items} busy={busy} canWrite={canWrite} onTake={(i) => run(() => api.takeOutsideItem(i.id), tr('Added to the backlog'))} />}
          </>
        )}
      </Resource>
    </Panel>
  );
}

function Connection({ tracker: t, busy, canWrite, onLook, onEdit, onRemove, onSwitch }) {
  const is = TRACKERS[t.kind] ?? { name: t.kind, reports: true };
  const name = `${is.name} ${t.place}`.trim();
  const about = is.reports ? tr('label "{label}"', { label: t.label }) : is.errors && (t.label ? tr('environment "{label}"', { label: t.label }) : tr('all environments'));
  const does = is.pages ? [t.pages === 1 ? tr('1 page') : tr('{n} pages', { n: t.pages ?? 0 }), tr('read every six hours')] : is.changes ? [tr(TYPES[t.label] ?? t.label), t.ask ? tr('nothing is released before the approval') : tr('opened when the release goes out'), t.close && tr('closes them with how it went')].filter(Boolean) : [
    about, is.errors && tr('at least {n} times in a day', { n: t.least }), about && t.ask && tr('each is read by a person first'), about && t.close && tr('closes them when released'),
    is.errors && t.watch && tr('counts its errors after each release'), t.requests && tr('one pull request for the changes'), t.push && tr('sends the branch'),
  ].filter(Boolean);
  return (
    <div className="flex flex-wrap items-start gap-3 text-body">
      <div className="min-w-0 flex-1 basis-56">
        <div className="break-all text-slate-200">{name}</div>
        <div className="text-note text-slate-500">{does.join(' · ')}</div>
        <div className="text-note text-slate-500">
          {!t.enabled && <span className="text-warn">{tr('switched off')} · </span>}
          {t.lastAt ? filled(tr('looked at {when}'), { when: <Ago ts={t.lastAt} /> }) : tr('not looked at yet')}
          {t.lastAnswer && <span className="text-warn"> · {say(t.lastAnswer)}</span>}
        </div>
        {t.tokenLost && <div className="text-warn">{tr('Its token cannot be read: the key that encrypts it has changed. Write it again.')}</div>}
        {t.inVault && <div className="text-note text-slate-500">{tr('Its token is in the vault: {where}', { where: t.inVault })}</div>}
      </div>
      {canWrite && (
        <div className="flex gap-1">
          <button type="button" className="btn-ghost" disabled={busy} onClick={onLook} aria-label={tr('Look at {name} now', { name })}><Icon name="refresh" /> {tr('Look now')}</button>
          <More of={name} actions={[
            { label: tr('Correct'), icon: 'edit', disabled: busy, onClick: onEdit },
            { label: t.enabled ? tr('Switch off') : tr('Switch on'), icon: 'power', disabled: busy, onClick: onSwitch },
            { label: tr('Remove'), icon: 'trash', disabled: busy, onClick: onRemove, danger: true },
          ]} />
        </div>
      )}
    </div>
  );
}

function TrackerForm({ tracker = null, busy, onSave, onCancel }) {
  const [v, setV] = useState(tracker ? { ...EMPTY, ...tracker, user: tracker.user || '', token: '' } : EMPTY);
  const set = (patch) => setV({ ...v, ...patch });
  const text = (key, more = {}) => ({ className: 'input', value: v[key], onChange: (e) => set({ [key]: e.target.value }), ...more });
  const is = TRACKERS[v.kind];
  const work = is.reports || is.errors || is.changes;
  const asks = v.ask ?? !!is.waits;
  const label = v.label ?? (is.changes ? 'normal' : is.errors ? 'production' : 'isl');
  const requests = !!is.requests && (v.requests || !work); // where nothing is reported, the pull request is all there is
  const submit = (e) => {
    e.preventDefault();
    const { kind, site, place, user, token, close, push, least, watch } = v;
    onSave({
      ...(tracker ? {} : { kind }), ...(site.trim() ? { site: site.trim() } : {}), place: is.place ? place : '', user, ...(work ? { label, close, ask: asks } : {}),
      ...(is.requests ? { requests, push: requests && push } : {}), ...(is.errors ? { least: Number(least) || 10, watch } : {}), ...(token ? { token } : {}),
    });
  };
  return (
    <form className="space-y-3 border-t border-ink-800 pt-3" onSubmit={submit} aria-label={tracker ? tr('Correct {name}', { name: tracker.place }) : tr('Connect a project')}>
      <div className="flex flex-wrap gap-3">
        {!tracker && (
          <Field label={tr('Where')} className="basis-44">
            <select className="input" value={v.kind} onChange={(e) => set({ kind: e.target.value, ask: null, label: null })}>{Object.entries(TRACKERS).map(([id, k]) => <option key={id} value={id}>{k.name}</option>)}</select>
          </Field>
        )}
        <Field label={is.ownSite ? tr('Address') : tr('Address, only if it is another one')} className="min-w-0 flex-1 basis-56"><input {...text('site', { type: 'url', placeholder: is.site, required: !!is.ownSite })} /></Field>
        {is.place && <Field label={tr(is.place[0])} hint={tr(is.place[1])} className="min-w-0 flex-1 basis-44"><input {...text('place', { required: true, spellCheck: false })} /></Field>}
        {is.reports && <Field label={tr('Label')} hint={tr('Only the reports that have it are taken.')} className="basis-32"><input {...text('label', { value: label, required: true, maxLength: 50 })} /></Field>}
        {is.changes && (
          <Field label={tr('Kind of change')} className="basis-44">
            <select className="input" value={label} onChange={(e) => set({ label: e.target.value })}>{Object.entries(TYPES).map(([id, name]) => <option key={id} value={id}>{tr(name)}</option>)}</select>
          </Field>
        )}
        {is.errors && <Field label={tr('Environment')} hint={tr('Empty for all of them.')} className="basis-32"><input {...text('label', { value: label, maxLength: 50, spellCheck: false })} /></Field>}
        {is.errors && <Field label={tr('Times in a day')} hint={tr('An error that happens less often is left there.')} className="basis-32"><input {...text('least', { type: 'number', min: 1, max: 1_000_000, required: true })} /></Field>}
      </div>
      <div className="flex flex-wrap gap-3">
        {is.person && <Field label={tr(is.person)} className="min-w-0 flex-1 basis-56"><input {...text('user')} /></Field>}
        <Field label={tr('Token')} hint={tracker ? tr('Leave it empty to keep the one there is.') : tr(is.token)} className="min-w-0 flex-1 basis-72"><input {...text('token', { type: 'password', autoComplete: 'new-password', required: !tracker })} /></Field>
      </div>
      <VaultHint />
      {is.pages && <Note tone="warn"><p>{tr('ISL keeps a copy of every page this account can read there, and whoever may open this project can find them. Passwords and keys are taken out. A page that speaks to the agents waits for a person.')}</p></Note>}
      <div className="space-y-2">
        {is.changes && <Check label={tr('Nothing is released before the change request is approved')} hint={tr('Nor out of the hours it was approved for. Who may release can go ahead all the same: it is written in the record, and in ServiceNow as an emergency.')} checked={asks} onChange={(ask) => set({ ask })} />}
        {is.changes && <Check label={tr('Close the change request with how the release went')} hint={tr('After the release was watched. Without it, ISL writes how it went and a person closes it.')} checked={v.close} onChange={(close) => set({ close })} />}
        {work && !is.changes && <Check label={is.errors ? tr('A person reads each error before it becomes work') : tr('A person reads each report before it becomes work')} hint={whyRead(is)} checked={asks} onChange={(ask) => set({ ask })} />}
        {is.reports && <Check label={tr('Answer and close a report when its change is released')} hint={tr('What ISL writes there is seen by whoever sees the project.')} checked={v.close} onChange={(close) => set({ close })} />}
        {is.errors && <Check label={tr('Mark an error as solved there when its correction is released')} hint={tr('If it happens again it goes back to work.')} checked={v.close} onChange={(close) => set({ close })} />}
        {is.errors && <Check label={tr('Count its errors after each release')} hint={tr('A release with many more errors than before, or with one nobody had ever seen, counts as gone wrong.')} checked={v.watch} onChange={(watch) => set({ watch })} />}
        {is.requests && work && <Check label={tr('Open a pull request with the changes, and follow what is said about it')} hint={tr('A remark on a line, or a comment that starts with /isl, becomes a correction. Only from who belongs to the project.')} checked={requests} onChange={(on) => set({ requests: on })} />}
        {requests && !work && <Note><p>{tr('ISL opens a pull request with the changes and follows what is said about it: a remark on a line, or a comment that starts with /isl, becomes a correction.')}</p></Note>}
        {requests && <Check label={tr('Send the branch of the agents to {name}', { name: is.name })} hint={tr('Without it, the branch has to be sent by you. ISL never overwrites a commit it did not send.')} checked={v.push} onChange={(push) => set({ push })} />}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>{tracker ? tr('Save') : tr('Connect')}</button>
        {tracker && <Edits />}
        <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>
      </div>
    </form>
  );
}

function whyRead(is) {
  if (is.errors) return tr('What an error says can be what a visitor typed: without this, it reaches the agents at once.');
  if (is.waits) return tr('In {name} whoever writes a report can also label it: without this, their words reach the agents at once.', { name: is.name });
  return tr('Without it, a report with the label becomes work at once. One that speaks to the agents always waits.');
}

/** The kinds of change ServiceNow has, each with its own way to the approval. */
const TYPES = { normal: 'Normal change', standard: 'Standard change', emergency: 'Emergency change' };
const WORK = { pending: 'in the backlog', split: 'in the backlog', in_progress: 'being done', deferred: 'put aside after failing', done: 'done, not released yet' };
const stateOf = (i) => (i.state === 'answered' ? filled(tr('answered {when}'), { when: <Ago ts={i.answeredAt} /> }) : i.state === 'done' ? tr('released') : i.state === 'held' ? tr('waiting for you') : tr(WORK[i.work] || 'taken out of the backlog'));

function Items({ items, busy, canWrite, onTake }) {
  const held = items.filter((i) => i.state === 'held');
  const others = items.filter((i) => i.state !== 'held');
  return (
    <>
      {held.length > 0 && (
        <Note tone="warn">
          <p>{tr('These come from outside. Read them before they become work for the agents.')}</p>
          <ul className="space-y-2">
            {held.map((i) => (
              <li key={i.id}>
                <Where item={i} />
                {i.note && <p className="text-warn">{say(i.note)}</p>}
                {i.text && <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-slate-400" tabIndex={0} role="region" aria-label={tr('Text of {name}', { name: i.title })}>{i.text}</p>}
                {canWrite && <button type="button" className="btn-ghost" disabled={busy} onClick={() => onTake(i)}>{tr('It is fine: add it to the backlog')}</button>}
              </li>
            ))}
          </ul>
        </Note>
      )}
      {others.length > 0 && (
        <details>
          <summary className="cursor-pointer text-body text-slate-400">{others.length === 1 ? tr('1 taken from outside') : tr('{n} taken from outside', { n: others.length })}</summary>
          <ul className="mt-2 divide-y divide-ink-800">
            {others.map((i) => (
              <li key={i.id} className="py-1.5 text-body">
                <Where item={i} />
                <div className="text-note text-slate-500">{stateOf(i)}{i.note && ` · ${say(i.note)}`}</div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

/** Pages that speak to an AI agent: until somebody has read them, the agents do not. */
function HeldPages({ pages, busy, canWrite, onLet }) {
  return (
    <Note tone="warn">
      <p>{tr('These pages of the company speak to an AI agent, or hide something. The agents do not read them until you say so.')}</p>
      <ul className="space-y-2">
        {pages.map((p) => (
          <li key={p.id}>
            <Where item={p} />
            {p.why?.length > 0 && <p className="break-words">{tr('What was noticed: {what}', { what: p.why.map((w) => `«${w}»`).join(' · ') })}</p>}
            {p.text && <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-slate-400" tabIndex={0} role="region" aria-label={tr('Text of {name}', { name: p.title })}>{p.text}</p>}
            {canWrite && <button type="button" className="btn-ghost" disabled={busy} onClick={() => onLet(p)}>{tr('It is fine: the agents can read it')}</button>}
          </li>
        ))}
      </ul>
    </Note>
  );
}

const Where = ({ item: i }) => (i.url ? <a className="break-words text-slate-300 underline decoration-ink-600 hover:text-white" href={i.url} target="_blank" rel="noopener noreferrer">{i.title}</a> : <span className="text-slate-300">{i.title}</span>);

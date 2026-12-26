import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { Empty, ago } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { useAction } from './hooks.js';
import { Check, Field, Note, Panel } from './parts.jsx';

const KINDS = { github: 'GitHub', gitlab: 'GitLab', jira: 'Jira' };
const SITES = { github: 'https://github.com', gitlab: 'https://gitlab.com', jira: 'https://….atlassian.net' };
const PLACES = { github: ['Project', 'As in owner/name.'], gitlab: ['Project', 'As in group/name.'], jira: ['Key of the project', 'The letters before the number, as in SHOP.'] };
const TOKENS = {
  github: 'GitHub, Settings, Developer settings, Fine-grained tokens: only this project, with Issues in writing. For the pull request also Pull requests, and Contents to send the branch.',
  gitlab: 'GitLab, the settings of the project, Access tokens: role Developer, permission api.',
  jira: 'In the cloud: id.atlassian.com, Security, API tokens. On a server of yours: a personal access token, and no email.',
};
const EMPTY = { kind: 'github', site: '', place: '', user: '', token: '', label: 'isl', close: true, requests: false, push: false, ask: null };

/** Reports become work and are closed when the change is out; what reviewers write on the pull request becomes a correction. */
export default function Trackers({ toast, canWrite = true }) {
  const res = useResource('governance-trackers', () => api.trackers(), { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const [editing, setEditing] = useState(null); // an id, or 'new'
  const run = async (request, done, undo) => { const answer = await act(request, done, undo); if (answer) res.refetch(); return !!answer; };
  const look = async (t) => {
    const got = await act(() => api.lookAtTracker(t.id));
    if (got) toast?.(got.taken || got.answered ? tr('Taken: {taken}. Answered: {answered}.', got) : tr('Nothing new'), { type: 'success' });
    res.refetch(); // also when it failed: the reason is kept on the connection
  };
  const remove = (t) => run(() => api.deleteTracker(t.id), tr('Connection removed'), (a) => (a.undo ? () => api.undo(a.undo).then(res.refetch) : null));
  return (
    <Panel
      title={tr('Take the work from where it is born')}
      subtitle={tr('The reports of GitHub, GitLab and Jira enter the backlog, and are answered and closed there when the change is released.')}
      action={canWrite && editing !== 'new' && <button type="button" className="btn-ghost" onClick={() => setEditing('new')}><Icon name="plus" /> {tr('Connect a project')}</button>}
    >
      {editing === 'new' && <TrackerForm busy={busy} onCancel={() => setEditing(null)} onSave={async (body) => { if (await run(() => api.addTracker(body), tr('Connected'))) setEditing(null); }} />}
      <Resource {...res} isEmpty={(d) => !d?.trackers}>
        {(d) => (
          <>
            {!d.trackers.length && editing !== 'new' && <Empty icon="link" title={tr('Nothing connected yet')} hint={tr('Only the reports with the label you choose are taken. On GitHub and GitLab only who belongs to the project can label one.')} />}
            {d.trackers.length > 0 && (
              <ul className="divide-y divide-ink-800">
                {d.trackers.map((t) => (
                  <li key={t.id} className="py-2">
                    <Connection tracker={t} busy={busy} canWrite={canWrite} onLook={() => look(t)} onEdit={() => setEditing(editing === t.id ? null : t.id)} onRemove={() => remove(t)}
                      onSwitch={() => run(() => api.updateTracker(t.id, { enabled: !t.enabled }), t.enabled ? tr('Switched off: nothing is read or written there') : tr('Switched on'))} />
                    {editing === t.id && <TrackerForm tracker={t} busy={busy} onCancel={() => setEditing(null)} onSave={async (body) => { if (await run(() => api.updateTracker(t.id, body), tr('Saved'))) setEditing(null); }} />}
                  </li>
                ))}
              </ul>
            )}
            {d.items.length > 0 && <Items items={d.items} busy={busy} canWrite={canWrite} onTake={(i) => run(() => api.takeOutsideItem(i.id), tr('Added to the backlog'))} />}
          </>
        )}
      </Resource>
    </Panel>
  );
}

function Connection({ tracker: t, busy, canWrite, onLook, onEdit, onRemove, onSwitch }) {
  const name = `${KINDS[t.kind]} ${t.place}`;
  const does = [t.ask && tr('each is read by a person first'), t.close && tr('closes them when released'), t.requests && tr('one pull request for the changes'), t.push && tr('sends the branch')].filter(Boolean);
  const button = (icon, label, onClick, more = {}) => <button type="button" className="btn-ghost" disabled={busy} onClick={onClick} aria-label={label} title={label} {...more}><Icon name={icon} /></button>;
  return (
    <div className="flex flex-wrap items-start gap-3 text-[12px]">
      <div className="min-w-0 flex-1 basis-56">
        <div className="break-all text-slate-200">{name}</div>
        <div className="text-[11px] text-slate-500">{[tr('label "{label}"', { label: t.label }), ...does].join(' · ')}</div>
        <div className="text-[11px] text-slate-500">
          {!t.enabled && <span className="text-amber-300">{tr('switched off')} · </span>}
          {t.lastAt ? tr('looked at {when}', { when: ago(t.lastAt) }) : tr('not looked at yet')}
          {t.lastAnswer && <span className="text-amber-300"> · {say(t.lastAnswer)}</span>}
        </div>
        {t.tokenLost && <div className="text-amber-300">{tr('Its token cannot be read: the key that encrypts it has changed. Write it again.')}</div>}
      </div>
      {canWrite && (
        <div className="flex gap-1">
          {button('refresh', tr('Look at {name} now', { name }), onLook)}
          {button('power', t.enabled ? tr('Switch off {name}', { name }) : tr('Switch on {name}', { name }), onSwitch, { 'aria-pressed': t.enabled })}
          {button('edit', tr('Correct {name}', { name }), onEdit)}
          {button('trash', tr('Remove {name}', { name }), onRemove)}
        </div>
      )}
    </div>
  );
}

function TrackerForm({ tracker = null, busy, onSave, onCancel }) {
  const [v, setV] = useState(tracker ? { ...EMPTY, ...tracker, user: tracker.user || '', token: '' } : EMPTY);
  const set = (patch) => setV({ ...v, ...patch });
  const text = (key, more = {}) => ({ className: 'input', value: v[key], onChange: (e) => set({ [key]: e.target.value }), ...more });
  const github = v.kind === 'github';
  const asks = v.ask ?? v.kind === 'jira';
  const submit = (e) => {
    e.preventDefault();
    const { kind, site, place, user, token, label, close, requests, push } = v;

    onSave({ ...(tracker ? {} : { kind }), ...(site.trim() ? { site: site.trim() } : {}), place, user, label, close, ask: asks, ...(github ? { requests, push: requests && push } : {}), ...(token ? { token } : {}) });
  };
  return (
    <form className="space-y-3 border-t border-ink-800 pt-3" onSubmit={submit} aria-label={tracker ? tr('Correct {name}', { name: tracker.place }) : tr('Connect a project')}>
      <div className="flex flex-wrap gap-3">
        {!tracker && (
          <Field label={tr('Where')} className="basis-32">
            <select className="input" value={v.kind} onChange={(e) => set({ kind: e.target.value })}>{Object.entries(KINDS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          </Field>
        )}
        <Field label={v.kind === 'jira' ? tr('Address') : tr('Address (only if it is on a server of yours)')} className="min-w-0 flex-1 basis-56"><input {...text('site', { type: 'url', placeholder: SITES[v.kind], required: v.kind === 'jira' })} /></Field>
        <Field label={tr(PLACES[v.kind][0])} hint={tr(PLACES[v.kind][1])} className="min-w-0 flex-1 basis-44"><input {...text('place', { required: true, spellCheck: false })} /></Field>
        <Field label={tr('Label')} hint={tr('Only the reports that have it are taken.')} className="basis-32"><input {...text('label', { required: true, maxLength: 50 })} /></Field>
      </div>
      <div className="flex flex-wrap gap-3">
        {v.kind === 'jira' && <Field label={tr('Email of who made the token')} className="min-w-0 flex-1 basis-56"><input {...text('user')} /></Field>}
        <Field label={tr('Token')} hint={tracker ? tr('Leave it empty to keep the one there is.') : tr(TOKENS[v.kind])} className="min-w-0 flex-1 basis-72"><input {...text('token', { type: 'password', autoComplete: 'new-password', required: !tracker })} /></Field>
      </div>
      <div className="space-y-2">
        <Check label={tr('A person reads each report before it becomes work')} hint={v.kind === 'jira' ? tr('In Jira whoever writes a report can also label it: without this, their words reach the agents at once.') : tr('Without it, a report with the label becomes work at once. One that speaks to the agents always waits.')} checked={asks} onChange={(ask) => set({ ask })} />
        <Check label={tr('Answer and close a report when its change is released')} hint={tr('What ISL writes there is seen by whoever sees the project.')} checked={v.close} onChange={(close) => set({ close })} />
        {github && <Check label={tr('Open a pull request with the changes, and follow what is said about it')} hint={tr('A remark on a line, or a comment that starts with /isl, becomes a correction. Only from who belongs to the project.')} checked={v.requests} onChange={(requests) => set({ requests })} />}
        {github && v.requests && <Check label={tr('Send the branch of the agents to GitHub')} hint={tr('Without it, the branch has to be sent by you. ISL never overwrites a commit it did not send.')} checked={v.push} onChange={(push) => set({ push })} />}
      </div>
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>{tracker ? tr('Save') : tr('Connect')}</button>
        <button type="button" className="btn-ghost" onClick={onCancel}>{tr('Cancel')}</button>
      </div>
    </form>
  );
}

const WORK = { pending: 'in the backlog', split: 'in the backlog', in_progress: 'being done', deferred: 'put aside after failing', done: 'done, not released yet' };
const stateOf = (i) => (i.state === 'answered' ? tr('answered {when}', { when: ago(i.answeredAt) }) : i.state === 'done' ? tr('released') : i.state === 'held' ? tr('waiting for you') : tr(WORK[i.work] || 'taken out of the backlog'));

function Items({ items, busy, canWrite, onTake }) {
  const held = items.filter((i) => i.state === 'held');
  const others = items.filter((i) => i.state !== 'held');
  return (
    <>
      {held.length > 0 && (
        <Note tone="warn">
          <p>{tr('Somebody wrote these outside. Read them before they become work for the agents.')}</p>
          <ul className="space-y-2">
            {held.map((i) => (
              <li key={i.id}>
                <Where item={i} />
                {i.note && <p className="text-amber-300">{say(i.note)}</p>}
                {i.text && <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-slate-400" tabIndex={0} role="region" aria-label={tr('Text of {name}', { name: i.title })}>{i.text}</p>}
                {canWrite && <button type="button" className="btn-ghost" disabled={busy} onClick={() => onTake(i)}>{tr('It is fine: add it to the backlog')}</button>}
              </li>
            ))}
          </ul>
        </Note>
      )}
      {others.length > 0 && (
        <details>
          <summary className="cursor-pointer text-[12px] text-slate-400">{others.length === 1 ? tr('1 taken from outside') : tr('{n} taken from outside', { n: others.length })}</summary>
          <ul className="mt-2 divide-y divide-ink-800">
            {others.map((i) => (
              <li key={i.id} className="py-1.5 text-[12px]">
                <Where item={i} />
                <div className="text-[11px] text-slate-500">{stateOf(i)}{i.note && ` · ${say(i.note)}`}</div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

const Where = ({ item: i }) => (i.url ? <a className="break-words text-slate-300 underline decoration-ink-600 hover:text-white" href={i.url} target="_blank" rel="noopener noreferrer">{i.title}</a> : <span className="text-slate-300">{i.title}</span>);

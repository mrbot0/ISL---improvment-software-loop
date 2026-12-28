import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource, useResource } from '../hooks.js';
import { SAFETY_NET_MS } from '../liveKeys.js';
import NewCampaign from '../components/campaigns/NewCampaign.jsx';
import PartChange from '../components/campaigns/PartChange.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import Icon from '../components/Icon.jsx';
import { TONE_PILL, num } from '../components/metrics/parts.jsx';
import { Resource } from '../components/Resource.jsx';
import { useAction } from '../components/rules/hooks.js';
import { nFiles } from '../components/runs/words.js';
import { Churn, PageHeader, ago } from '../components/ui.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

/** How a part stands: its tone, its word. */
const PART = {
  waiting: ['slate', 'waiting its turn'], working: ['sky', 'at work'], failed: ['rose', 'did not succeed'], stopped: ['slate', 'stopped'],
  review: ['amber', 'waits to be approved'], rejected: ['rose', 'refused'], landed: ['emerald', 'ready to release'], nothing: ['slate', 'nothing to change'],
  released: ['emerald', 'released'], undone: ['slate', 'undone'], gone: ['rose', 'its entry is gone'],
};
const WHOLE = {
  open: ['sky', 'going on'], paused: ['amber', 'paused'], stopped: ['slate', 'stopped'], releasing: ['sky', 'being released'],
  released: ['emerald', 'released'], undoing: ['sky', 'being undone'], undone: ['slate', 'undone'],
};
const TONES = { ...TONE_PILL, sky: 'bg-sky-500/15 text-sky-300' };
const Pill = ({ of: [tone, word] }) => <span className={`pill ${TONES[tone]}`}>{tr(word)}</span>;
const OVER = ['landed', 'nothing', 'released'];

/** The same work in many projects, or one change that several of them make together. */
export default function Campaigns({ toast }) {
  const res = useResource('campaigns', api.campaigns, { interval: SAFETY_NET_MS });
  const [creating, setCreating] = useState(false);
  const projects = res.data?.projects ?? [];
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <PageHeader title={tr('Campaigns')} subtitle={tr('The same work in many projects, or one change that several of them make together. Each project does its part by its own rules.')}>
        {projects.length > 0 && !creating && <button type="button" className="btn-primary" onClick={() => setCreating(true)}><Icon name="plus" /> {tr('New campaign')}</button>}
      </PageHeader>
      {creating && <NewCampaign projects={projects} toast={toast} onClose={() => setCreating(false)} />}
      <Resource {...res} rows={3} isEmpty={(d) => !d?.campaigns?.length} emptyIcon="projects" emptyTitle={tr('No campaign yet')} emptyHint={tr('A library to update everywhere, a rule to follow, a service that changes together with who uses it: start one, and follow it here.')}>
        {(d) => <ul className="space-y-3">{d.campaigns.map((c, i) => <Campaign key={c.id} c={c} toast={toast} first={i === 0} />)}</ul>}
      </Resource>
    </div>
  );
}

function Campaign({ c, toast, first }) {
  const [open, setOpen] = useState(first || !c.ended);
  const [reading, setReading] = useState(null);
  const [confirm, confirmUI] = useConfirm();
  const [busy, act] = useAction(toast);
  const ready = c.parts.filter((p) => OVER.includes(p.status)).length;
  const toDecide = c.parts.filter((p) => p.status === 'review').length;
  const status = c.status === 'open' && c.ended ? (toDecide ? ['amber', 'waits to be approved'] : ready === c.parts.length ? ['emerald', 'ready to release'] : ['amber', 'needs you']) : WHOLE[c.status];
  const run = (what, done) => act(() => api.steerCampaign(c.id, what), done).then(() => invalidateResource('campaigns'));
  const asked = async (what, done, words) => { if (await confirm(words)) run(what, done); };
  const names = c.parts.map((p) => p.name).join(', ');
  return (
    <li className="card">
      {confirmUI}
      <div className="flex flex-wrap items-start gap-3 px-4 py-3">
        <div className="min-w-0 flex-1 basis-60">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 break-words text-[14px] font-medium text-slate-100">{c.title}</h2>
            <Pill of={status} />
            {c.together && <span className="pill bg-ink-800 text-slate-300" title={tr('It is released in all its projects, or in none.')}><Icon name="link" /> {tr('together')}</span>}
          </div>
          <p className="mt-0.5 text-[12px] text-slate-500">
            {tr('{n} of {m} projects ready', { n: num(ready), m: num(c.parts.length) })}
            {c.hidden > 0 && <> · {c.hidden === 1 ? tr('and 1 you cannot see') : tr('and {n} you cannot see', { n: num(c.hidden) })}</>}
            {' · '}{c.by ? tr('started by {name} {when}', { name: c.by, when: ago(c.createdAt) }) : ago(c.createdAt)}
          </p>
          {c.description && <p className="mt-1.5 whitespace-pre-wrap break-words text-[12px] leading-relaxed text-slate-400">{c.description}</p>}
          <Reason of={c.reason} />
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {c.may.release && <button type="button" disabled={busy} className="btn-primary" onClick={() => asked('release', tr('The release has begun'), {
            title: tr('Release this campaign?'), tone: 'primary', confirmLabel: tr('Release it'),
            message: c.together ? tr('All the parts go to the main branch: {names}. If one of them cannot, the others come back.', { names }) : tr('The parts that are ready go to the main branch of their project.'),
          })}><Icon name="rocket" /> {tr('Release it')}</button>}
          {c.may.again && <button type="button" disabled={busy} className="btn-ghost" onClick={() => run('again', tr('The parts that failed are tried again'))}>{tr('Try again')}</button>}
          {c.may.steer && (c.status === 'paused'
            ? <button type="button" disabled={busy} className="btn-ghost" onClick={() => run('resume', tr('The campaign goes on'))}>{tr('Let it go on')}</button>
            : <button type="button" disabled={busy} className="btn-ghost" onClick={() => run('pause', tr('Paused: what is going on ends, and nothing new begins'))}>{tr('Pause')}</button>)}
          {c.may.steer && <button type="button" disabled={busy} className="btn-ghost" onClick={() => asked('stop', tr('Campaign stopped'), { title: tr('Stop this campaign?'), confirmLabel: tr('Stop it'), message: tr('The parts that have not begun will not begin. What was done stays, and you can still undo it.') })}>{tr('Stop')}</button>}
          {c.may.separate && <button type="button" disabled={busy} className="btn-ghost" onClick={() => asked('separate', tr('Each project now releases its own part'), { title: tr('Untie the parts?'), confirmLabel: tr('Untie them'), message: tr('Each project will be able to release its part by itself, also when the others are not ready. They cannot be tied again.') })}>{tr('Untie the parts')}</button>}
          {c.may.undo && <button type="button" disabled={busy} className="btn-ghost" onClick={() => asked('undo', tr('It is being undone'), { title: tr('Undo it in every project?'), confirmLabel: tr('Undo the campaign'), message: tr('What this campaign changed is taken away with new commits, also from the main branch where it was released: {names}.', { names }) })}><Icon name="undo" /> {tr('Undo the campaign')}</button>}
          <button type="button" className="btn-ghost" aria-expanded={open} aria-label={`${tr('Projects')}: ${c.title}`} onClick={() => setOpen(!open)}>{tr('Projects')} <Icon name={open ? 'chevron-up' : 'chevron-down'} /></button>
        </div>
      </div>
      {open && (
        <ul className="divide-y divide-ink-800 border-t border-ink-800">
          {c.parts.map((p) => <Part key={p.id} p={p} onRead={() => setReading(p.id)} />)}
        </ul>
      )}
      {reading != null && <PartChange campaign={c} part={c.parts.find((p) => p.id === reading)} toast={toast} onClose={() => setReading(null)} />}
    </li>
  );
}

function Part({ p, onRead }) {
  const kept = p.runs.filter((r) => !r.undone);
  const sum = (k) => kept.reduce((n, r) => n + (r[k] || 0), 0);
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1 basis-60">
        <div className="flex flex-wrap items-center gap-2"><h3 className="min-w-0 break-words text-[13px] text-slate-200">{p.name}</h3><Pill of={PART[p.status] ?? PART.gone} /></div>
        {p.text && <p className="mt-0.5 whitespace-pre-wrap break-words text-[12px] text-slate-500">{p.text}</p>}
        <Reason of={p.reason} />
      </div>
      {sum('files') > 0 && <span className="flex items-center gap-2 text-[11px] text-slate-500">{nFiles(sum('files'))} <Churn additions={sum('additions')} deletions={sum('deletions')} /></span>}
      {kept.length > 0 && p.may.read && <button type="button" className={p.may.decide ? 'btn-primary' : 'btn-ghost'} aria-label={`${p.may.decide ? tr('Read and decide') : tr('Read')}: ${p.name}`} onClick={onRead}>{p.may.decide ? tr('Read and decide') : tr('Read')}</button>}
    </li>
  );
}

/** Why it is where it is. Several projects may have something to say: `name: why · name: why`. */
function Reason({ of }) {
  if (!of) return null;
  return (
    <ul className="mt-1 space-y-0.5 text-[12px] text-amber-300">
      {of.split(' · ').map((one) => {
        const [, name, why] = /^([^:]{1,80}): (.+)$/s.exec(one) ?? [null, null, one];
        return <li key={one} className="break-words">{name && <>{name}: </>}{say(why)}</li>;
      })}
    </ul>
  );
}

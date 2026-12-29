import { useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { invalidateResource, useResource } from '../hooks.js';
import { Empty, Spinner, ago } from './ui.jsx';
import DiffViewer from './DiffViewer.jsx';
import Chips from './runs/Chips.jsx';
import { asEntry, asInstructions, useLineComments } from './lineComments.js';
import { useReviewKeys } from './runs/reviewKeys.js';
import Icon from './Icon.jsx';
import { Resource } from './Resource.jsx';
import { Preview } from './ship/Previews.jsx';
import { RISK, TRUST, Tag } from './runs/pills.jsx';
import { dueWords } from './runs/dueWords.js';
import { GivenTo } from './runs/ReviewDuty.jsx';
import { reasonsOf } from './runs/reviewReasons.js';
import { nFiles } from './runs/words.js';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

const same = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/** Who caused a change cannot approve it, unless nobody else could. The server refuses it anyway; saying so before the click is kinder. */
const started = (item, user) => same(item.authoredBy, user?.email || user?.id);
const isMine = (item, user) => started(item, user) && !item.alone;

const RANK = { high: 0, medium: 1, low: 2 };
/** The riskiest first; among equals, the one that has waited longest. */
export const byRisk = (a, b) => (RANK[a.risk] ?? 3) - (RANK[b.risk] ?? 3) || a.id - b.id;

const iApproved = (item, user) => !!item.approvals?.given.some((g) => same(g.by, user?.email || user?.id));

const refusal = (e) => {
  if (e.status === 409 && /already approved/.test(e.message)) return tr('You already approved it. The approvals still missing must come from other people.');
  if (e.status === 409) return tr('You started this change, so somebody else has to decide it.');
  if (e.status === 403) return tr('Your role cannot decide reviews in this project. Ask whoever manages it.');
  if (e.status === 404) return tr('Somebody already decided this change.');
  return tr('Not decided: {why}', { why: e.message });
};

/** The changes that wait for a person: why each one waits, what it does, and the decision. */
export default function ReviewInbox({ items = [], duty, user, toast }) {
  const [selected, setSelected] = useState(null);
  const [decided, setDecided] = useState(() => new Set());
  const [refused, setRefused] = useState({}); // item id → why the server said no
  const [busy, setBusy] = useState(null); // { id, verdict }
  // Kept here by id, not in the panel: the panel goes away when another change is opened or the list refreshes.
  const [notes, setNotes] = useState({});

  const [onlyMine, setOnlyMine] = useFilter('mine', false);

  const all = items.filter((i) => i.status === 'pending' && !decided.has(i.id)).sort(byRisk);
  const forMe = all.filter((i) => i.assignedTo && i.assignedTo === user?.id);
  // With none left for this person the choice would show an empty page and no way out of it.
  const waiting = onlyMine && forMe.length ? forMe : all;
  // The choice is kept by id. By position, a change that arrives while you read would take the place of
  // the one on screen, and the buttons would decide that instead.
  if (selected == null && waiting.length) setSelected(waiting[0].id);
  const current = waiting.find((i) => i.id === selected);
  useReviewKeys({ ids: waiting.map((i) => i.id), current: selected, onSelect: setSelected });

  const decide = async (item, verdict, comments) => {
    setBusy({ id: item.id, verdict });
    setRefused(({ [item.id]: _, ...rest }) => rest);
    try {
      const written = comments.list;
      const note = verdict === 'reject' && [notes[item.id]?.trim(), written.length ? asInstructions(written) : ''].filter(Boolean).join('\n');
      const answer = await (note ? api.decideReview(item.id, verdict, note) : api.decideReview(item.id, verdict));
      if (answer?.status === 'pending') {
        toast?.(answer.approvals.missing === 1 ? tr('Your approval is recorded. One more person has to approve it.') : tr('Your approval is recorded. {n} more people have to approve it.', { n: answer.approvals.missing }), { type: 'success' });
        return;
      }
      setNotes(({ [item.id]: _, ...rest }) => rest);
      const at = waiting.findIndex((i) => i.id === item.id);
      setSelected((waiting[at + 1] || waiting[at - 1])?.id ?? null);
      setDecided((d) => new Set(d).add(item.id));
      // Approved, but not perfect: what was written next to the lines is work to do, not a reason to refuse.
      if (verdict === 'approve' && written.length) await api.addFeature(asEntry(written, item.title));
      comments.clear();
      toast?.(verdict === 'approve' ? tr('Change approved') : tr('Change rejected'), { type: 'success' });
    } catch (e) {
      setRefused((r) => ({ ...r, [item.id]: refusal(e) }));
    } finally {
      setBusy(null);
      invalidateResource('review:*');
    }
  };

  if (!waiting.length) {
    return <div className="card"><Empty icon="check" title={tr('No change is waiting for you')} hint={tr('Risky changes, and those of agents still on trial, wait here. The others go ahead on their own.')} /></div>;
  }

  return (
    <div className="space-y-3">
      {forMe.length > 0 && forMe.length < all.length && (
        <Chips label={tr('Which changes')} value={onlyMine ? 'mine' : 'all'} onChange={(v) => setOnlyMine(v === 'mine')} options={[{ id: 'all', label: tr('All'), count: all.length }, { id: 'mine', label: tr('Given to you'), count: forMe.length }]} />
      )}
      <div className="card overflow-hidden lg:grid lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <ul className="max-h-[40vh] divide-y divide-ink-800 overflow-y-auto border-b border-ink-800 lg:max-h-[75vh] lg:border-b-0 lg:border-r" aria-label={tr('Changes to review')}>
          {waiting.map((item) => {
            const reasons = reasonsOf(item);
            return (
              <li key={item.id}>
                <button type="button" onClick={() => setSelected(item.id)} aria-current={item.id === selected || undefined} className={`block w-full px-3 py-2.5 text-left ${item.id === selected ? 'bg-ink-800/70' : 'hover:bg-ink-800/40'}`}>
                  <span className="flex items-center gap-2">
                    <Tag of={RISK} is={item.risk} />
                    {isMine(item, user) && <span className="pill bg-amber-500/15 text-amber-300">{tr('yours')}</span>}
                    {item.assignedTo && <span className={`pill min-w-0 truncate ${item.assignedTo === user?.id ? 'bg-sky-500/15 text-sky-300' : 'bg-slate-500/15 text-slate-300'}`}>{item.assignedTo === user?.id ? tr('for you') : tr('for {name}', { name: item.assignedName || '—' })}</span>}
                    <span className="ml-auto text-[11px] text-slate-500">{ago(item.createdAt)}</span>
                  </span>
                  <span className="mt-1 line-clamp-2 text-[12px] font-medium text-slate-200">{item.title}</span>
                  <span className="mt-0.5 line-clamp-2 text-[11px] text-slate-400">{reasons[0].text}{reasons.length > 1 && ` ${reasons.length === 2 ? tr('And 1 more reason.') : tr('And {n} more reasons.', { n: reasons.length - 1 })}`}</span>
                  {item.assignedTo && item.dueAt && <span className={`mt-0.5 block text-[11px] ${item.dueAt <= Date.now() ? 'text-rose-300' : 'text-slate-500'}`}>{tr('To decide: {when}', { when: dueWords(item.dueAt) })}</span>}
                  {refused[item.id] && <span className="mt-1 block text-[11px] text-rose-300"><Icon name="x" /> {refused[item.id]}</span>}
                </button>
              </li>
            );
          })}
        </ul>

        {current ? (
          <Change key={current.id} item={current} duty={duty} user={user} toast={toast} mine={isMine(current, user)} approved={iApproved(current, user)} refusal={refused[current.id]} busy={busy} onDecide={decide} note={notes[current.id] || ''} onNote={(text) => setNotes((all) => ({ ...all, [current.id]: text }))} />
        ) : (
          <div className="grid place-items-center gap-2 p-6 text-center" role="status">
            <p className="text-[13px] text-slate-300">{tr('Somebody else decided the change you were reading.')}</p>
            <button type="button" onClick={() => setSelected(waiting[0].id)} className="btn-primary">{tr('Go to the next one')}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function Change({ item, duty, user, toast, mine, approved, refusal: refused, busy, onDecide, note, onNote }) {
  const comments = useLineComments(`review:${item.id}`);
  const deciding = busy?.id === item.id ? busy.verdict : null;
  const blocked = !!busy || mine;
  const rules = item.policy?.matched || [];
  return (
    <div className="flex min-w-0 flex-col">
      <div className="space-y-2.5 border-b border-ink-800 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tag of={RISK} is={item.risk} />
          <Tag of={TRUST} is={item.trustLevel} />
          <span className="text-[11px] text-slate-500">
            {[item.agent, nFiles(item.filesChanged ?? 0), `+${item.additions ?? 0}/−${item.deletions ?? 0}`].filter(Boolean).join(' · ')} {item.commitSha && <code className="font-mono">{item.commitSha.slice(0, 8)}</code>}
          </span>
        </div>
        <h3 className="text-[14px] font-semibold text-white">{item.title}</h3>

        <div>
          <h4 className="text-[11px] text-slate-500">{tr('Why it is waiting')}</h4>
          <ul className="mt-0.5 space-y-1">
            {reasonsOf(item).map((r, i) => (
              <li key={i} className="text-[12px] text-slate-300">{r.text}{r.detail && <span className="block break-words text-[11px] text-slate-500">{say(r.detail)}</span>}</li>
            ))}
          </ul>
          {(item.policy?.blocked || item.manualRelease) && <p className="mt-1 text-[12px] text-rose-300">{tr('A rule keeps this change from ever being released on its own.')}</p>}
          {item.approvals?.required > 1 && (
            <p className="mt-1 text-[12px] text-amber-300">
              {tr('Your rules ask for {n} approvals.', { n: item.approvals.required })} {item.approvals.missing === 1 ? tr('One is missing.') : tr('{n} are missing.', { n: item.approvals.missing })}
              {item.approvals.given.length > 0 && <> {tr('Approved so far by: {names}.', { names: item.approvals.given.map((g) => g.by).join(', ') })}</>}
            </p>
          )}
          {rules.length > 0 && item.policy?.version != null && <p className="mt-1 text-[11px] text-slate-500">{tr('Version {n} of your rules', { n: item.policy.version })}</p>}
        </div>

        <GivenTo item={item} duty={duty} user={user} toast={toast} />

        {mine && !refused && <p className="rounded-lg border border-amber-900/50 bg-amber-950/30 px-2.5 py-1.5 text-[12px] text-amber-300">{tr('You started this change, so somebody else has to decide it.')}</p>}
        {item.alone && started(item, user) && <p className="text-[12px] text-slate-400">{tr('You started this change. Nobody else can decide it in this project, so you may: the record will say that you did it alone.')}</p>}
        {refused && <p role="alert" className="rounded-lg border border-rose-900/50 bg-rose-950/30 px-2.5 py-1.5 text-[12px] text-rose-300">{refused}</p>}

        {approved && !refused && <p className="text-[12px] text-slate-400">{tr('You already approved it. The approvals still missing must come from other people.')}</p>}

        <label className="block">
          <span className="mb-1 block text-[11px] font-medium text-slate-400">{tr('If you reject it, why? (optional)')}</span>
          <textarea className="input" rows={2} maxLength={1000} value={note} disabled={mine} onChange={(e) => onNote(e.target.value)} />
          <span className="mt-1 block text-[11px] text-slate-500">{tr('The agent reads it before its next work, so say what to do instead.')}</span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={blocked || approved} data-review="approve" onClick={() => onDecide(item, 'approve', comments)} className="btn-primary">{deciding === 'approve' ? <Spinner /> : <Icon name="check" />} {tr('Approve')}</button>
          <button type="button" disabled={blocked} data-review="reject" onClick={() => onDecide(item, 'reject', comments)} className="btn-danger">{deciding === 'reject' ? <Spinner /> : <Icon name="x" />} {tr('Reject')}</button>
          {item.commitSha && <Preview commit={item.commitSha} />}
        </div>
        {comments.list.length > 0 && (
          <p role="status" className="text-[12px] text-sky-300">
            {comments.list.length === 1 ? tr('1 comment on the lines.') : tr('{n} comments on the lines.', { n: comments.list.length })} {tr('If you reject the change, the agent reads them as the reason. If you approve it, they become an entry of the backlog.')}
          </p>
        )}
        <p className="text-[11px] leading-relaxed text-slate-500">
          {tr('The change is already on the work branch. If you reject it, it is not released on its own and the agent learns to avoid it, but the code stays there until you undo it.')}
        </p>
      </div>
      <div className="h-[55vh] min-h-0">
        {item.iterationId ? <Diff run={item.iterationId} comments={mine ? null : comments} /> : item.agent === 'pull-request-keeper' && item.commitSha ? <Joined sha={item.commitSha} /> : <Empty icon="file" title={tr('No run is linked to this change, so there is no diff to show.')} />}
      </div>
    </div>
  );
}

/** Two branches joined by the agent: only the lines it chose, against what git would have left open. */
function Joined({ sha }) {
  const res = useResource(`joined:${sha}`, () => api.joinedDiff(sha));
  return res.data ? <DiffViewer diff={res.data.diff} /> : <div className="p-4"><Resource {...res} rows={6} emptyTitle={tr('No run is linked to this change, so there is no diff to show.')} /></div>;
}

/** A diff that could not be loaded says so: an empty panel would look like a change with nothing in it. */
function Diff({ run, comments }) {
  const res = useResource(`iteration:${run}`, () => api.iteration(run));
  return res.data ? <DiffViewer diff={res.data.diff} comments={comments} /> : <div className="p-4"><Resource {...res} rows={6} emptyTitle={tr('Run #{id} was not found', { id: run })} /></div>;
}

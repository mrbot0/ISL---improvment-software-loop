import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useFilter } from '../filters.js';
import { useOpened } from '../opened.js';
import { invalidateResource, useResource } from '../hooks.js';
import { Ago, Empty, Pill, Spinner } from './ui.jsx';
import AlsoHere from './AlsoHere.jsx';
import Comments from './Comments.jsx';
import CopyLink from './CopyLink.jsx';
import DiffViewer from './DiffViewer.jsx';
import Said, { useCommentCounts } from './Said.jsx';
import Chips from './runs/Chips.jsx';
import { asEntry, asInstructions, useLineComments } from './lineComments.js';
import { useReviewKeys } from './runs/reviewKeys.js';
import Icon from './Icon.jsx';
import { Resource } from './Resource.jsx';
import { Preview } from './ship/Previews.jsx';
import { RISK, TRUST, Tag } from './runs/pills.jsx';
import { dueWords } from './runs/dueWords.js';
import { GiveTogether, GivenTo } from './runs/ReviewDuty.jsx';
import Dialog from './Dialog.jsx';
import { Ticked, useTicks } from './table/Ticked.jsx';
import { useTogether } from './table/together.js';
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
  // `?change=4` is the address of one change: written when a person opens it, and not for the one the page opens by itself.
  const [linked, setLinked] = useOpened('change');
  const [selected, showOnly] = useState(() => Number(linked) || null);
  const setSelected = useCallback((id) => { showOnly(id); setLinked(id); }, [setLinked]);
  useEffect(() => { if (Number(linked)) showOnly(Number(linked)); }, [linked]);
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
  if (selected == null && waiting.length) showOnly(waiting[0].id);
  const current = waiting.find((i) => i.id === selected);
  // What was on the screen here, with its diff: only this can be approved together with others.
  const opened = useRef(new Set());
  if (current) opened.current.add(current.id);

  const said = useCommentCounts('run');
  const ticks = useTicks();
  const chosen = waiting.filter(ticks.has);
  const together = useTogether(toast);
  const [asking, setAsking] = useState(null); // { act: 'give' | 'reject', some, end }
  const ask = (act) => (some) => new Promise((end) => setAsking({ act, some, end: (done) => { setAsking(null); end(done); } }));
  const each = async (some, fn, done) => {
    const ok = await together(some, async (i) => { try { return await fn(i); } catch (e) { throw new Error(refusal(e)); } }, { done, name: (i) => i.title });
    invalidateResource('review:*');
    return ok;
  };
  const settle = (verdict, note) => async (i) => {
    const answer = await (note ? api.decideReview(i.id, verdict, note) : api.decideReview(i.id, verdict));
    if (answer?.status !== 'pending') setDecided((d) => new Set(d).add(i.id));
  };
  const mayApprove = (i) => opened.current.has(i.id) && !isMine(i, user) && !iApproved(i, user);
  const actions = [
    { label: tr('Approve'), icon: 'check', when: mayApprove, run: (some) => each(some, settle('approve'), some.length === 1 ? tr('Change approved') : tr('Your approval of {n} changes is recorded', { n: some.length })) },
    { label: tr('Reject'), icon: 'x', danger: true, when: (i) => !isMine(i, user), run: ask('reject') },
    duty?.people?.length > 0 && { label: tr('Give them to somebody'), icon: 'users', when: (i) => i.couldDecide?.length > 0, run: ask('give') },
  ];
  // The one on the screen may have been decided together with the others: the page goes on with the next.
  useEffect(() => { if (selected != null && decided.has(selected) && waiting.length) setSelected(waiting[0].id); }, [decided, selected, waiting]);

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
        <div className="min-w-0 border-b border-ink-800 lg:border-b-0 lg:border-r">
        {waiting.length > 1 && (
          <div className="flex items-start gap-2 border-b border-ink-800 px-3 py-2 text-note text-slate-500">
            <input type="checkbox" className="accent-pick mt-1" aria-label={tr('Select all the changes')} checked={chosen.length === waiting.length} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < waiting.length; }} onChange={(e) => ticks.tick(waiting, e.target.checked)} />
            {chosen.length > 0
              ? <Ticked chosen={chosen} actions={actions} onClear={ticks.clear} note={chosen.some((i) => !mayApprove(i)) && tr('Together you approve only the ones you have opened, and never your own.')} />
              : <span className="mt-0.5">{tr('{n} changes', { n: waiting.length })}</span>}
          </div>
        )}
        <ul className="max-h-[40vh] divide-y divide-ink-800 overflow-y-auto lg:max-h-[75vh]" aria-label={tr('Changes to review')}>
          {waiting.map((item) => {
            const reasons = reasonsOf(item);
            return (
              <li key={item.id} className={`flex items-start ${item.id === selected ? 'bg-ink-800/70' : 'hover:bg-ink-800/40'}`}>
                {waiting.length > 1 && <input type="checkbox" className="accent-pick ml-3 mt-3.5 shrink-0" aria-label={tr('Select: {title}', { title: item.title })} checked={ticks.has(item)} onChange={(e) => ticks.tick([item], e.target.checked)} />}
                <button type="button" onClick={() => setSelected(item.id)} aria-current={item.id === selected || undefined} className="block min-w-0 flex-1 px-3 py-2.5 text-left">
                  <span className="flex items-center gap-2">
                    <Tag of={RISK} is={item.risk} />
                    {isMine(item, user) && <Pill tone="warn">{tr('yours')}</Pill>}
                    {item.assignedTo && <Pill tone={item.assignedTo === user?.id ? 'info' : 'quiet'} className="min-w-0 truncate">{item.assignedTo === user?.id ? tr('for you') : tr('for {name}', { name: item.assignedName || '—' })}</Pill>}
                    <span className="ml-auto flex shrink-0 items-center gap-2 text-note text-slate-500"><Said n={said[item.iterationId]} /><Ago ts={item.createdAt} /></span>
                  </span>
                  <span className="mt-1 line-clamp-2 text-body font-medium text-slate-200">{item.title}</span>
                  <span className="mt-0.5 line-clamp-2 text-note text-slate-400">{reasons[0].text}{reasons.length > 1 && ` ${reasons.length === 2 ? tr('And 1 more reason.') : tr('And {n} more reasons.', { n: reasons.length - 1 })}`}</span>
                  {item.assignedTo && item.dueAt && <span className={`mt-0.5 block text-note ${item.dueAt <= Date.now() ? 'text-bad' : 'text-slate-500'}`}>{tr('To decide: {when}', { when: dueWords(item.dueAt) })}</span>}
                  {refused[item.id] && <span className="mt-1 block text-note text-bad"><Icon name="x" /> {refused[item.id]}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        </div>

        {current ? (
          <Change key={current.id} item={current} duty={duty} user={user} toast={toast} mine={isMine(current, user)} approved={iApproved(current, user)} refusal={refused[current.id]} busy={busy} onDecide={decide} note={notes[current.id] || ''} onNote={(text) => setNotes((all) => ({ ...all, [current.id]: text }))} />
        ) : (
          <div className="grid place-items-center gap-2 p-6 text-center" role="status">
            <p className="text-lead text-slate-300">{tr('Somebody else decided the change you were reading.')}</p>
            <button type="button" onClick={() => setSelected(waiting[0].id)} className="btn-primary">{tr('Go to the next one')}</button>
          </div>
        )}
      </div>
      {asking?.act === 'give' && <GiveTogether items={asking.some} duty={duty} user={user} onClose={() => asking.end(false)} onGive={async (body, name) => asking.end(await each(asking.some, (i) => api.giveReview(i.id, body), tr('Given to {name}', { name })))} />}
      {asking?.act === 'reject' && <RejectTogether n={asking.some.length} onClose={() => asking.end(false)} onReject={async (why) => asking.end(await each(asking.some, settle('reject', why), asking.some.length === 1 ? tr('Change rejected') : tr('{n} changes rejected', { n: asking.some.length })))} />}
    </div>
  );
}

/** One reason for all of them: the agents read it, so it is asked for here too. */
function RejectTogether({ n, onClose, onReject }) {
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog wide title={n === 1 ? tr('Reject 1 change?') : tr('Reject {n} changes?', { n })} onClose={onClose}>
      <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); setBusy(true); onReject(why.trim()); }}>
        <label className="block">
          <span className="mb-1 block text-note font-medium text-slate-400">{tr('Why? The agents read it before their next work (optional)')}</span>
          <textarea data-autofocus className="input" rows={3} maxLength={1000} value={why} onChange={(e) => setWhy(e.target.value)} />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>{tr('Cancel')}</button>
          <button type="submit" className="btn-danger" disabled={busy}>{busy && <Spinner />}{tr('Reject')}</button>
        </div>
      </form>
    </Dialog>
  );
}

function Change({ item, duty, user, toast, mine, approved, refusal: refused, busy, onDecide, note, onNote }) {
  const comments = useLineComments(`review:${item.id}`);
  const deciding = busy?.id === item.id ? busy.verdict : null;
  const blocked = !!busy || mine;
  const rules = item.policy?.matched || [];
  return (
    <div className="flex min-w-0 flex-col">
      <div className="space-y-3 border-b border-ink-800 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Tag of={RISK} is={item.risk} />
          <Tag of={TRUST} is={item.trustLevel} />
          <span className="text-note text-slate-500">
            {[item.agent, nFiles(item.filesChanged ?? 0), `+${item.additions ?? 0}/−${item.deletions ?? 0}`].filter(Boolean).join(' · ')} {item.commitSha && <code className="font-mono">{item.commitSha.slice(0, 8)}</code>}
          </span>
          <span className="ml-auto"><CopyLink to={`review?change=${item.id}`} /></span>
        </div>
        <h3 className="text-lead font-semibold text-white">{item.title}</h3>
        <AlsoHere about={`review:${item.id}`} />

        <div>
          <h4 className="text-note text-slate-500">{tr('Why it is waiting')}</h4>
          <ul className="mt-0.5 space-y-1">
            {reasonsOf(item).map((r, i) => (
              <li key={i} className="text-body text-slate-300">{r.text}{r.detail && <span className="block break-words text-note text-slate-500">{say(r.detail)}</span>}</li>
            ))}
          </ul>
          {(item.policy?.blocked || item.manualRelease) && <p className="mt-1 text-body text-bad">{tr('A rule keeps this change from ever being released on its own.')}</p>}
          {item.approvals?.required > 1 && (
            <p className="mt-1 text-body text-warn">
              {tr('Your rules ask for {n} approvals.', { n: item.approvals.required })} {item.approvals.missing === 1 ? tr('One is missing.') : tr('{n} are missing.', { n: item.approvals.missing })}
              {item.approvals.given.length > 0 && <> {tr('Approved so far by: {names}.', { names: item.approvals.given.map((g) => g.by).join(', ') })}</>}
            </p>
          )}
          {rules.length > 0 && item.policy?.version != null && <p className="mt-1 text-note text-slate-500">{tr('Version {n} of your rules', { n: item.policy.version })}</p>}
        </div>

        <GivenTo item={item} duty={duty} user={user} toast={toast} />

        {mine && !refused && <p className="rounded-lg border border-warn bg-warn-soft px-2.5 py-1.5 text-body text-warn">{tr('You started this change, so somebody else has to decide it.')}</p>}
        {item.alone && started(item, user) && <p className="text-body text-slate-400">{tr('You started this change. Nobody else can decide it in this project, so you may: the record will say that you did it alone.')}</p>}
        {refused && <p role="alert" className="rounded-lg border border-bad bg-bad-soft px-2.5 py-1.5 text-body text-bad">{refused}</p>}

        {approved && !refused && <p className="text-body text-slate-400">{tr('You already approved it. The approvals still missing must come from other people.')}</p>}

        <label className="block">
          <span className="mb-1 block text-note font-medium text-slate-400">{tr('If you reject it, why? (optional)')}</span>
          <textarea className="input" rows={2} maxLength={1000} value={note} disabled={mine} onChange={(e) => onNote(e.target.value)} />
          <span className="mt-1 block text-note text-slate-500">{tr('The agent reads it before its next work, so say what to do instead.')}</span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={blocked || approved} data-review="approve" data-key="a" data-key-focus="" onClick={() => onDecide(item, 'approve', comments)} className="btn-primary">{deciding === 'approve' ? <Spinner /> : <Icon name="check" />} {tr('Approve')}</button>
          <button type="button" disabled={blocked} data-review="reject" data-key="x" data-key-focus="" onClick={() => onDecide(item, 'reject', comments)} className="btn-danger">{deciding === 'reject' ? <Spinner /> : <Icon name="x" />} {tr('Reject')}</button>
          {item.commitSha && <Preview commit={item.commitSha} />}
        </div>
        {comments.list.length > 0 && (
          <p role="status" className="text-body text-info">
            {comments.list.length === 1 ? tr('1 comment on the lines.') : tr('{n} comments on the lines.', { n: comments.list.length })} {tr('If you reject the change, the agent reads them as the reason. If you approve it, they become an entry of the backlog.')}
          </p>
        )}
        <p className="text-note leading-relaxed text-slate-500">
          {tr('The change is already on the work branch. If you reject it, it is not released on its own and the agent learns to avoid it, but the code stays there until you undo it.')}
        </p>
      </div>
      {item.iterationId && <Comments about={`run:${item.iterationId}`} />}
      <div className="h-[55vh] min-h-0">
        {item.iterationId ? <Diff run={item.iterationId} comments={mine ? null : comments} /> : item.agent === 'pull-request-keeper' && item.commitSha ? <Joined sha={item.commitSha} /> : <Empty icon="file" title={tr('No run is linked to this change, so there is no diff to show.')} hint={tr('The commit is on the work branch: git shows what is in it.')} />}
      </div>
    </div>
  );
}

/** Two branches joined by the agent: only the lines it chose, against what git would have left open. */
function Joined({ sha }) {
  const res = useResource(`joined:${sha}`, () => api.joinedDiff(sha));
  return res.data ? <DiffViewer diff={res.data.diff} /> : <div className="p-4"><Resource {...res} rows={6} emptyTitle={tr('No run is linked to this change, so there is no diff to show.')} emptyHint={tr('The commit is on the work branch: git shows what is in it.')} /></div>;
}

/** A diff that could not be loaded says so: an empty panel would look like a change with nothing in it. */
function Diff({ run, comments }) {
  const res = useResource(`iteration:${run}`, () => api.iteration(run));
  return res.data ? <DiffViewer diff={res.data.diff} comments={comments} /> : <div className="p-4"><Resource {...res} rows={6} emptyTitle={tr('Run #{id} was not found', { id: run })} emptyHint={tr('It may belong to another project, or be an old one that was cleaned away.')} /></div>;
}

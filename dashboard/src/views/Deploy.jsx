import { useState } from 'react';
import { api } from '../api.js';
import { invalidateResource } from '../hooks.js';
import { Spinner } from '../components/ui.jsx';
import { useConfirm } from '../components/ConfirmDialog.jsx';
import Icon from '../components/Icon.jsx';
import PipelineStages from '../components/ship/PipelineStages.jsx';
import { BlockedNote, PromoteResult, RiskNote, RulesNote, VerifyResult } from '../components/ship/PromotionNotes.jsx';
import PromotionPlan from '../components/ship/PromotionPlan.jsx';
import CommitPicker from '../components/ship/CommitPicker.jsx';
import UnlandedWork from '../components/ship/UnlandedWork.jsx';
import AutoPromote from '../components/ship/AutoPromote.jsx';
import ChangeRequest, { heldBy } from '../components/ship/ChangeRequest.jsx';
import { OpenPreviews, Preview } from '../components/ship/Previews.jsx';
import RequestKeeper from '../components/ship/RequestKeeper.jsx';
import ReleaseWatch from '../components/ship/ReleaseWatch.jsx';
import { t as tr } from '../i18n.js';

/** "abc1234 the subject" */
const parse = (line) => { const at = line.indexOf(' '); return at < 0 ? { sha: line, msg: '' } : { sha: line.slice(0, at), msg: line.slice(at + 1) }; };

/**
 * The promotion gate: the one place where a change goes from "the fleet's work" to "what you ship".
 *
 * The work branch is a line, so promoting "up to" a commit takes it and everything older and leaves the
 * newer ones for another time.
 */
export default function Deploy({ deploy, actions }) {
  const d = deploy || {};
  const base = d.baseBranch || 'main';
  const commits = (d.commits || []).map(parse);
  const [picked, setPicked] = useState(null);
  // A commit chosen and then promoted by someone else is no longer in the list: fall back to all of them.
  const selected = commits.some((c) => c.sha === picked) ? picked : null;
  const at = Math.max(0, commits.findIndex((c) => c.sha === selected));
  const included = commits.length - at;
  // The server names what the rules hold back up to the newest commit. What is left out of this release is not held.
  const request = heldBy(d.changeRequest, commits, at);
  const holds = [...(d.overrideNeeded || []).filter((h) => !commits.slice(0, at).some((c) => h.startsWith(c.sha))), ...(request ? [request] : [])];

  const [busy, setBusy] = useState(null); // promote, plan or verify
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [plan, setPlan] = useState(null);
  const [verified, setVerified] = useState(null);
  const [confirm, confirmUI] = useConfirm();

  const refresh = () => {
    actions?.refetch?.();
    ['unlanded', 'auto-promote', 'dora:*'].forEach(invalidateResource);
  };
  const during = async (name, fn) => {
    setBusy(name);
    setError(null);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(null); }
  };

  const pick = (sha) => { setPicked(sha); setVerified(null); };

  // Not `actions.promote`: the store passes on the commit and drops the options, so "set my edits aside" was
  // sent as a plain promotion and refused.
  const promote = (opts = {}) => during('promote', async () => {
    setResult(null);
    setResult(await api.promote(selected, opts));
    pick(null);
    refresh();
  });
  const applyPlan = (shas, opts) => during('promote', async () => {
    const r = await api.applyPromotionPlan(shas, opts);
    if (r.ok === false) { setError([r.error, r.hint].filter(Boolean).join('. ')); return; }
    setResult(r);
    setPlan(null);
    refresh();
  });
  const makePlan = () => during('plan', async () => { setPlan(null); setPlan(await api.planPromotion()); });
  // One state is installed, the last commit chosen: checking that one settles it for all.
  const verify = () => during('verify', async () => { setVerified(null); setVerified(await api.verifyCommit(selected || commits[0].sha)); });

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      {confirmUI}
      <PipelineStages deploy={d} base={base} />

      <section className="card p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-white">
          {!(d.ahead > 0) ? tr('{base} is up to date', { base }) : d.ahead === 1 ? tr('1 commit is ready to promote') : tr('{n} of {m} commits selected', { n: included, m: d.ahead })}
        </h2>
        {d.contentDiff && d.ahead > 0 && (
          <p className={`mt-1 text-[12px] ${d.contentDiff.identical ? 'text-amber-400' : 'text-slate-400'}`}>
            {d.contentDiff.identical
              ? tr('The files are already the same on both branches: these commits bring nothing new to {base}.', { base })
              : d.contentDiff.files === 1 ? tr('Only 1 file really differs from {base}.', { base }) : tr('{n} files really differ from {base}.', { n: d.contentDiff.files, base })}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => promote()} disabled={!!busy || !d.canPromote || holds.length > 0} className="btn-primary">
            {busy === 'promote' ? <><Spinner /> {tr('Promoting…')}</> : <><Icon name="up" /> {tr('Promote to {base}', { base })}</>}
          </button>
          <button type="button" onClick={verify} disabled={!!busy || !commits.length} className="btn-ghost" title={tr('Runs the tests and starts the app at the commit you chose')}>
            {busy === 'verify' ? <><Spinner /> {tr('Checking…')}</> : <><Icon name="check" /> {tr('Check it first')}</>}
          </button>
          {commits.length > 0 && <Preview commit={selected || commits[0].sha} />}
          <button type="button" onClick={makePlan} disabled={!!busy || !d.ahead} className="btn-ghost" title={tr('Finds which commits can land without the broken ones. It works on a throwaway copy and changes nothing.')}>
            {busy === 'plan' ? <><Spinner /> {tr('Planning…')}</> : <><Icon name="plan" /> {tr('Skip the broken ones')}</>}
          </button>
        </div>

        {error && <p role="alert" className="mt-3 text-[12px] text-rose-400">{error}</p>}
        {result && <PromoteResult result={result} />}
        {d.blockedReason && d.ahead > 0 && <BlockedNote deploy={d} base={base} busy={busy} confirm={confirm} onPromote={() => promote({ stash: true })} />}
        {holds.length > 0 && d.ahead > 0 && <RulesNote holds={holds} stash={!!d.blockingFiles?.length} base={base} busy={busy} confirm={confirm} onRelease={promote} />}
        {verified && <VerifyResult result={verified} />}
        {plan && <PromotionPlan plan={plan} deploy={d} base={base} busy={busy} confirm={confirm} onApply={applyPlan} />}
        {d.risk && d.ahead > 0 && <RiskNote risk={d.risk} ahead={d.ahead} onSelect={pick} />}
      </section>

      <OpenPreviews />
      <RequestKeeper base={base} onChanged={refresh} />
      <ChangeRequest desk={d.changeRequest} commits={commits} at={at} base={base} onChanged={refresh} />

      {commits.length > 0 && (
        <CommitPicker
          commits={commits}
          selected={selected}
          conflicts={d.conflictingCommits || {}}
          risks={Object.fromEntries((d.risk?.commits || []).map((c) => [c.sha, c]))}
          base={base}
          onSelect={pick}
        />
      )}

      <UnlandedWork base={base} onChanged={refresh} />
      <AutoPromote base={base} onPromoted={refresh} />
      <ReleaseWatch />
    </div>
  );
}

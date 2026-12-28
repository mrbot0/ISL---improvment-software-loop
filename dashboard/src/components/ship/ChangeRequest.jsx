import { api } from '../../api.js';
import Icon from '../Icon.jsx';
import { Spinner, ago } from '../ui.jsx';
import { useToast } from '../Toast.jsx';
import { useAction } from './useAction.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';

const STATE = {
  asked: ['waiting for approval', 'bg-amber-500/15 text-amber-300'], approved: ['approved', 'bg-emerald-500/15 text-emerald-300'], refused: ['sent back or cancelled', 'bg-rose-500/15 text-rose-300'],
  out: ['released, being watched', 'bg-sky-500/15 text-sky-300'], closed: ['closed', 'bg-ink-800 text-slate-400'],
};

/** Why the commits chosen here wait for the register of the company, or null, in the words of the server. The server answers for the last commit it was asked for: an older one is in it too. */
export function heldBy(desk, commits, at) {
  if (!desk?.waits || !commits.length) return null;
  if (desk.hold) return desk.hold;
  const covered = commits.findIndex((c) => c.sha === desk.covered);
  return covered >= 0 && at >= covered ? null : `the change request ${desk.request.number} does not cover the last commits: release up to the ones it covers, or ask for a new one`;
}

/** The change request of this release in ServiceNow. Without one connected there is nothing to show. */
export default function ChangeRequest({ desk, commits, at, base, onChanged }) {
  const [busy, run] = useAction();
  const toast = useToast();
  if (!desk) return null;
  const { request: r } = desk;
  const covered = commits.findIndex((c) => c.sha === desk.covered);
  const mayAsk = commits.length > 0 && !(covered >= 0 && at >= covered);
  const act = async (name, fn, done) => { const got = await run(name, fn); if (got) toast(done(got), { type: 'success' }); onChanged(); };
  return (
    <section className="card p-4 sm:p-5" aria-label={tr('Change request')}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-white">{tr('Change request')}</h2>
        {r && <span className={`pill ${STATE[r.state][1]}`}>{tr(STATE[r.state][0])}</span>}
        <div className="flex-1" />
        {r && r.state !== 'closed' && (
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => act('look', api.lookAtChangeRequest, () => tr('Read again in ServiceNow'))}>{busy === 'look' ? <Spinner /> : <Icon name="refresh" />} {tr('Look again')}</button>
        )}
        {mayAsk && (
          <button type="button" className={desk.waits ? 'btn-primary' : 'btn-ghost'} disabled={!!busy} onClick={() => act('ask', () => api.askForChange(commits[at].sha), (got) => tr('Opened: {number}', got))}>
            {busy === 'ask' ? <Spinner /> : <Icon name="plus" />} {at > 0 ? tr('Ask for the commits you chose') : tr('Ask for these commits')}
          </button>
        )}
      </div>
      <p className="mt-1 text-[12px] text-slate-500">
        {desk.waits ? tr('Nothing goes to {base} before it is approved in ServiceNow.', { base }) : tr('ISL opens one in ServiceNow for every release, and closes it with how it went.')}
      </p>
      {r && (
        <p className="mt-2 break-words text-[12px] text-slate-300">
          {r.url ? <a className="underline decoration-ink-600 hover:text-white" href={r.url} target="_blank" rel="noopener noreferrer">{r.number}</a> : r.number}
          <span className="text-slate-500"> · {tr('asked by {who} {when}', { who: r.askedBy, when: ago(r.askedAt) })}</span>
          {covered > 0 && <span className="text-amber-300"> · {covered === 1 ? tr('the last commit is not in it') : tr('the last {n} commits are not in it', { n: covered })}</span>}
          {r.note && <span className="block text-amber-300">{say(r.note)}</span>}
        </p>
      )}
    </section>
  );
}

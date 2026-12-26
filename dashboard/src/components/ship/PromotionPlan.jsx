import { useState } from 'react';
import Icon from '../Icon.jsx';
import { Note } from './PromotionNotes.jsx';
import { t as tr } from '../../i18n.js';

/**
 * The commits that can land without the broken ones.
 *
 * Promoting normally takes everything up to a commit, so one bad commit blocks all that follow. The plan
 * re-applies only the good ones, and each was really applied in a throwaway copy before being offered here.
 */
export default function PromotionPlan({ plan, deploy: d, base, busy, confirm, onApply }) {
  const [open, setOpen] = useState(false);
  if (plan.ok === false) return <Note tone="bad" role="alert">{plan.error}</Note>;

  const good = plan.plan || [];
  const left = plan.excluded || [];
  const present = plan.alreadyPresent?.length || 0;
  const overlaps = d.blockingFiles?.length > 0;

  const approve = async () => {
    const message = [
      left.length ? tr('They are applied again on top of {base}. The {n} left out stay on the work branch.', { base, n: left.length }) : tr('They are applied again on top of {base}.', { base }),
      overlaps ? tr('The files you are editing are set aside and put back.') : null,
    ].filter(Boolean).join(' ');
    if (await confirm({
      title: good.length === 1 ? tr('Promote 1 commit?') : tr('Promote {n} commits?', { n: good.length }),
      message,
      confirmLabel: tr('Promote'),
      tone: 'primary',
    })) onApply(good.map((p) => p.sha), { stash: overlaps });
  };

  return (
    <Note tone="info" role="status">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 font-medium">{plan.summary}</span>
        {good.length > 0 && (
          <button type="button" className="btn-primary" disabled={!!busy} onClick={approve}>
            <Icon name="up" /> {good.length === 1 ? tr('Promote this commit') : tr('Promote these {n}', { n: good.length })}
          </button>
        )}
      </div>
      <p className="mt-1 text-[11px] opacity-80">
        {good.length > 0
          ? tr('Each one has already been applied in a throwaway copy, so it is known to fit.')
          : tr('Nothing failed. What these commits carry is already on {base}.', { base })}
      </p>
      {present > 0 && (
        <p className="mt-1 text-[11px] opacity-80">
          {present === 1 ? tr('1 commit is already on {base} by another route. There is nothing to do about it.', { base }) : tr('{n} commits are already on {base} by another route. There is nothing to do about them.', { n: present, base })}
        </p>
      )}
      {left.length > 0 && (
        <>
          <button type="button" aria-expanded={open} className="mt-1.5 inline-flex items-center gap-1 text-[11px] underline opacity-90 hover:opacity-100" onClick={() => setOpen((v) => !v)}>
            <Icon name={open ? 'chevron-down' : 'chevron-right'} /> {left.length === 1 ? tr('The commit left out') : tr('The {n} commits left out', { n: left.length })}
          </button>
          {open && (
            <ul className="mt-1 max-h-64 space-y-1 overflow-auto text-[11px]">
              {left.map((e) => (
                <li key={e.sha} className="flex gap-2">
                  {/* Red: refused by itself. Grey: held back because it needs one of the red ones. */}
                  <code className={`shrink-0 font-mono ${e.direct ? 'text-rose-300' : 'text-slate-500'}`}>{e.sha}</code>
                  <span className="min-w-0 flex-1"><span className="text-slate-300">{e.subject}</span><span className="block opacity-75">{e.why}</span></span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Note>
  );
}

import Icon from '../Icon.jsx';
import { t as tr } from '../../i18n.js';
import { RISK, word } from './words.js';
import { Pill } from '../ui.jsx';

/** Risks already shown elsewhere in the row, or that say nothing about the commit itself. */
const SHOWN_ELSEWHERE = new Set(['conflict', 'unknown-origin']);

/**
 * The commits waiting to be promoted, newest first. Choosing one takes it and everything older: the work
 * branch is a line, and the release branch only ever moves forward along it.
 */
export default function CommitPicker({ commits, selected, conflicts, risks, base, onSelect }) {
  const at = Math.max(0, commits.findIndex((c) => c.sha === selected));
  return (
    <section className="card">
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-800 px-4 py-2.5">
        <h2 className="text-lead font-semibold text-white">{tr('Choose how far to promote')}</h2>
        <span className="min-w-[14rem] flex-1 text-note text-slate-500">{tr('You take the commit you choose and all the older ones.')}</span>
        <button type="button" onClick={() => onSelect(null)} disabled={!selected} className="btn-ghost">{tr('Select all')}</button>
      </div>
      <ul className="divide-y divide-ink-800/60">
        {commits.map(({ sha, msg }, i) => {
          const included = i >= at;
          const chosen = i === at;
          // The commit that touches a file being edited: every choice from here up is refused.
          const files = conflicts[sha];
          return (
            <li key={sha}>
              <button
                type="button"
                aria-pressed={chosen}
                onClick={() => onSelect(sha)}
                className={`flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-left text-body transition-colors hover:bg-ink-800/40 sm:flex-nowrap ${files && included ? 'bg-warn-soft' : ''}`}
                title={files ? tr('It changes files you are editing: {files}. Choose an older commit to avoid it.', { files: files.join(', ') }) : undefined}
              >
                <span className={`grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${chosen ? 'border-pick bg-pick' : included ? 'border-good' : 'border-ink-600'}`}>
                  {chosen && <span className="h-1.5 w-1.5 rounded-full bg-ink-900" />}
                </span>
                <code className="font-mono text-note text-slate-500">{sha}</code>
                <span className={`min-w-[55%] flex-1 truncate sm:min-w-0 ${included ? 'text-slate-300' : 'text-slate-500'}`}>{msg}</span>
                {(risks[sha]?.risks || []).filter((r) => !SHOWN_ELSEWHERE.has(r.code)).map((r) => (
                  <Pill key={r.code} tone={r.blocks ? 'bad' : 'warn'} title={[r.why, r.detail].filter(Boolean).join('. ')}>{RISK[r.code] ? word(RISK, r.code) : r.label}</Pill>
                ))}
                {files
                  ? <Pill tone="warn">{tr('clashes with your edits')}</Pill>
                  : <span className={`text-note ${chosen ? 'font-medium text-white' : included ? 'text-good' : 'text-slate-500'}`}>{chosen ? tr('up to here') : included ? tr('included') : tr('stays behind')}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-ink-800 px-4 py-2 text-note text-slate-500">{tr('{base} only moves forward: its history is never rewritten.', { base })}</p>
    </section>
  );
}

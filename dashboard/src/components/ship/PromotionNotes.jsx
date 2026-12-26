import { useState } from 'react';
import { api } from '../../api.js';
import Icon from '../Icon.jsx';
import { Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { RISK, word } from './words.js';

const TONES = {
  good: 'border-emerald-900/50 bg-emerald-950/30 text-emerald-300',
  warn: 'border-amber-900/50 bg-amber-950/30 text-amber-300',
  bad: 'border-rose-900/50 bg-rose-950/30 text-rose-300',
  info: 'border-sky-900/50 bg-sky-950/25 text-sky-200',
};

/** A coloured note under the promotion buttons. */
export const Note = ({ tone, role, children }) => (
  <div role={role} className={`mt-3 rounded-lg border px-3 py-2 text-[12px] ${TONES[tone]}`}>{children}</div>
);

export const FileList = ({ files }) => (
  <ul className="mt-1.5 max-h-40 space-y-0.5 overflow-auto break-all font-mono text-[11px]">
    {files.map((f) => <li key={f}>{f}</li>)}
  </ul>
);

/** Why nothing can be promoted, and the one-click way out when the reason is a few edited files. */
export function BlockedNote({ deploy: d, base, busy, confirm, onPromote }) {
  const files = d.blockingFiles || [];
  const others = (d.dirtyCount || 0) - files.length;
  const setAside = async () => {
    if (await confirm({
      title: files.length === 1 ? tr('Set 1 edited file aside and promote?') : tr('Set {n} edited files aside and promote?', { n: files.length }),
      message: tr('Your edits are put away, {base} moves forward, then your edits come back on top. Nothing is lost: if they clash with what was just promoted, you find both versions marked in the files and choose.', { base }),
      confirmLabel: tr('Set aside and promote'),
      tone: 'primary',
    })) onPromote();
  };
  return (
    <Note tone="warn">
      <p>{tr('This cannot be promoted yet: {reason}', { reason: say(d.blockedReason) })}</p>
      {files.length > 0 && (
        <>
          <FileList files={files} />
          <p className="mt-1.5 text-[11px] text-amber-300">
            {others > 0
              ? (others === 1 ? tr('The other file you edited is not in the way.') : tr('The other {n} files you edited are not in the way.', { n: others }))
              : tr('The commits you selected would overwrite these files.')}
            {' '}
            {tr('Selecting an older commit below often avoids them.')}
          </p>
          <button type="button" className="btn-ghost mt-2" disabled={!!busy} onClick={setAside}>
            <Icon name="undo" /> {tr('Set my edits aside and promote')}
          </button>
        </>
      )}
    </Note>
  );
}

/** The rules of the project that hold this release back, and the way to go ahead all the same. */
export function RulesNote({ holds, stash, base, busy, confirm, onRelease }) {
  const release = async () => {
    if (await confirm({
      title: tr('Release against your own rules?'),
      message: [
        tr('What the rules hold back goes to {base} with everything else. Your name is written in the audit record.', { base }),
        stash && tr('The files you are editing are put away and come back on top afterwards.'),
      ].filter(Boolean).join(' '),
      confirmLabel: tr('Release anyway'),
    })) onRelease({ override: true, stash });
  };
  return (
    <Note tone="warn">
      <p>{tr('The rules of this project hold back what is waiting:')}</p>
      <ul className="mt-1.5 list-disc space-y-0.5 break-words pl-4">{holds.map((h) => <li key={h}>{say(h)}</li>)}</ul>
      <p className="mt-1.5 text-[11px] text-amber-300">{tr('You can release an older commit that no rule touches, or go ahead with an explicit confirmation.')}</p>
      <button type="button" className="btn-ghost mt-2" disabled={!!busy} onClick={release}><Icon name="shield" /> {tr('Release anyway')}</button>
    </Note>
  );
}

/**
 * How far it is safe to go.
 *
 * What lands is always everything up to the selected commit, so a risky commit in the middle cannot be
 * skipped here: the note says where the safe part ends and selects it.
 */
export function RiskNote({ risk, ahead, onSelect }) {
  const [fixing, setFixing] = useState(false);
  const [fix, setFix] = useState(null);
  const stop = risk.blockedAt;
  // A warning does not stop a promotion, but it is a known risk: it is counted and named.
  const warned = {};
  for (const c of risk.commits || []) for (const r of c.risks || []) if (!r.blocks) warned[r.code] = { label: r.label, n: (warned[r.code]?.n || 0) + 1 };
  const warnings = Object.entries(warned);

  const repair = async () => {
    setFixing(true);
    setFix(null);
    try {
      setFix(await api.autofixCommit(stop.sha));
    } catch (e) {
      setFix({ error: e.message });
    } finally {
      setFixing(false);
    }
  };

  return (
    <>
      <Note tone={stop ? 'info' : warnings.length ? 'warn' : 'good'}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{tr(warnings.length ? 'The checks do not stop {n} of {m} commits' : '{n} of {m} commits have no known risk', { n: risk.safeCount, m: ahead })}</span>
          {risk.safeUpTo && risk.safeCount < ahead && (
            <button type="button" className="btn-ghost" onClick={() => onSelect(risk.safeUpTo)}>{tr('Select only the safe ones')}</button>
          )}
        </div>
        {warnings.length > 0 && (
          <p className="mt-1 text-[11px]">
            {tr('Read these before you promote:')} {warnings.map(([code, w]) => `${RISK[code] ? word(RISK, code) : w.label} (${w.n})`).join(', ')}
          </p>
        )}
        {(stop || !warnings.length) && <p className="mt-1 text-[11px]">
          {stop ? tr('A promotion takes every commit up to the one you choose, so nothing after {sha} can go without it.', { sha: stop.sha }) : tr('Every commit passed the checks recorded for it.')}
        </p>}
        {stop && (
          <div className="mt-1.5 border-t border-white/10 pt-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <code className="font-mono text-[11px]">{stop.sha}</code>
              <span className="min-w-0 flex-1 truncate" title={stop.subject}>{stop.subject}</span>
              {stop.fixable && (
                <button type="button" className="btn-ghost" disabled={fixing} onClick={repair} title={tr('Starts this commit in a throwaway copy and looks for a repair. Your branches do not change.')}>
                  {fixing ? <><Spinner /> {tr('Repairing…')}</> : <><Icon name="wrench" /> {tr('Try to repair it')}</>}
                </button>
              )}
            </div>
            <ul className="mt-1 space-y-0.5 text-[11px]">
              {stop.risks.filter((r) => r.blocks).map((r) => <li key={r.code}><strong>{RISK[r.code] ? word(RISK, r.code) : r.label}</strong>: {say(r.detail || r.why)}</li>)}
            </ul>
            {!stop.fixable && <p className="mt-1 text-[11px]">{tr('ISL cannot repair this one for you.')}</p>}
          </div>
        )}
      </Note>
      {fix && (
        <Note tone={fix.repaired ? 'good' : 'warn'} role="status">
          {say(fix.notFixable ? fix.reason : fix.error || fix.summary)}
          {fix.files?.length > 0 && <FileList files={fix.files} />}
        </Note>
      )}
    </>
  );
}

/** What the tests and the boot check said about the commit that would land. */
export function VerifyResult({ result: r }) {
  return (
    <Note tone={r.nothingChecked ? 'warn' : r.ok ? 'good' : 'bad'} role="status">
      <p className="font-medium">{say(r.error || r.summary)}</p>
      {/* "There are no tests" and "every test passed" are different claims. */}
      {r.suitesRun === 0 && !r.error && !r.nothingChecked && <p className="mt-0.5 text-[11px]">{tr('This project has no tests ISL can run, so only the start of the app was checked.')}</p>}
      {(r.suites || []).filter((s) => s.ok === false).map((s) => (
        <pre key={`${s.dir}-${s.id}`} className="mt-1 max-h-40 overflow-auto rounded border border-ink-800 bg-ink-950/60 p-1.5 text-[10px]">{s.output}</pre>
      ))}
    </Note>
  );
}

/**
 * What a promotion did, and where the person's own edits are now.
 *
 * When they clash, git has already written both versions into the files and kept the stash: running
 * `git stash pop` again would fail, so the only two steps left are to choose in the files and drop it.
 */
export function PromoteResult({ result: r }) {
  const s = r.stashed;
  const n = s?.files?.length || 0;
  return (
    <Note tone="good" role="status">
      <p>{r.promoted === 1 ? tr('1 commit promoted. {base} is now at {sha}.', { base: r.branch, sha: r.to }) : tr('{n} commits promoted. {base} is now at {sha}.', { n: r.promoted, base: r.branch, sha: r.to })}</p>
      {s?.restored && <p className="mt-0.5 text-[11px]">{n === 1 ? tr('Your edited file was set aside and is back.') : tr('Your {n} edited files were set aside and are back.', { n })}</p>}
      {s && !s.restored && (
        <div className="mt-1.5 text-amber-300">
          <p>{tr('Your edits clash with what was promoted. Both versions are already marked in these files: choose what to keep, then delete the copy that was set aside.')}</p>
          <FileList files={s.conflictedFiles?.length ? s.conflictedFiles : s.files || []} />
          <code className="mt-1.5 block font-mono text-[11px]">git stash drop</code>
        </div>
      )}
    </Note>
  );
}

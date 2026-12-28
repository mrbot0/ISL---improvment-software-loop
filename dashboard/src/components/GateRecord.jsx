import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';
import CopiedList from './CopiedList.jsx';

/*
 * What the two checks without a mark found: are the new lines run by any test, and does the code still
 * behave as before. Three rules, because getting them wrong is worse than showing nothing:
 *   - not measured is not zero;
 *   - a check that only warns is never as red as one that blocks: the change did land;
 *   - the colour follows the limit, not the number: 55% against a limit of 50 is good.
 */

const pct = (n) => (n == null ? '—' : `${n}%`);
const GOOD = 'bg-emerald-500/15 text-emerald-300';
const WARN = 'bg-amber-500/15 text-amber-300';
const BAD = 'bg-rose-500/15 text-rose-300';
const QUIET = 'bg-ink-800 text-slate-400';

/** The short form, for a row in a list. Nothing at all when neither check has anything to say. */
export function GatePills({ gates }) {
  const cov = gates?.coverage;
  const beh = gates?.behaviour;
  const mut = gates?.mutation;
  const cop = gates?.copied;
  const blocks = cov?.mode === 'enforce';
  return (
    <>
      {cov && (cov.applicable ? (
        <span
          className={`pill ${cov.pass === false ? (blocks ? BAD : WARN) : GOOD}`}
          title={cov.pass === false && !blocks ? tr('Below the limit. It only warns: the change was not blocked.') : undefined}
        >
          {tr('{pct} of new lines tested', { pct: pct(cov.pct) })}
        </span>
      ) : <span className={`pill ${QUIET}`} title={cov.reason}>{tr('new lines not measured')}</span>)}
      {beh && (
        <span className={`pill ${beh.veto ? BAD : beh.checked ? GOOD : QUIET}`} title={say(beh.summary)}>
          {beh.veto ? tr('behaves differently') : beh.checked ? tr('behaves as before') : tr('behaviour not compared')}
        </span>
      )}
      {mut?.checked && (
        <span className={`pill ${mut.noticed === mut.tried ? GOOD : WARN}`} title={tr('Small mistakes put in the new code on purpose, to see whether a test fails.')}>
          {tr('mistakes the tests noticed: {n} of {m}', { n: mut.noticed, m: mut.tried })}
        </span>
      )}
      {cop?.count > 0 && <span className={`pill ${cop.serious ? (cop.mode === 'enforce' ? BAD : WARN) : QUIET}`}>{tr('code of others: {n}', { n: cop.count })}</span>}
    </>
  );
}

const Row = ({ label, children }) => (
  <div className="flex flex-col gap-x-2 text-[12px] sm:flex-row">
    <dt className="w-32 shrink-0 text-slate-500">{label}</dt>
    <dd className="min-w-0 flex-1 break-words text-slate-300">{children}</dd>
  </div>
);

const Panel = ({ title, note, children }) => (
  <div className="rounded-lg border border-ink-800 bg-ink-950/40 p-3">
    <div className="mb-1.5 flex flex-wrap items-baseline gap-x-2">
      <h4 className="text-[12px] font-medium text-slate-200">{title}</h4>
      {note && <span className="text-[11px] text-slate-500">{note}</span>}
    </div>
    {children}
  </div>
);

const Items = ({ list, className }) => <ul className="space-y-0.5">{list.map((v, i) => <li key={i} className={className}>{v}</li>)}</ul>;

const MODE = { enforce: { label: 'Below the limit, the change is undone' }, advisory: { label: 'It only warns' } };

/** The full form. `detail` comes with a single run, `gates` with every row: with the second alone there is no list of files. */
export function GateRecord({ gates, detail }) {
  const cov = detail?.coverage || gates?.coverage;
  const beh = detail?.behaviour || gates?.behaviour;
  const mut = detail?.mutation || gates?.mutation;
  const cop = detail?.copied;
  if (!cov && !beh && !mut && !cop) return null;
  return (
    <section className="space-y-2.5 border-b border-ink-800 px-4 py-3">
      <h3 className="text-[12px] font-medium text-slate-300">{tr('What the checks found')}</h3>
      {cov && (
        <Panel title={tr('Are the new lines tested?')} note={MODE[cov.mode] && tr(MODE[cov.mode].label)}>
          {cov.applicable ? <Measured cov={cov} /> : <NotMeasured cov={cov} />}
        </Panel>
      )}
      {mut && (
        <Panel title={tr('Would the tests notice a mistake?')} note={mut.mode === 'enforce' ? tr('If they notice none, the change is undone') : tr('It only warns')}>
          <dl className="space-y-1">
            {!mut.checked ? <Row label={tr('Not tried')}>{say(mut.reason)}</Row> : (
              <Row label={tr('Noticed')}><span className={mut.noticed === mut.tried ? 'text-emerald-300' : 'text-amber-300'}>{tr('{n} of {m} mistakes put in on purpose', { n: mut.noticed, m: mut.tried })}</span></Row>
            )}
            {mut.missed?.length > 0 && (
              <Row label={tr('Not noticed')}>
                <ul className="space-y-0.5">{mut.missed.map((m) => <li key={`${m.file}:${m.line}`} className="break-all font-mono text-[11px]">{m.file}:{m.line} <span className="text-slate-500">{m.from} → {m.to}</span></li>)}</ul>
              </Row>
            )}
          </dl>
        </Panel>
      )}
      {cop && (
        <Panel title={tr('Did somebody else write it?')} note={cop.mode === 'enforce' ? tr('If the licence does not allow it, the change is undone') : tr('If the licence does not allow it, a person decides')}>
          {!cop.checked && <p className="text-[12px] text-amber-300">{tr('The libraries could not be read: {why}', { why: say(cop.reason) })}</p>}
          {cop.checked && cop.cut && <p className="text-[12px] text-amber-300">{tr('The libraries are too many for one search: some were not read.')}</p>}
          {cop.found.length + cop.marks.length ? <CopiedList found={cop.found} marks={cop.marks} />
            : cop.checked && <p className="text-[12px] text-slate-300">{tr('Nothing the same was found in {n} libraries.', { n: cop.packages })}</p>}
        </Panel>
      )}
      {beh && (
        <Panel title={tr('Does it still behave as before?')}>
          <dl className="space-y-1">
            {!beh.checked ? <Row label={tr('Not checked')}>{say(beh.summary || beh.reason) || tr('This check did not run')}</Row> : (
              <>
                <Row label={tr('Result')}><span className={beh.veto ? 'text-rose-300' : 'text-emerald-300'}>{say(beh.summary)}</span></Row>
                {beh.violations?.length > 0 && <Row label={tr('What changed')}><Items list={beh.violations} className="text-rose-300" /></Row>}
                {/* A test that now passes is a change too. It never blocks, but hiding it would lose the good news. */}
                {beh.notes?.length > 0 && <Row label={tr('Notes')}><Items list={beh.notes} className="text-slate-400" /></Row>}
              </>
            )}
          </dl>
        </Panel>
      )}
    </section>
  );
}

/** Why there is no figure. "Nothing was found to run" and "it ran and broke" need different fixes. */
function NotMeasured({ cov }) {
  return (
    <dl className="space-y-1">
      <Row label={tr('Not measured')}>{say(cov.reason) || tr('no reason was recorded')}</Row>
      {cov.triedDirs?.length > 0 && (
        <Row label={tr('Looked in')}><ul className="space-y-0.5">{cov.triedDirs.map((d) => <li key={d.dir}><code className="font-mono text-slate-400">{d.dir}</code>: {d.outcome}</li>)}</ul></Row>
      )}
      {cov.runners?.filter((r) => r.error).map((r) => (
        <Row key={`${r.id}-${r.dir}`} label={tr('{tool} in {folder}', { tool: r.id, folder: r.dir })}>
          {r.exitCode != null ? tr('Exit code {code}: {why}', { code: r.exitCode, why: r.error }) : r.error}
          {r.output && <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-all rounded border border-ink-800 bg-ink-950/60 p-1.5 text-[11px] leading-relaxed text-slate-500">{r.output}</pre>}
        </Row>
      ))}
      {cov.blockers?.map((b) => (
        <Row key={b.dir} label={tr('To measure it')}><code className="font-mono text-slate-300">{b.install}</code> <span className="text-slate-500">({b.dir})</span></Row>
      ))}
    </dl>
  );
}

function Measured({ cov }) {
  const failed = cov.pass === false || cov.verdict?.pass === false;
  const tint = !failed ? 'text-emerald-300' : cov.mode === 'enforce' ? 'text-rose-300' : 'text-amber-300';
  return (
    <>
      <dl className="space-y-1">
        <Row label={tr('Tested')}>
          <span className={tint}>{cov.executable == null ? pct(cov.pct) : tr('{pct} of {n} new lines', { pct: pct(cov.pct), n: cov.executable })}</span>
          {cov.floor != null && <span className="text-slate-500"> ({tr('the limit is {n}%', { n: cov.floor })})</span>}
        </Row>
        {failed && cov.verdict?.reason && <Row label={tr('Outcome')}>{say(cov.verdict.reason)}</Row>}
        {cov.suiteGreen === false && <Row label={tr('Careful')}>{tr('Some tests were failing, so the real figure may be higher.')}</Row>}
        {cov.unmeasuredFiles?.length > 0 && <Row label={tr('No test loads')}>{cov.unmeasuredFiles.join(', ')}</Row>}
      </dl>
      {cov.files?.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {cov.files.map((f) => (
            <li key={f.file} className="flex items-baseline gap-2 text-[11px]">
              <span className={`w-10 shrink-0 text-right font-mono ${f.pct < (cov.floor ?? 50) ? 'text-amber-300' : 'text-slate-400'}`}>{pct(f.pct)}</span>
              <code className="min-w-0 flex-1 truncate font-mono text-slate-400" title={f.file}>{f.file}</code>
              {f.missedTotal > 0 && (
                <span className="shrink-0 text-slate-500" title={f.missedLines?.length ? tr('Lines no test runs: {lines}', { lines: `${f.missedLines.join(', ')}${f.missedTotal > f.missedLines.length ? ' …' : ''}` }) : undefined}>
                  {f.missedTotal === 1 ? tr('1 line without a test') : tr('{n} lines without a test', { n: f.missedTotal })}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

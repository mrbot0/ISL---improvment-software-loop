import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import { Resource } from '../Resource.jsx';
import Icon from '../Icon.jsx';
import { Churn, Spinner } from '../ui.jsx';
import { getLocale, t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { useAction } from './hooks.js';
import { Field, Kept, Note, Panel, State } from './parts.jsx';
import Signing, { SignatureNote } from './Signing.jsx';

export const dateTime = (ts) => new Date(ts).toLocaleString(getLocale(), { dateStyle: 'short', timeStyle: 'short' });

/** Every entry holds the hash of the one before it, so a change or a gap shows. */
export const ChainState = ({ chain }) => {
  if (!chain) return null;
  return <State ok={chain.ok}>{chain.ok ? tr('untouched') : tr('altered at entry {n}: {why}', { n: chain.brokenAt ?? '?', why: say(chain.reason) || '—' })}</State>;
};

export default function Record({ toast, canWrite = true, can = () => true }) {
  return (
    <div className="space-y-3">
      {can('audit.read') && <Trail toast={toast} canWrite={canWrite} />}
      {can('evidence.read') && <Evidence toast={toast} />}
      {can('evidence.read') && <Signing toast={toast} />}
      <Verify />
    </div>
  );
}

function Trail({ toast, canWrite }) {
  const res = useResource('governance-audit', () => api.auditTrail(60), { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const [kept, setKept] = useState(null); // the last seal: how many entries, and the file they went to
  const chain = res.data?.chain;
  const total = (chain?.rows || 0) + (chain?.unchainedLegacy || 0);

  const seal = async () => {
    const sure = await confirm({
      title: tr('Close the record up to here?'),
      message: tr('All the entries written so far ({n}) leave this page and go to a file in the data folder of ISL. Here only one seal is kept: how many they were and the code that proves they were untouched. This cannot be undone.', { n: total }),
      confirmLabel: tr('Move and seal'),
      typed: tr('seal'),
    });
    if (!sure) return;
    const answer = await act(() => api.sealAudit(null));
    if (!answer) return;
    if (answer.sealed) setKept(answer);
    else toast?.(answer.reason, { type: 'error', title: tr('The record was not sealed') });
    res.refetch();
  };

  return (
    <Panel
      title={tr('What was done, and by whom')}
      subtitle={tr('Sign-ins, project switches, approvals and changes to the rules. Each entry is tied to the one before, so an edit shows.')}
      state={<ChainState chain={chain} />}
      action={canWrite && chain?.rows > 0 && <button type="button" className="btn-ghost" disabled={busy} onClick={seal}>{busy ? <Spinner /> : <Icon name="lock" />} {tr('Seal the record')}</button>}
    >
      {confirmUI}
      {kept && <Kept seal={kept} />}
      {chain?.unchainedLegacy > 0 && <p className="text-[11px] text-slate-500">{tr('{n} older entries were written before this protection existed: nothing can be said about them.', { n: chain.unchainedLegacy })}</p>}
      <Resource {...res} isEmpty={(d) => !d?.entries?.length} emptyIcon="report" emptyTitle={tr('Nothing recorded yet')}>
        {(d) => (
          <div className="max-h-80 overflow-auto">
            <table className="table">
              <thead><tr><th scope="col">{tr('When')}</th><th scope="col">{tr('What')}</th><th scope="col">{tr('Who')}</th><th scope="col">{tr('On')}</th></tr></thead>
              <tbody>
                {d.entries.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap tabular-nums">{dateTime(e.ts)}</td>
                    <td>{e.action}</td>
                    <td className="break-words">{e.actor}</td>
                    <td className="max-w-xs truncate" title={e.target || undefined}>{e.target || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Resource>
    </Panel>
  );
}

function download(pack) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `evidence-iteration-${pack.subject.iterationId}.json` });
  a.click();
  URL.revokeObjectURL(url);
}

function Evidence({ toast }) {
  const res = useResource('governance-evidence', () => api.evidenceList(), { interval: SAFETY_NET_MS });
  const [pack, setPack] = useState(null);
  const [busy, act] = useAction(toast);
  const open = async (id) => {
    if (pack?.subject?.iterationId === id) return setPack(null);
    const answer = await act(() => api.evidencePack(id));
    if (answer) setPack(answer);
  };
  return (
    <Panel title={tr('Evidence of each change')} subtitle={tr('Who approved a change, what checked it and the change itself, in one file you can hand to an auditor.')}>
      <Resource {...res} isEmpty={(d) => !d?.changes?.length} emptyIcon="report" emptyTitle={tr('No change has been applied yet')} emptyHint={tr('A change has its evidence once it has a commit.')}>
        {(d) => (
          <ul className="max-h-96 divide-y divide-ink-800 overflow-y-auto">
            {d.changes.map((c) => {
              const isOpen = pack?.subject?.iterationId === c.id;
              const title = c.plan_title || `#${c.id}`;
              return (
                <li key={c.id} className="py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-0 flex-1 basis-48">
                      <div className="break-words text-[12px] text-slate-200">{title}</div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-slate-500"><span>#{c.id}</span><span className="font-mono">{(c.commit_sha || '').slice(0, 7)}</span><Churn additions={c.additions ?? 0} deletions={c.deletions ?? 0} /></div>
                    </div>
                    <button type="button" className="btn-ghost" disabled={busy} aria-expanded={isOpen} aria-label={isOpen ? tr('Close: {title}', { title }) : tr('Show the evidence: {title}', { title })} onClick={() => open(c.id)}>{isOpen ? tr('Close') : tr('Show')}</button>
                    <a className="btn-ghost" href={api.evidenceHtmlUrl(c.id)} target="_blank" rel="noreferrer" aria-label={tr('Download as a page: {title}', { title })}><Icon name="download" /> HTML</a>
                  </div>
                  {isOpen && <Pack pack={pack} />}
                </li>
              );
            })}
          </ul>
        )}
      </Resource>
    </Panel>
  );
}

function Pack({ pack }) {
  const phases = pack.verification?.phases || [];
  const { auditChain, egressChain } = pack.integrity || {};
  return (
    <dl className="mt-2 grid gap-x-4 gap-y-1.5 rounded-lg border border-ink-800 bg-ink-950/40 p-3 text-[12px] text-slate-300 sm:grid-cols-[10rem_1fr]">
      <dt className="text-slate-500">{tr('Approved by')}</dt>
      <dd>{pack.approval?.decidedBy
        ? `${pack.approval.decidedBy} · ${pack.approval.status}`
        : <span className="text-amber-300">{pack.approval?.status === 'pending' ? tr('Nobody yet: the change is waiting for a person.') : tr('Nobody: the change was applied by itself.')}</span>}</dd>
      <dt className="text-slate-500">{tr('Checks passed')}</dt>
      <dd>{tr('{n} of {m}', { n: phases.filter((p) => p.status === 'ok').length, m: phases.length })} · {tr('score {n}', { n: pack.verification?.scores?.total ?? '—' })}</dd>
      <dt className="text-slate-500">{tr('The record behind it')}</dt>
      <dd className="flex flex-wrap gap-x-4 gap-y-1"><span className="flex gap-1.5">{tr('actions')} <ChainState chain={auditChain} /></span><span className="flex gap-1.5">{tr('model calls')} <ChainState chain={egressChain} /></span></dd>
      <dt className="text-slate-500">{tr('Fingerprint')}</dt>
      <dd className="break-all font-mono text-[11px] text-slate-400">{pack.digest}</dd>
      <dd className="sm:col-start-2"><button type="button" className="btn-ghost" onClick={() => download(pack)}><Icon name="download" /> {tr('Download the file to verify')}</button></dd>
    </dl>
  );
}

/** For who receives a file: is it as ISL wrote it? */
function Verify() {
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);

  const check = async (source) => {
    setAnswer(null);
    let pack;
    try { pack = JSON.parse(source); } catch { pack = null; }
    if (!pack || typeof pack !== 'object') { setAnswer({ unreadable: true }); return; }
    setBusy(true);
    // A statement in the format of in-toto carries its text inside, the others carry their fingerprint.
    try { setAnswer(pack.payload && pack.signatures ? { statement: true, ...await api.verifyAttestation(pack) } : await api.verifyEvidence(pack)); } catch (e) { setAnswer({ error: e.message }); } finally { setBusy(false); }
  };
  const upload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const source = await file.text();
    e.target.value = '';
    setText(source);
    await check(source);
  };

  return (
    <Panel title={tr('Verify a file')} subtitle={tr('Somebody gave you the evidence of a change, a report on the controls or a signed statement? Check that nobody edited it after ISL wrote it.')}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); check(text); }}>
        <Field label={tr('Choose the JSON file')}>
          <input type="file" accept="application/json,.json" className="block w-full text-[12px] text-slate-400" onChange={upload} />
        </Field>
        <Field label={tr('or paste its contents')}>
          <textarea className="input font-mono" rows={4} value={text} spellCheck={false} onChange={(e) => { setText(e.target.value); setAnswer(null); }} />
        </Field>
        <button type="submit" className="btn-ghost" disabled={busy || !text.trim()}>{busy && <Spinner />}{tr('Verify')}</button>
      </form>
      {answer?.unreadable && <Note tone="warn" role="alert">{tr('This is not an evidence file: it is not valid JSON.')}</Note>}
      {answer?.error && <Note tone="bad" role="alert">{answer.error}</Note>}
      {answer?.statement && !answer.error && (
        <Note tone={answer.ok ? 'good' : 'bad'} role={answer.ok ? 'status' : 'alert'}>
          {answer.ok ? <><p className="font-medium">{tr('Valid: this ISL signed it, with the key {id}.', { id: answer.keyId })}</p><p>{[answer.project, answer.title, answer.commitSha?.slice(0, 12)].filter(Boolean).join(' · ')}</p></> : <p className="font-medium">{say(answer.reason)}</p>}
        </Note>
      )}
      {answer && !answer.statement && !answer.unreadable && !answer.error && (answer.ok ? (
        <Note tone="good" role="status">
          <p className="font-medium">{tr('Valid: the contents match their fingerprint.')}</p>
          <SignatureNote answer={answer} />
          <p className="break-all font-mono text-[11px]">{answer.digest}</p>
        </Note>
      ) : (
        <Note tone="bad" role="alert">
          <p className="font-medium">{answer.found ? tr('Tampered: the contents were changed after ISL wrote the file.') : tr('Not verifiable: the file has no fingerprint.')}</p>
        </Note>
      ))}
    </Panel>
  );
}

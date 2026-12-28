import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { SAFETY_NET_MS } from '../../liveKeys.js';
import { getLocale, t as tr } from '../../i18n.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { fileName, saveFile } from '../saving.js';
import { Spinner } from '../ui.jsx';
import { useAction } from './hooks.js';
import { Check, Note, Panel } from './parts.jsx';

const day = (ts) => new Date(ts).toLocaleDateString(getLocale(), { dateStyle: 'medium' });

/** The signature of ISL: who receives something checks it with the public key, and whoever changed it cannot sign again. */
export default function Signing({ toast }) {
  return <><Key toast={toast} /><Attestations toast={toast} /></>;
}

function Key({ toast }) {
  const res = useResource('governance-signing', () => api.signing());
  const [busy, act] = useAction(toast);
  const [confirm, confirmUI] = useConfirm();
  const change = async () => {
    const sure = await confirm({ title: tr('Make a new key?'), message: tr('From now on ISL signs with the new one. What the old one signed stays valid, and its public key stays in this list. Give the new public key to whoever checks the signatures.'), confirmLabel: tr('Make a new key') });
    if (sure && await act(() => api.newSigningKey(), tr('New key made'))) res.refetch();
  };
  const commits = async (on) => { if (await act(() => api.signCommits(on), tr('Saved'))) res.refetch(); };
  return (
    <Panel title={tr('The signature of ISL')} subtitle={tr('ISL signs the evidence, the reports and a statement for each change. The private half of the key never leaves this machine.')}>
      {confirmUI}
      <Resource {...res} rows={3}>
        {(d) => (
          <>
            <ul className="space-y-2">
              {d.keys.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center gap-2 text-[12px]">
                  <span className="min-w-0 flex-1 basis-48"><span className="font-mono text-slate-200">{k.id}</span> <span className="text-slate-500">{k.current ? tr('in use since {day}', { day: day(k.createdAt) }) : tr('replaced')}</span></span>
                  <button type="button" className="btn-ghost" onClick={() => saveFile(`isl-${k.id}.pem`, k.pem)} aria-label={tr('Public key {id} (PEM)', { id: k.id })}><Icon name="download" /> {tr('Public key')}</button>
                  <button type="button" className="btn-ghost" onClick={() => saveFile(`isl-${k.id}.pub`, `${k.ssh}\n`)} aria-label={tr('Public key {id} for git', { id: k.id })}><Icon name="download" /> {tr('For git')}</button>
                </li>
              ))}
            </ul>
            <Check
              label={tr('Sign the commits too')} checked={d.commits} disabled={!d.mayChange || busy} onChange={commits}
              hint={tr('Put the public key first where the code is kept: GitHub and GitLab mark as not verified a commit signed with a key they do not know.')}
            />
            {d.mayChange ? <button type="button" className="btn-ghost" disabled={busy} onClick={change}>{busy ? <Spinner /> : <Icon name="key" />} {tr('Make a new key')}</button>
              : <p className="text-[11px] text-slate-500">{tr('These are of the whole ISL: an administrator changes them.')}</p>}
          </>
        )}
      </Resource>
    </Panel>
  );
}

function Attestations({ toast }) {
  const res = useResource('governance-attestations', () => api.attestations(), { interval: SAFETY_NET_MS });
  const [busy, act] = useAction(toast);
  const save = async (a) => { const body = await act(() => api.attestation(a.id)); if (body) saveFile(fileName(`${a.kind} ${a.commitSha.slice(0, 7)}`, 'intoto.json'), JSON.stringify(body, null, 2), 'application/json'); };
  return (
    <Panel title={tr('Where each change comes from')} subtitle={tr('For each change and each release: the commit it started from, what was asked, which agents and models worked on it and what the checks said. It is signed, in the format of SLSA and in-toto.')}>
      <Resource {...res} isEmpty={(d) => !d?.attestations?.length} emptyIcon="shield" emptyTitle={tr('Nothing signed yet')} emptyHint={tr('The first change that is applied will have its statement.')}>
        {(d) => (
          <ul className="max-h-80 divide-y divide-ink-800 overflow-y-auto">
            {d.attestations.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-[12px]">
                <span className="pill bg-ink-800 normal-case text-slate-300">{a.kind === 'release' ? tr('release') : tr('change')}</span>
                <span className="min-w-0 flex-1 basis-48 break-words text-slate-200">{a.title || '—'} <span className="font-mono text-[11px] text-slate-500">{a.commitSha.slice(0, 7)} · {day(a.ts)}</span></span>
                <button type="button" className="btn-ghost" disabled={busy} onClick={() => save(a)} aria-label={tr('Save the statement: {title}', { title: a.title || a.commitSha.slice(0, 7) })}><Icon name="download" /> {tr('Save')}</button>
              </li>
            ))}
          </ul>
        )}
      </Resource>
    </Panel>
  );
}

/** What a file somebody gave you says about its signature. */
export function SignatureNote({ answer }) {
  if (answer.signed) return <p><Icon name="check" /> {tr('It is signed by this ISL, with the key {id}.', { id: answer.keyId })}</p>;
  return <Note tone="warn">{tr('It carries no signature of this ISL. A file rewritten together with its fingerprint would look like this: compare it with the one ISL shows for this change.')}</Note>;
}

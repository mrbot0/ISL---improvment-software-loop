import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import Icon from '../Icon.jsx';
import { fileName, saveFile } from '../saving.js';
import { Resource } from '../Resource.jsx';
import Table from '../table/Table.jsx';
import { Ago, Pill, SeverityPill, Spinner } from '../ui.jsx';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { useAction } from './hooks.js';
import { Note, Panel } from './parts.jsx';
import CopiedList from '../CopiedList.jsx';

const ScanButton = ({ busy, done, onClick }) => (
  <button type="button" className="btn-ghost" disabled={busy} onClick={onClick}>
    {busy ? <><Spinner /> {tr('Searching…')}</> : done ? tr('Search again') : tr('Search now')}
  </button>
);

export default function Scans({ toast, canWrite = true }) {
  return (
    <div className="space-y-3">
      <Secrets toast={toast} canWrite={canWrite} />
      <Licences toast={toast} canWrite={canWrite} />
      <Copied toast={toast} canWrite={canWrite} />
    </div>
  );
}

function Secrets({ toast, canWrite }) {
  const res = useResource('governance-secrets', () => api.repoSecrets());
  const [busy, act] = useAction(toast);
  const d = res.data;
  const done = d?.total != null;
  const scan = async () => { if (await act(() => api.scanRepoSecrets())) res.refetch(); };
  return (
    <Panel title={tr('Secrets in the code')} subtitle={tr('Looks in the whole project for keys, tokens and passwords that were saved in the code before ISL arrived. Their value is never shown.')} action={canWrite && <ScanButton busy={busy} done={done} onClick={scan} />}>
      <Resource {...res} isEmpty={() => !done} emptyIcon="key" emptyTitle={tr('Not searched yet')} emptyHint={tr('What is found is listed here, with where it is and what to do.')}>
        {() => (
          <>
            <Note tone={d.total ? 'warn' : 'good'} role="status">
              {!d.total ? tr('No secrets found in {n} files.', { n: d.scanned }) : d.total === 1 ? tr('1 possible secret in {n} files. Replace it, then take it out of the code.', { n: d.scanned }) : tr('{count} possible secrets in {n} files. Replace them, then take them out of the code.', { count: d.total, n: d.scanned })}
              {d.scannedAt && <span className="ml-2 text-note text-slate-500"><Ago ts={d.scannedAt} /></span>}
            </Note>
            {d.findings?.length > 0 && (
              <ul className="max-h-96 divide-y divide-ink-800 overflow-y-auto">
                {d.findings.map((f) => (
                  <li key={`${f.file}:${f.line}:${f.kind}`} className="flex items-start gap-3 py-2 text-body">
                    <SeverityPill severity={f.severity} />
                    <div className="min-w-0 flex-1">
                      <div className="break-all font-mono text-slate-300">{f.file}:{f.line}</div>
                      <div className="break-words text-note text-slate-500">{f.kind} · {f.excerpt}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Resource>
    </Panel>
  );
}

function Copied({ toast, canWrite }) {
  const res = useResource('governance-copied', () => api.copiedInProject());
  const [busy, act] = useAction(toast);
  const d = res.data;
  const done = d?.total != null;
  const scan = async () => { if (await act(() => api.scanCopied())) res.refetch(); };
  return (
    <Panel title={tr('Code copied from the libraries')} subtitle={tr('Looks in the whole project for pieces that are the same as in a library installed here, even with other spaces and comments. Each change is searched by itself: this is for what was there before.')} action={canWrite && <ScanButton busy={busy} done={done} onClick={scan} />}>
      <Resource {...res} isEmpty={() => !done} emptyIcon="copy" emptyTitle={tr('Not searched yet')} emptyHint={tr('What is found is listed here, with where it is and what to do.')}>
        {() => (
          <>
            <Note tone={d.total ? 'warn' : 'good'} role="status">
              {tr('Pieces found: {found}. Files of the project: {n}, libraries read: {packages}.', { found: d.total, n: d.searched, packages: d.packages })}
              {d.scannedAt && <span className="ml-2 text-note text-slate-500"><Ago ts={d.scannedAt} /></span>}
            </Note>
            {!d.packages && <p className="text-body text-warn">{tr('No library is installed here with its code, so there was nothing to compare with.')}</p>}
            {d.cut && <p className="text-body text-warn">{tr('The libraries are too many for one search: some were not read.')}</p>}
            {d.found.length > 0 && <CopiedList found={d.found} />}
          </>
        )}
      </Resource>
    </Panel>
  );
}

const KIND = { permissive: 'good', copyleft: 'bad', unknown: 'warn' };

function Licences({ toast, canWrite }) {
  const res = useResource('governance-licences', () => api.licences());
  const [busy, act] = useAction(toast);
  const d = res.data;
  const done = d?.flaggedCount != null;
  const scan = async () => { if (await act(() => api.scanLicences())) res.refetch(); };
  const packages = d?.packages || 0;
  const save = async () => {
    const list = await act(() => api.billOfMaterials());
    if (list) saveFile(fileName(`components ${list.metadata.component.name}`, 'cdx.json'), JSON.stringify(list, null, 2), 'application/json');
  };
  return (
    <Panel title={tr('Licences of the dependencies')} subtitle={tr('The licence of every library, in every language of the project, with the ones a lawyer should look at. Nothing is asked of the network: the licence is read where the library is installed.')} action={(
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost" disabled={busy} onClick={save} title={tr('Every library with its version and licence, in the CycloneDX format')}><Icon name="download" /> {tr('Save the list of components')}</button>
        {canWrite && <ScanButton busy={busy} done={done} onClick={scan} />}
      </div>
    )}>
      <Resource {...res} isEmpty={() => !done} emptyIcon="scale" emptyTitle={tr('Not searched yet')} emptyHint={tr('What is found is listed here, with where it is and what to do.')}>
        {() => (!packages ? <Note>{tr('No list of libraries was found in this project, so there is nothing to say about their licences.')}</Note> : (
          <>
            <Note tone={d.flaggedCount ? 'warn' : 'good'} role="status">
              {!d.flaggedCount ? tr('{n} packages, none to review.', { n: packages }) : d.flaggedCount === 1 ? tr('{n} packages, 1 to review.', { n: packages }) : tr('{n} packages, {count} to review.', { n: packages, count: d.flaggedCount })}
              {d.scannedAt && <span className="ml-2 text-note text-slate-500"><Ago ts={d.scannedAt} /></span>}
            </Note>
            {d.unread > 0 && <p className="text-body text-warn">{d.unread === 1 ? tr('1 is not installed on this computer: nobody has read its licence.') : tr('{n} are not installed on this computer: nobody has read their licence.', { n: d.unread })}</p>}
            <div className="flex flex-wrap gap-2">
              {(d.byLicence || []).slice(0, 12).map((l) => <Pill key={l.license} asIs tone={KIND[l.category] || KIND.unknown}>{l.license} × {l.count}</Pill>)}
            </div>
            {d.flagged?.length > 0 && (
              <Table id="licences" name={tr('Licences of the dependencies')} maxHeight="42vh" rows={d.flagged} rowKey={(f, i) => `${f.name}@${f.version}:${i}`} columns={[
                { key: 'license', label: tr('Licence') },
                { key: 'name', label: tr('Package'), main: true, filter: 'text', value: (f) => `${f.name}@${f.version}`, className: 'break-all font-mono' },
                { key: 'why', label: tr('Why'), filter: 'text', value: (f) => say(f.why) },
              ]} />
            )}
            {d.flaggedCount > (d.flagged?.length || 0) && <p className="text-note text-slate-500">{tr('Only the first {n} are listed.', { n: d.flagged.length })}</p>}
          </>
        ))}
      </Resource>
    </Panel>
  );
}

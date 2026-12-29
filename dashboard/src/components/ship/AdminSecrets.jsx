import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { t as tr } from '../../i18n.js';
import { say } from '../../serverText.js';
import { Note, Panel, State } from '../rules/parts.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Spinner, ago } from '../ui.jsx';
import { useAction } from './useAction.js';

const WHAT = {
  mail: 'Password of the mail server', 'sign-in': 'Client secret of the company sign-in', forwarding: 'Key of a system that receives the record',
  connection: 'Token of a connection', message: 'Address of the messages', signature: 'Key that signs the messages',
};
const KEY = {
  file: ['In a file next to the databases', 'Whoever copies the whole data folder has the secrets and what opens them. Write the key in ISL_SECRET_KEY, or put it in the vault, and ISL closes everything again with it.'],
  environment: ['In the environment of ISL', 'Whoever copies the data folder does not have it.'],
  vault: ['In the vault of the company', 'ISL reads it when it starts, and it is written nowhere on this machine.'],
};

const DATABASES = {
  environment: 'They are encrypted, with a key in the environment of ISL.',
  vault: 'They are encrypted, with a key in the vault of the company.',
};
/** Whether who takes the disk away can read it. */
function OnTheDisk({ from, before, missed }) {
  return (
    <Panel title={tr('The databases on the disk')} subtitle={tr('Everything ISL remembers: the projects, the people, the record, the backups.')} action={from ? <State ok>{tr('encrypted')}</State> : <State>{tr('in clear text')}</State>}>
      <p className="text-[13px] text-slate-200">{from ? tr(DATABASES[from]) : tr('They are in clear text.')}</p>
      <p className="text-[12px] leading-relaxed text-slate-400">{from ? tr('Without that key nothing opens any more, not even a backup: keep a copy of it somewhere else.') : tr('Whoever takes the disk, or copies the data folder, reads everything except passwords and tokens. Write a key in ISL_DATABASE_KEY, or put it in the vault, and ISL encrypts them when it starts.')}</p>
      {missed.length > 0 && <Note tone="warn">{tr('These could not be written again, and ISL tries when it starts. The reason is in its log: {files}', { files: missed.join(', ') })}</Note>}
      {before && !missed.length && <Note tone="info">{tr('Everything was written again: ISL_DATABASE_KEY_BEFORE can be taken away.')}</Note>}
    </Panel>
  );
}

/** Where the passwords and the keys are: here, closed with a key, or in the vault of the company. What they are is never shown. */
export default function AdminSecrets() {
  const res = useResource('admin:secrets', api.secrets);
  const [busy, run] = useAction();
  const toast = useToast();
  const again = async () => {
    const now = await run('read', api.readSecrets);
    if (!now) return;
    const wrong = !!now.vault?.error || now.secrets.some((s) => s.error);
    toast(wrong ? tr('Something could not be read: it is written next to it') : tr('The vault gave everything'), { type: wrong ? 'error' : 'success' });
    res.refetch();
  };
  return (
    <Resource {...res} rows={5}>
      {(d) => (
        <div className="space-y-4">
          <Panel title={tr('The key that closes the secrets')} subtitle={tr('Passwords and tokens are encrypted in the databases, and copies of them hold only what is closed.')}>
            <p className="text-[13px] text-slate-200">{tr(KEY[d.key.from][0])}</p>
            <p className="text-[12px] leading-relaxed text-slate-400">{tr(KEY[d.key.from][1])}</p>
            {d.key.before && <Note tone="warn">{tr('A project could not be opened, and its secrets are still closed with the old key: leave it where it is. ISL tries again when it starts.')}</Note>}
            {d.key.over && <Note tone="info">{d.key.file ? tr('The secrets are closed with the new key. The file secret.key in the data folder only opens the backups made before: keep it with them, and take it away from here.') : tr('The secrets are closed with the new key. ISL_SECRET_KEY_BEFORE only opens the backups made before.')}</Note>}
          </Panel>

          <OnTheDisk from={d.databases.key} before={d.databases.before} missed={d.databases.missed} />

          <Panel
            title={tr('The vault of the company')}
            subtitle={tr('HashiCorp Vault, Azure Key Vault or AWS Secrets Manager. ISL reads a secret there when it needs it, and every five minutes looks whether it changed.')}
            action={d.vault && <button type="button" className="btn-ghost" disabled={!!busy} onClick={again}>{busy && <Spinner />} {tr('Read them again')}</button>}
          >
            {!d.vault && <p className="text-[12px] leading-relaxed text-slate-400">{tr('None is connected. It is chosen in the environment of ISL, with ISL_VAULT: how to do it is in ISL.md, under configuration.')}</p>}
            {d.vault && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] text-slate-200">{d.vault.kind ?? tr('Not clear which one')}</span>
                  {d.vault.error ? <State>{tr('no answer')}</State> : d.vault.okAt ? <State ok>{tr('it answered {when}', { when: ago(d.vault.okAt) })}</State> : <span className="text-[12px] text-slate-500">{tr('nothing asked yet')}</span>}
                </div>
                {d.vault.address && <p className="break-all font-mono text-[11px] text-slate-500">{d.vault.address}</p>}
                {d.vault.as && <p className="text-[12px] text-slate-400">{tr('ISL gets in with {how}.', { how: say(d.vault.as) })}</p>}
                {d.vault.error && <Note tone="warn" role="status">{say(d.vault.error)}. {tr('What was read before still works until ISL starts again.')}</Note>}
              </>
            )}
            {d.environment.length > 0 && (
              <ul className="space-y-1">
                {d.environment.map((e) => <li key={e.name} className="flex flex-wrap gap-x-2 text-[12px]"><span className="font-mono text-slate-300">{e.name}</span><span className="break-all font-mono text-slate-500">{e.reference}</span></li>)}
              </ul>
            )}
          </Panel>

          <Panel title={tr('Where each secret is')} subtitle={tr('Those of ISL and of every project.')}>
            {!d.secrets.length && <p className="text-[12px] text-slate-500">{tr('Nobody gave ISL a password or a token yet.')}</p>}
            <ul className="divide-y divide-ink-800">
              {d.secrets.map((s, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-[12px]">
                  <span className="min-w-0 flex-1 basis-56"><span className="text-slate-200">{tr(WHAT[s.kind])}</span>{(s.name || s.project) && <span className="break-words text-slate-500"> · {[s.project, s.name].filter(Boolean).join(' · ')}</span>}</span>
                  {s.where === 'vault' ? <span className="break-all font-mono text-slate-400">{s.reference ?? tr('in the vault')}</span> : <span className={s.lost ? 'text-amber-300' : 'text-slate-500'}>{s.lost ? tr('here, closed with a key that is lost: write it again') : tr('here, encrypted')}</span>}
                  {s.error && <p className="basis-full text-amber-300">{say(s.error)}</p>}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </Resource>
  );
}

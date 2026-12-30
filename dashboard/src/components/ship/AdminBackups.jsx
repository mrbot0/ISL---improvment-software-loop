import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import { useConfirm } from '../ConfirmDialog.jsx';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import { useToast } from '../Toast.jsx';
import { Field, Note, Panel, SaveButton } from '../rules/parts.jsx';
import { useDraft } from '../rules/hooks.js';
import { Empty, Spinner, ago } from '../ui.jsx';
import { useAction } from './useAction.js';
import { BACKUP_KIND, word } from './words.js';
import { getLocale, t as tr } from '../../i18n.js';

const size = (n) => {
  const [value, unit] = n >= 1 << 30 ? [n / (1 << 30), 'GB'] : n >= 1 << 20 ? [n / (1 << 20), 'MB'] : [n / 1024, 'kB'];
  return `${value.toLocaleString(getLocale(), { maximumFractionDigits: value < 10 ? 1 : 0 })} ${unit}`;
};
const when = (ts) => new Date(ts).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });

/** Copies of what ISL remembers, how to go back to one, and how long things are kept. */
export default function AdminBackups({ me }) {
  const res = useResource('admin:backups', api.backups);
  return (
    <Resource {...res} rows={6}>
      {(d) => (
        <div className="space-y-4">
          <Copies mayRestore={me?.role === 'admin'} d={d} refetch={res.refetch} />
          <Keeping d={d} refetch={res.refetch} />
        </div>
      )}
    </Resource>
  );
}

function Copies({ d, refetch, mayRestore }) {
  const [busy, run] = useAction();
  const [confirm, confirmUI] = useConfirm();
  const toast = useToast();
  const [restarting, setRestarting] = useState(d.pending);
  const make = async () => { if (await run('make', api.createBackup)) toast(tr('Backup made'), { type: 'success' }); refetch(); };
  const remove = async (b) => {
    if (!(await confirm({ title: tr('Delete the backup of {date}?', { date: when(b.at) }), message: tr('It cannot be recovered.'), confirmLabel: tr('Delete') }))) return;
    await run(b.name, () => api.deleteBackup(b.name));
    refetch();
  };
  const restore = async (b) => {
    if (!(await confirm({
      title: tr('Go back to {date}?', { date: when(b.at) }),
      message: `${tr('Everything ISL has recorded since then disappears: runs, proposals, settings, people. The code of your projects is not touched. What there is now is saved first, so you can come back.')} ${d.startsAgain ? tr('ISL starts again by itself, and everybody has to sign in.') : tr('ISL closes, and you have to start it again by hand.')}`,
      confirmLabel: tr('Go back to it'),
    }))) return;
    if (await run(b.name, () => api.restoreBackup(b.name))) setRestarting(true);
  };
  return (
    <Panel
      title={tr('Backups')}
      subtitle={tr('Everything ISL remembers, of every project, in a folder next to the databases. Copy it to another disk to be safe from a fault of this one.')}
      action={<button type="button" className="btn-primary" disabled={!!busy || restarting} onClick={make}>{busy === 'make' ? <Spinner /> : <Icon name="plus" />} {tr('Make one now')}</button>}
    >
      {confirmUI}
      {restarting && <Note tone="warn" role="status">{d.startsAgain ? tr('ISL is starting again with the backup. Sign in again in a moment.') : tr('ISL has closed. Start it again, and it will use the backup.')}</Note>}
      <Schedule d={d} refetch={refetch} />
      {!d.list.length && <Empty icon="database" title={tr('No backup yet')} hint={tr('The first automatic one is made a minute after ISL starts.')} />}
      {d.list.length > 0 && (
        <ul className="divide-y divide-ink-800">
          {d.list.map((b) => (
            <li key={b.name} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-body">
              <span className="min-w-0 flex-1 basis-56">
                <span className="font-medium text-slate-200">{when(b.at)}</span>
                <span className="block text-note text-slate-500">
                  {b.broken ? <span className="text-bad">{tr('not complete, it cannot be used')}</span> : [word(BACKUP_KIND, b.kind), size(b.bytes), b.files.length === 1 ? tr('1 database') : tr('{n} databases', { n: b.files.length }), b.by !== 'system' && b.by].filter(Boolean).join(' · ')}
                </span>
              </span>
              {mayRestore && <button type="button" className="btn-ghost" disabled={!!busy || b.broken || restarting} onClick={() => restore(b)} aria-label={tr('Go back to {date}', { date: when(b.at) })}>{busy === b.name && <Spinner />} {tr('Go back to it')}</button>}
              <button type="button" className="btn-ghost" disabled={!!busy || restarting} onClick={() => remove(b)} aria-label={tr('Delete the backup of {date}', { date: when(b.at) })}><Icon name="trash" /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-note leading-relaxed text-slate-500">{tr('The key that opens the encrypted secrets is not in the backup: keep a copy of the file secret.key, or of ISL_SECRET_KEY, somewhere else.')}</p>
    </Panel>
  );
}

const EVERY = [[0, 'Never'], [6, 'Every 6 hours'], [24, 'Every day'], [168, 'Every week']];

function Schedule({ d, refetch }) {
  const form = useDraft(d.settings);
  const [busy, run] = useAction();
  const save = async (e) => { e.preventDefault(); if (await run('save', () => api.setBackupSettings(form.value))) refetch(); };
  const known = EVERY.some(([h]) => h === form.value.everyHours);
  return (
    <form onSubmit={save} className="flex flex-wrap items-end gap-3">
      <Field label={tr('Automatic backup')}>
        <select className="input w-auto" value={form.value.everyHours} onChange={(e) => form.set({ everyHours: Number(e.target.value) })}>
          {EVERY.map(([h, label]) => <option key={h} value={h}>{tr(label)}</option>)}
          {!known && <option value={form.value.everyHours}>{tr('Every {n} hours', { n: form.value.everyHours })}</option>}
        </select>
      </Field>
      <Field label={tr('Automatic ones to keep')}>
        <input type="number" min="1" max="100" className="input w-24" value={form.value.keep} onChange={(e) => form.set({ keep: Number(e.target.value) })} />
      </Field>
      <SaveButton busy={!!busy} dirty={form.dirty} onUndo={form.undo} />
    </form>
  );
}

const PERIODS = [
  ['runDays', 'Details of the runs that changed nothing', 'The differences and what each step answered. The run stays in the history, with its score and its reason. A change that landed keeps everything.'],
  ['recordDays', 'Diaries', 'Errors, messages between managers, notifications already read, how much each model was used.'],
  ['callDays', 'List of the calls to the models', 'The older part goes to a compressed file next to the databases, and can still be proved.'],
];
const DAYS = [[30, '1 month'], [90, '3 months'], [180, '6 months'], [365, '1 year'], [0, 'Forever']];

function Keeping({ d, refetch }) {
  const form = useDraft(d.retention);
  const [busy, run] = useAction();
  const toast = useToast();
  const save = async (e) => { e.preventDefault(); if (await run('save', () => api.setRetention(form.value))) refetch(); };
  const clean = async () => {
    const r = await run('clean', api.cleanNow);
    if (r) toast(tr('{n} old rows cleaned, {size} given back to the disk', { n: r.rows, size: size(r.freed) }), { type: 'success' });
    refetch();
  };
  const { databases, backups, last } = d.storage;
  const total = databases.reduce((n, x) => n + x.bytes, 0);
  return (
    <Panel title={tr('How long things are kept')} subtitle={tr('Once a day, after the backup, what is older goes away. The record of who did what is never touched.')}>
      <form onSubmit={save} className="space-y-3">
        {PERIODS.map(([key, label, hint]) => (
          <div key={key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <label htmlFor={`keep-${key}`} className="min-w-0 flex-1 basis-64 text-body text-slate-300">{tr(label)}<span className="block text-note leading-relaxed text-slate-500">{tr(hint)}</span></label>
            <select id={`keep-${key}`} className="input w-auto" value={form.value[key]} onChange={(e) => form.set({ [key]: Number(e.target.value) })}>
              {DAYS.map(([n, text]) => <option key={n} value={n}>{tr(text)}</option>)}
              {!DAYS.some(([n]) => n === form.value[key]) && <option value={form.value[key]}>{tr('{n} days', { n: form.value[key] })}</option>}
            </select>
          </div>
        ))}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-ghost" disabled={!!busy || form.dirty} onClick={clean}>{busy === 'clean' && <Spinner />} {tr('Clean now')}</button>
          <SaveButton busy={busy === 'save'} dirty={form.dirty} onUndo={form.undo} />
        </div>
      </form>
      <dl className="space-y-1 border-t border-ink-800 pt-3 text-body">
        {[...databases].sort((a, b) => b.bytes - a.bytes).map((x) => (
          <div key={x.id} className="flex items-center gap-3">
            <dt className="w-40 truncate text-slate-400" title={x.name}>{x.id === 'platform' ? tr('People and records') : x.name}</dt>
            <dd className="flex flex-1 items-center gap-3">
              <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded bg-ink-800"><span className="block h-full rounded bg-cat-1" style={{ width: `${total ? Math.max(1, (x.bytes / total) * 100) : 0}%` }} /></span>
              <span className="w-20 text-right tabular-nums text-slate-300">{size(x.bytes)}</span>
            </dd>
          </div>
        ))}
        <div className="flex items-center justify-between gap-3 pt-1 text-slate-500"><dt>{tr('Backups')}</dt><dd className="tabular-nums">{size(backups)}</dd></div>
      </dl>
      {last && <p className="text-note text-slate-500">{tr('Last cleaning: {when}, {n} rows', { when: ago(last.at), n: last.rows })}{last.problems?.length ? ` · ${last.problems.join(' · ')}` : ''}</p>}
    </Panel>
  );
}

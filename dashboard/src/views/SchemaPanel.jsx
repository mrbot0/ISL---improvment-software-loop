import { useState } from 'react';
import { api } from '../api.js';
import { useResource } from '../hooks.js';
import { Resource } from '../components/Resource.jsx';
import { Empty, Spinner } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { t as tr } from '../i18n.js';
import { say } from '../serverText.js';

/**
 * THE SCHEMA, AND WHETHER THE DATABASE STILL AGREES WITH IT.
 *
 * Prisma checks a model field against the real table only when a query runs. That one fact makes a
 * whole class of change invisible to every gate ISL has: the schema parses, nothing disappears from
 * any export, no suite covers it, and the service boots perfectly. The failure waits for the first
 * production read.
 *
 * It has happened. A run added a scalar field to a model that a service only MIRRORS — a model
 * documented as a read-only copy of a table that service does not own — with no migration. Weeks
 * later it surfaced as a whole class of records vanishing from the application: every read of that
 * model was asking Postgres for a column that had never existed.
 *
 * This panel is READ-ONLY, and deliberately so. It shows the schemas and reports what the integrity
 * agent found; it cannot edit a `.prisma` file or issue a single line of DDL. The database is the
 * one part of this system with no undo, and a control plane able to "fix" the schema it displays is
 * one confident mistake away from destroying what it exists to protect.
 */
/**
 * A name that tells the schemas apart.
 *
 * Nearly every one is at `<service>/prisma/schema.prisma`, so showing the last two path segments
 * labelled three different services identically — `prisma/schema.prisma`, three times, in a list
 * whose whole job is to let you pick between them. The distinguishing part is the directory ABOVE
 * `prisma`, so that is what is shown, with the rest as the title attribute.
 */
export function schemaLabel(p = '') {
  const parts = String(p).split('/').filter(Boolean);
  const i = parts.lastIndexOf('prisma');
  if (i > 0) return parts.slice(Math.max(0, i - 1), i).join('/');
  return parts.slice(-2).join('/') || p;
}

const KNOWN = 'Prisma';

export default function SchemaPanel() {
  const schema = useResource('runtime-schema', () => api.runtimeSchema(), { interval: 0 });
  return (
    <Resource
      {...schema}
      rows={4}
      isEmpty={(d) => !d?.files?.length}
      emptyIcon="database"
      emptyTitle={tr('No database schema that ISL can read')}
      emptyHint={tr('ISL reads {tool} schemas, and this project has none. If it describes its database in another way, nothing is checked here.', { tool: KNOWN })}
    >
      {(d) => <Schemas files={d.files} models={d.models} />}
    </Resource>
  );
}

function Schemas({ files, models }) {
  const [integrity, setIntegrity] = useState(null);
  const [checking, setChecking] = useState(false);
  const [openFile, setOpenFile] = useState(null);

  const check = async () => {
    setChecking(true);
    try {
      setIntegrity(await api.runtimeSchemaIntegrity());
    } catch (e) {
      setIntegrity({ checked: false, reason: e.message, drift: [] });
    } finally {
      setChecking(false);
    }
  };

  const drift = integrity?.drift || [];
  const errors = drift.filter((d) => d.severity === 'error');
  const absent = drift.filter((d) => d.severity !== 'error');
  const current = files.find((f) => f.path === openFile);
  const bad = integrity?.checked && !integrity.ok;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <section className={`card p-3 ${bad ? 'border-rose-900/50 bg-rose-950/10' : integrity?.checked ? 'border-emerald-900/40' : ''}`}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-60" role="status">
            <h3 className="text-[13px] font-semibold text-white">
              {!integrity ? tr('Does the database match the code?')
                : !integrity.checked ? tr('It could not be checked')
                  : bad ? tr('The database does not have everything the code asks for')
                    : tr('The database has everything the code asks for')}
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {!integrity
                ? tr('{n} models in {m} files. The same check runs after every commit.', { n: models, m: files.length })
                : integrity.checked
                  ? tr('{n} models compared with the running database.', { n: integrity.models })
                  : say(integrity.reason)}
            </p>
            {integrity?.database && <p className="font-mono text-[11px] text-slate-500">{integrity.container} · {integrity.database}</p>}
          </div>
          <button type="button" onClick={check} disabled={checking} className="btn-ghost" title={tr('It only reads: nothing in the database changes.')}>
            {checking ? <Spinner /> : <Icon name="search" />} {tr('Check now')}
          </button>
        </div>

        {errors.length > 0 && (
          <ul className="mt-2 space-y-1.5 border-t border-ink-800 pt-2 text-[11px]">
            {errors.map((d) => (
              <li key={`${d.file}-${d.model}`} className="text-slate-400">
                {tr('{model} uses {fields}, and the table {table} does not have it. Every read of this model fails.', { model: d.model, fields: d.fields.join(', '), table: d.table })}
                <span className="block font-mono text-slate-500">{d.file}</span>
              </li>
            ))}
          </ul>
        )}
        {absent.length > 0 && (
          <p className="mt-2 border-t border-ink-800 pt-2 text-[11px] text-slate-500">
            {tr('Without a table in this database: {models}. It is normal for views and for models that live in another database.', { models: absent.map((d) => d.model).join(', ') })}
          </p>
        )}
      </section>

      <div className="grid min-h-0 flex-1 gap-3 md:grid-cols-[240px_minmax(0,1fr)]">
        <div className="card min-h-0 overflow-auto p-1.5">
          <ul>
            {files.map((f) => (
              <li key={f.path}>
                <button type="button" aria-pressed={f.path === openFile} title={f.path} onClick={() => setOpenFile(f.path === openFile ? null : f.path)} className={`w-full rounded-lg px-2 py-1.5 text-left transition-colors ${f.path === openFile ? 'bg-ink-800' : 'hover:bg-ink-800/60'}`}>
                  <span className="flex items-center gap-1.5 text-[12px] text-slate-200">
                    {errors.some((d) => d.file === f.path) && <span className="text-rose-400"><Icon name="alert" label={tr('does not match')} /></span>}
                    <span className="truncate">{schemaLabel(f.path)}</span>
                  </span>
                  <span className="block text-[11px] text-slate-500">{f.models.length === 1 ? tr('1 model') : tr('{n} models', { n: f.models.length })}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="card flex min-h-[240px] min-w-0 flex-col">
          {current ? <Source file={current} errors={errors.filter((d) => d.file === current.path)} /> : <Empty icon="file" title={tr('Choose a file')} hint={tr('You see its models and its source.')} />}
        </div>
      </div>
    </div>
  );
}

function Source({ file, errors }) {
  return (
    <>
      <h3 className="truncate border-b border-ink-800 px-3 py-2 font-mono text-[11px] text-slate-300" title={file.path}>{file.path}</h3>
      <div className="min-h-0 flex-1 overflow-auto" tabIndex={0} role="region" aria-label={file.path}>
        <table className="w-full text-[11px]">
          <tbody>
            {file.models.map((m) => {
              const missing = new Set(errors.filter((d) => d.model === m.model).flatMap((d) => d.fields));
              return (
                <tr key={m.model} className="border-b border-ink-800/60 align-top">
                  <th scope="row" className="w-40 px-3 py-1.5 text-left font-mono font-normal text-slate-200">
                    {m.model}
                    {m.table !== m.model && <span className="block text-slate-500">{tr('table {name}', { name: m.table })}</span>}
                  </th>
                  <td className="px-3 py-1.5">
                    <div className="flex flex-wrap gap-1">
                      {m.fields.map((f) => (
                        <span key={f.field} className={`rounded px-1.5 py-0.5 font-mono ${missing.has(f.column) ? 'bg-rose-500/20 text-rose-300' : 'bg-ink-800 text-slate-400'}`} title={[f.type, f.optional && tr('optional'), f.column !== f.field && tr('column {name}', { name: f.column })].filter(Boolean).join(' · ')}>{f.field}</span>
                      ))}
                      {!m.fields.length && <span className="text-slate-500">{tr('no simple fields')}</span>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <pre className="whitespace-pre-wrap break-words bg-ink-950/60 p-3 font-mono text-[11px] leading-relaxed text-slate-500">{file.source}</pre>
      </div>
    </>
  );
}

import { useState } from 'react';
import { api } from '../../api.js';
import { useResource } from '../../hooks.js';
import Icon from '../Icon.jsx';
import { Resource } from '../Resource.jsx';
import Table from '../table/Table.jsx';
import { CardHead, Empty, Spinner } from '../ui.jsx';
import { useAction } from './useAction.js';
import { t as tr } from '../../i18n.js';

const PAGE = 50;
const show = (v) => (v == null ? '∅' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** A read-only look inside the databases ISL keeps. */
export default function AdminData() {
  const res = useResource('admin:databases', api.databases);
  const [db, setDb] = useState('platform');
  return (
    <Resource {...res} isEmpty={(d) => !d?.databases?.length} emptyIcon="database">
      {(d) => (
        <div className="space-y-3">
          <label className="flex flex-wrap items-center gap-2 text-body text-slate-400">
            {tr('Database')}
            <select value={db} onChange={(e) => setDb(e.target.value)} className="input w-auto max-w-full">
              {d.databases.map((x) => (
                <option key={x.id} value={x.id} disabled={!x.exists}>{x.label} · {x.exists ? `${(x.sizeBytes / 1024).toFixed(0)} kB` : tr('not created yet')}</option>
              ))}
            </select>
          </label>
          <Tables key={db} db={db} />
        </div>
      )}
    </Resource>
  );
}

function Tables({ db }) {
  const tables = useResource(`admin:tables:${db}`, () => api.dbTables(db));
  const [table, setTable] = useState(null);
  const [sql, setSql] = useState('');
  const example = `SELECT * FROM ${table || '…'} LIMIT 20`;
  const [answer, setAnswer] = useState(null);
  const [busy, run] = useAction();

  const ask = async (e) => {
    e.preventDefault();
    const r = await run('query', () => api.dbQuery(db, sql));
    if (r) setAnswer(r);
  };

  return (
    <div className="grid gap-3 lg:grid-cols-[220px_minmax(0,1fr)]">
      <div className="card max-h-[60vh] overflow-y-auto">
        <CardHead title={tr('Tables')} />
        <Resource {...tables} isEmpty={(d) => !d?.tables?.length}>
          {(d) => (
            <ul className="divide-y divide-ink-800">
              {d.tables.map((t) => (
                <li key={t.name}>
                  <button type="button" aria-pressed={table === t.name} onClick={() => { setTable(t.name); setAnswer(null); }} className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-body hover:bg-ink-900 ${table === t.name ? 'bg-ink-800 text-white' : 'text-slate-300'}`}>
                    <span className="truncate font-mono">{t.name}</span>
                    <span className="text-note tabular-nums text-slate-500">{t.rows}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Resource>
      </div>

      <div className="min-w-0 space-y-3">
        <form onSubmit={ask} className="card p-3">
          <label className="block text-body text-slate-400">
            {tr('Ask in SQL (read only)')}
            <textarea value={sql} onChange={(e) => setSql(e.target.value)} rows={2} spellCheck={false} placeholder={example} className="input mt-1 font-mono text-note" />
          </label>
          <div className="mt-2 flex justify-end">
            <button type="submit" disabled={!!busy || !sql.trim()} className="btn-primary">{busy ? <Spinner /> : <Icon name="play" />} {tr('Run the query')}</button>
          </div>
        </form>
        {answer
          ? (
            <>
              {answer.hidden?.length > 0 && <p role="status" className="text-note text-warn">{tr('Passwords, keys and session tokens are never shown. Left empty here: {names}.', { names: answer.hidden.join(', ') })}</p>}
              <Grid title={answer.capped ? tr('First {n} rows', { n: answer.count }) : tr('Answer')} columns={answer.columns} rows={answer.rows} />
            </>
          )
          : table
            ? <Rows key={table} db={db} table={table} />
            : <Empty icon="database" title={tr('Choose a table')} hint={tr('Its rows show up here. You can also write a query.')} />}
      </div>
    </div>
  );
}

function Rows({ db, table }) {
  const [offset, setOffset] = useState(0);
  const res = useResource(`admin:rows:${db}:${table}:${offset}`, () => api.dbRows(db, table, PAGE, offset));
  return (
    <Resource {...res} isEmpty={(d) => !d?.columns}>
      {(d) => (
        <>
          <Grid plain title={`${table} · ${d.total === 1 ? tr('1 row') : tr('{n} rows', { n: d.total })}`} columns={d.columns.map((c) => c.name)} hidden={d.columns.filter((c) => c.hidden).map((c) => c.name)} rows={d.rows} />
          {d.total > PAGE && (
            <div className="flex items-center justify-end gap-2 text-note text-slate-500">
              <span>{tr('{from} to {to} of {n}', { from: offset + 1, to: Math.min(offset + PAGE, d.total), n: d.total })}</span>
              <button type="button" className="btn-ghost" disabled={!offset} onClick={() => setOffset(offset - PAGE)}>{tr('Previous')}</button>
              <button type="button" className="btn-ghost" disabled={offset + PAGE >= d.total} onClick={() => setOffset(offset + PAGE)}>{tr('Next')}</button>
            </div>
          )}
        </>
      )}
    </Resource>
  );
}

/** `hidden`: columns whose value the server never sends. It says only whether there is one. */
function Grid({ title, columns, hidden = [], rows, plain = false }) {
  const text = (r, c) => (r[c] != null && hidden.includes(c) ? tr('hidden') : show(r[c]));
  return (
    <div className="card overflow-hidden">
      <CardHead title={title} />
      {rows.length === 0 ? <Empty title={tr('No rows')} hint={tr('The question was answered, and nothing matches it.')} /> : (
        <Table key={columns.join()} plain={plain} keep={false} id="query" name={title} maxHeight="55vh" rows={rows} rowKey={(_, i) => i} columns={columns.map((c, i) => ({ key: `c${i}`, label: c, value: (r) => (typeof r[c] === 'number' ? r[c] : text(r, c)), render: (r) => <span className="block max-w-[320px] truncate font-mono text-note" title={text(r, c)}>{text(r, c)}</span> }))} />
      )}
    </div>
  );
}
